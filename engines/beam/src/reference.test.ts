import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRng, defaultParams } from '@simengr/kernel';
import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import { type BeamParams, beam as engine } from './beam.js';

/**
 * Beam against PyChrono and ROSS (P4-D11, P6-D9): recorded once by the scripts in
 * tools/references/ and checked in with the versions, so CI needs neither. The files are
 * described in reference/README.md.
 */

interface Recorded {
  readonly engine: string;
  readonly script: string;
  readonly scriptSha256: string;
}

interface Trace {
  readonly name: string;
  readonly params: BeamParams;
  readonly dt: number;
  readonly every: number;
  readonly deflection: readonly number[];
  readonly velocity: readonly number[];
  readonly deflectionError: readonly number[];
  readonly velocityError: readonly number[];
}

interface Frequencies {
  readonly name: string;
  readonly params: Partial<BeamParams>;
  readonly frequencies: readonly number[];
}

function read<T>(name: string): T {
  return JSON.parse(
    readFileSync(new URL(`../reference/${name}.json`, import.meta.url), 'utf8'),
  ) as T;
}
const chrono = read<Recorded & { chronoVersion: string; cases: readonly Trace[] }>('pychrono');
const ross = read<Recorded & { rossVersion: string; cases: readonly Frequencies[] }>('ross');

function checkScript(r: Recorded): void {
  expect(r.engine).toBe('beam');
  const script = readFileSync(new URL(`../../../${r.script}`, import.meta.url));
  expect(createHash('sha256').update(script).digest('hex')).toBe(r.scriptSha256);
}

/** The engine's deflection and velocity at the load, at the reference's sample times. */
function trace(c: Trace, elements: number): Record<'deflection' | 'velocity', number[]> {
  const p = { ...c.params, elements };
  const rng = createRng(testSeed(1));
  const s = engine.init(p, rng);
  const out = { deflection: [] as number[], velocity: [] as number[] };
  for (let i = 0; i < c.deflection.length; i++) {
    if (i > 0) for (let j = 0; j < c.every; j++) engine.step(s, p, c.dt, rng);
    const o = engine.observe(s, p);
    out.deflection.push(o.deflection);
    out.velocity.push(o.velocity);
  }
  return out;
}

const gap = (a: readonly number[], b: readonly number[]) =>
  Math.max(...a.map((x, i) => Math.abs(x - b[i]!)));

describe('Beam: PyChrono reference', () => {
  it('the traces were recorded by the checked-in script, for every preset', () => {
    checkScript(chrono);
    expect(chrono.chronoVersion).toMatch(/^\d+\.\d+/);
    const presets = engine.manifest.presets!;
    expect(chrono.cases.map((c) => c.name)).toEqual(presets.map((p) => p.id));
    for (const [i, c] of chrono.cases.entries()) {
      const p = { ...defaultParams(engine.params), ...presets[i]!.params, elements: 32 };
      expect(c.params).toEqual(p);
      expect(c.dt).toBe(engine.timestep(p));
    }
  });

  it.for(chrono.cases.map((c) => [c.name, c] as const))(
    'agrees with PyChrono on preset %s, deflection and velocity, within both methods’ error estimates @claim:beam/pychrono',
    ([, c], ctx) => {
      // Error analysis: both take the same steps in time, so only the elements differ. Chrono's
      // error is estimated by the script. The engine's falls as the fourth power of the element
      // length for each mode, so a fifteenth of the difference between 16 and 32 elements
      // estimates it; but the higher modes, whose part in the velocity is larger, are not yet in
      // that range, so the claim takes a third. That fraction is an allowance for these three
      // cases, not a derived bound: look at it again when a case or either method changes. Both
      // estimates are maxima over the trace and bound no single sample (as for Vibration Lab).
      // The note records the two apart.
      const fine = trace(c, 32);
      const coarse = trace(c, 16);
      for (const key of ['deflection', 'velocity'] as const) {
        const own = gap(fine[key], coarse[key]) / 3;
        const theirs = Math.max(...c[`${key}Error`]);
        claim(ctx, {
          measured: gap(fine[key], c[key]),
          tolerance: own + theirs,
          note: `largest difference in ${key} at the load over 5 periods, ${key === 'deflection' ? 'm' : 'm/s'}; allowed ${own.toExponential(2)} for the engine and ${theirs.toExponential(2)} for Chrono`,
        });
      }
    },
  );
});

describe('Beam: ROSS reference', () => {
  it('the frequencies were recorded by the checked-in script', () => {
    checkScript(ross);
    expect(ross.rossVersion).toMatch(/^\d+\.\d+/);
    expect(ross.cases.length).toBe(18);
  });

  it.for(ross.cases.map((c) => [c.name, c] as const))(
    'agrees with ROSS’s beam elements on six natural frequencies: %s @claim:beam/ross',
    ([, c], ctx) => {
      // The element is the same, so only the two eigensolvers' rounding separates the results:
      // 8 √N 2⁻⁵² λmax in λ = ω² for the kernel's, and as much again for LAPACK's, with
      // λmax ≤ 8400 in units of EI/(ρA ℓ⁴) (claims.test.ts, natural frequencies).
      const p = { ...defaultParams(engine.params), ...c.params } as BeamParams;
      const s = engine.init(p, createRng(testSeed(1)));
      const f = engine.results!(s).frequencies!;
      expect(c.frequencies.length).toBe(f.length);
      const scale = p.EI / (p.rhoA * (p.L / p.elements) ** 4);
      const largest = Math.max(
        ...c.frequencies.map((w, k) => Math.abs(f[k]! * f[k]! - w * w) / scale),
      );
      claim(ctx, {
        measured: largest,
        tolerance: 2 * 8 * Math.sqrt(2 * p.elements) * 2 ** -52 * 8400,
        note: 'largest difference in ω² over six modes, in units of EI/(ρA ℓ⁴)',
      });
    },
  );
});
