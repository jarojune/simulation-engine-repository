import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { claim } from '@simengr/verify/conformance';
import { describe, expect, it } from 'vitest';
import { EXAMPLES } from './examples.js';
import type { ShaftLine } from './line.js';
import { run } from './test-support.js';

/**
 * Torsional Modes against ROSS and against Driveline's motion in time (P4-D11, P6-D9): recorded by
 * the scripts in tools/references/ and checked in, so CI needs neither. The files are described in
 * reference/README.md.
 */

interface Recorded {
  readonly engine: string;
  readonly script: string;
  readonly scriptSha256: string;
}

type Line = Omit<ShaftLine, 'orders'>;

interface Driveline extends Recorded {
  readonly ringing: readonly {
    readonly name: string;
    readonly model: Line;
    readonly twist0: number;
    readonly dt: number;
    readonly every: number;
    readonly twists: readonly (readonly number[])[];
  }[];
  readonly shaken: readonly {
    readonly name: string;
    readonly model: Line;
    readonly c1: number;
    readonly torque: number;
    readonly w: number;
    readonly dt: number;
    readonly inPhase: number;
    readonly behind: number;
  }[];
}

function read<T>(name: string): T {
  return JSON.parse(
    readFileSync(new URL(`../reference/${name}.json`, import.meta.url), 'utf8'),
  ) as T;
}
const ross = read<
  Recorded & {
    rossVersion: string;
    cases: readonly { name: string; model: ShaftLine; frequencies: readonly number[] }[];
  }
>('ross');
const driveline = read<Driveline>('driveline');

it('the references were recorded by the checked-in scripts, and ROSS’s for every example line', () => {
  for (const r of [ross, driveline]) {
    expect(r.engine).toBe('torsional-modes');
    const script = readFileSync(new URL(`../../../${r.script}`, import.meta.url));
    expect(createHash('sha256').update(script).digest('hex')).toBe(r.scriptSha256);
  }
  expect(ross.rossVersion).toMatch(/^\d+\.\d+/);
  expect(ross.cases.map((c) => ({ id: c.name, model: c.model }))).toEqual(
    EXAMPLES.map((e) => ({ id: e.id, model: e.model })),
  );
});

describe('Torsional Modes: ROSS reference', () => {
  it.for(ross.cases.map((c) => [c.name, c] as const))(
    'agrees with ROSS on every natural frequency of the example line %s @claim:torsional-modes/ross',
    ([, c], ctx) => {
      // The model is the same once the teeth are rigid, so rounding is all that separates the two:
      // the kernel's eigensolver's `resolution` in ω², and as much again for LAPACK's.
      const s = run(c.model);
      expect(c.frequencies.length).toBe(s.ns);
      claim(ctx, {
        measured: Math.max(...c.frequencies.map((w, k) => Math.abs(s.lambda[k]! - w * w))),
        tolerance: 2 * s.resolution,
        note: 'largest difference in ω², 1/s²',
      });
    },
  );
});

describe('Torsional Modes: Driveline reference', () => {
  const quiet = (model: Line): ShaftLine => ({
    ...model,
    orders: [{ id: 'o', at: model.inertias[0]!.id, order: 1, torque: 0 }],
  });

  it.for(driveline.ringing.map((c) => [c.name, c] as const))(
    'the modes give Driveline’s motion, step by step: %s let go from a twist @claim:torsional-modes/driveline-ringing',
    ([, c], ctx) => {
      // The starting twist is shared out among the modes, and each swings at its own frequency.
      // Driveline's midpoint rule turns a mode by 2 arctan(ω h/2) a step, not ω h, which is allowed
      // for, so only rounding is left: a few units in each of Driveline's 2,000 steps, which may
      // all go one way. 8 units a step give 1.8 × 10⁻¹² of the starting twist.
      const s = run(quiet(c.model));
      const spring = c.model.springs[0]!;
      // At the start the first spring's `from` side is turned by twist0, geared inertias with it.
      const angle = c.model.inertias.map((x) => {
        if (x.id === spring.from) return c.twist0;
        const gear = c.model.gears.find((g) => g.from === x.id && g.to === spring.from);
        return gear ? gear.ratio * c.twist0 : 0;
      });
      let worst = 0;
      c.twists.forEach((twists, i) =>
        twists.forEach((twist, e) => {
          let sum = 0;
          for (let k = 0; k < s.ns; k++) {
            const share = c.model.inertias.reduce(
              (m, x, j) => m + x.inertia * s.phi[k * s.ni + j]! * angle[j]!,
              0,
            );
            const turn = 2 * Math.atan(0.5 * s.out.frequencies[k]! * c.dt);
            sum += share * s.twist[k * s.ns + e]! * Math.cos(i * c.every * turn);
          }
          worst = Math.max(worst, Math.abs(sum - twist) / c.twist0);
        }),
      );
      claim(ctx, {
        measured: worst,
        tolerance: 8 * 2 ** -53 * c.every * (c.twists.length - 1),
        note: 'largest difference in any spring’s twist at 101 times, over the starting twist',
      });
    },
  );

  it.for(driveline.shaken.map((c) => [c.name, c] as const))(
    'the response is what Driveline settles to under a swinging torque, in size and phase: %s @claim:torsional-modes/driveline-response',
    ([, c], ctx) => {
      // Driveline holds the torque through each step at its mid-step value. Its midpoint rule then
      // answers exactly as the true line does at w′ = (2/h) tan(w h/2), divided by cos(w h/2).
      // What is left is its start, which has died away by e^(−ζω t) < 10⁻¹³ of itself, and the
      // rounding of a sum over its last period, which adds up over 60,000 steps: 10⁻¹⁰ allows
      // 15 units of rounding for each.
      const spring = c.model.springs[0]!;
      const undamped = run(quiet(c.model)).out.frequencies[0]!;
      const shifted = (2 / c.dt) * Math.tan(0.5 * c.w * c.dt);
      const s = run(
        {
          ...c.model,
          orders: [{ id: 'o', at: c.model.inertias[0]!.id, order: 1, torque: c.torque }],
        },
        { dampingRatio: (c.c1 * undamped) / (2 * spring.stiffness), speed: shifted },
      );
      const scale = 1 / Math.cos(0.5 * c.w * c.dt);
      const size = Math.hypot(c.inPhase, c.behind);
      claim(ctx, {
        measured: Math.hypot(s.re[0]! * scale - c.inPhase, s.im[0]! * scale - c.behind) / size,
        tolerance: 1e-10,
        note: 'difference in the twist’s swing, in phase with the torque and behind it, over its size',
      });
    },
  );
});
