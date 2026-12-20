import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRng, defaultParams } from '@simengr/kernel';
import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import { type DrivelineParams, SCENE, driveline as engine } from './driveline.js';

/**
 * Driveline against PyChrono (P4-D11, P5-D9): traces recorded once by
 * tools/references/driveline-pychrono.py and checked in with Chrono's version, so CI needs no
 * Chrono. The script and the file are described in reference/README.md.
 */

interface ReferenceCase {
  readonly name: string;
  readonly resolution: 'fine' | 'default';
  readonly params: DrivelineParams;
  readonly dt: number;
  readonly every: number;
  readonly chronoStep: number;
  readonly chronoMethod: 'trapezoidal' | 'euler';
  readonly channels: Readonly<Record<string, readonly number[]>>;
  readonly errors: Readonly<Record<string, readonly number[]>>;
  /** How well Chrono met its constraints, read from its motion (see the script). */
  readonly solver: {
    readonly maxNewtonIterations: number;
    readonly newtonLimit: number;
    readonly gearResidual: number;
    readonly overCapacity: number;
    readonly slidingShortfall: number;
    readonly lockedSlip: number;
  };
  /** Chrono's lock-up time, s, and its error estimate; absent if the clutch never locks for good. */
  readonly lockTime?: number;
  readonly lockTimeError?: number;
}

interface ReferenceFile {
  readonly engine: string;
  readonly reference: string;
  readonly chronoVersion: string;
  readonly script: string;
  readonly scriptSha256: string;
  readonly cases: readonly ReferenceCase[];
}

const reference = JSON.parse(
  readFileSync(new URL('../reference/pychrono.json', import.meta.url), 'utf8'),
) as ReferenceFile;

/** The engine's comparison resolutions; half of each gives its own error estimate. */
const RESOLUTIONS = {
  fine: { stepsPerPeriod: 2000, maxTimestep: 1e-4 },
  default: { stepsPerPeriod: 200, maxTimestep: 1e-3 },
} as const;

function coarser(p: DrivelineParams): DrivelineParams {
  return { ...p, stepsPerPeriod: p.stepsPerPeriod / 2, maxTimestep: p.maxTimestep * 2 };
}

/**
 * The engine's observables named in `keys`, every `every` steps, starting with t = 0; and the
 * end of the step in which the clutch last went from slipping to locked (NaN if never).
 */
function trace(p: DrivelineParams, keys: readonly string[], every: number, samples: number) {
  const rng = createRng(testSeed(1));
  const s = engine.init(p, rng);
  const dt = engine.timestep(p);
  const out: Record<string, number[]> = Object.fromEntries(keys.map((k) => [k, []]));
  const take = () => {
    const o = engine.observe(s, p) as Record<string, number>;
    for (const k of keys) out[k]!.push(o[k]!);
  };
  let lock = NaN;
  take();
  for (let i = 0; i < samples; i++) {
    for (let j = 0; j < every; j++) {
      const was = s.locked;
      engine.step(s, p, dt, rng);
      if (s.locked && !was) lock = s.t;
      if (!s.locked) lock = NaN;
    }
    take();
  }
  return { out, lock };
}

const CLUTCH_CHANNELS = ['clutchSlip', 'clutchTorque', 'clutchLoss'];

describe('Driveline: PyChrono reference', () => {
  it('the traces were recorded by the checked-in script, for every preset at both resolutions', () => {
    expect(reference.engine).toBe('driveline');
    expect(reference.chronoVersion).toMatch(/^\d+\.\d+/);
    const script = readFileSync(new URL(`../../../${reference.script}`, import.meta.url));
    expect(createHash('sha256').update(script).digest('hex')).toBe(reference.scriptSha256);
    const presets = engine.manifest.presets!;
    expect(reference.cases.map((c) => `${c.name} ${c.resolution}`)).toEqual(
      (['fine', 'default'] as const).flatMap((r) => presets.map((p) => `${p.id} ${r}`)),
    );
    for (const c of reference.cases) {
      const preset = presets.find((p) => p.id === c.name)!;
      const p = { ...defaultParams(engine.params), ...preset.params, ...RESOLUTIONS[c.resolution] };
      expect(c.params).toEqual(p);
      expect(c.dt).toBe(engine.timestep(p));
      // The channels: time, the speeds and twists the scene reports, and the clutch's.
      const o = engine.observe(engine.init(p, createRng(1)), p);
      const hasClutch = o.clutchSlip !== undefined;
      const expected = Object.keys(o).filter(
        (k) =>
          k === 't' || /^(omega|twist)\d$/.test(k) || (hasClutch && CLUTCH_CHANNELS.includes(k)),
      );
      expect(Object.keys(c.channels).sort()).toEqual(expected.sort());
    }
  });

  it('Chrono met its constraints: the gear held, and the clutch passed its capacity while slipping, never more, and held once locked', () => {
    // Read from Chrono's motion, not from the solvers' configured tolerances (issue 91).
    // Newton's iterations reach their limit in some steps of the trapezoidal cases, because
    // a relative tolerance of 10⁻¹⁴ is not always reachable in floating point; the residuals
    // here show what the iterations reached.
    for (const c of reference.cases) {
      const speeds = Object.keys(c.channels)
        .filter((k) => k.startsWith('omega'))
        .flatMap((k) => c.channels[k]!);
      const scale = Math.max(...speeds.map(Math.abs));
      const cap = c.params.clutchCapacity * c.params.clutch;
      expect(c.solver.gearResidual, c.name).toBeLessThanOrEqual(1e-9 * scale);
      expect(c.solver.overCapacity, c.name).toBeLessThanOrEqual(1e-9 * cap);
      expect(c.solver.slidingShortfall, c.name).toBeLessThanOrEqual(1e-9 * cap);
      if (c.lockTime !== undefined) expect(c.solver.lockedSlip).toBeLessThanOrEqual(1e-9 * scale);
      if (c.chronoMethod === 'trapezoidal') expect(c.solver.maxNewtonIterations).toBeGreaterThan(0);
    }
  });

  it.for(reference.cases.map((c) => [`${c.name}, ${c.resolution} resolution`, c] as const))(
    'agrees with PyChrono on preset %s: every speed and twist, and the clutch’s slip, torque, heat and lock-up time, within both methods’ error estimates @claim:driveline/pychrono',
    ([, c], ctx) => {
      const keys = Object.keys(c.channels);
      const samples = c.channels.t!.length - 1;
      const fine = trace(c.params, keys, c.every, samples);
      const coarse = trace(coarser(c.params), keys, c.every / 2, samples);
      // Both sample the same instants.
      for (let i = 0; i <= samples; i++)
        expect(Math.abs(fine.out.t![i]! - c.channels.t![i]!)).toBeLessThanOrEqual(
          1e-9 * c.channels.t![samples]!,
        );
      // Error analysis: each method's error is estimated by Richardson extrapolation from a
      // run at half the resolution: a third of the difference for a second-order method, the
      // whole difference for a first-order one. The engine is second order where the motion
      // is smooth and places its clutch's events within the step; in the scenes with a
      // clutch its estimate is still taken as first order, the safer choice (the allowance is
      // empirical, not a proven bound). Chrono's comes from the script's second run
      // (trapezoidal, second order, without a clutch; implicit Euler, first order, with one).
      // Over a whole trace, the largest of the two estimates, summed, bounds the largest gap
      // between the methods, with 10 % for the estimates' own higher-order error and 10⁻⁹ of
      // the channel's largest value for rounding and Chrono's solver (a channel that is zero
      // throughout gets no allowance but the estimates). Each channel in its own unit.
      const clutch = c.params.scene === SCENE.clutch || c.params.scene === SCENE.engineLine;
      const engineFactor = clutch ? 1 : 1 / 3;
      for (const key of keys) {
        if (key === 't') continue;
        const chrono = c.channels[key]!;
        const chronoError = c.errors[key]!;
        expect(fine.out[key]!.length).toBe(chrono.length);
        let gap = 0;
        let engineError = 0;
        let chronoMax = 0;
        let scale = 0;
        for (let i = 0; i < chrono.length; i++) {
          gap = Math.max(gap, Math.abs(fine.out[key]![i]! - chrono[i]!));
          engineError = Math.max(
            engineError,
            Math.abs(coarse.out[key]![i]! - fine.out[key]![i]!) * engineFactor,
          );
          chronoMax = Math.max(chronoMax, chronoError[i]!);
          scale = Math.max(scale, Math.abs(chrono[i]!));
        }
        claim(ctx, {
          measured: gap,
          tolerance: 1.1 * (engineError + chronoMax) + 1e-9 * scale,
          note: `${key}: largest gap to Chrono over ${chrono.length} samples`,
        });
      }
      // The lock-up: the engine places it within the step whose end, fine.lock, first reports
      // it, so it lies in (fine.lock − h, fine.lock]; Chrono's is at the end of one of its
      // steps, with its own estimate.
      expect(Number.isNaN(fine.lock)).toBe(c.lockTime === undefined);
      if (c.lockTime !== undefined)
        claim(ctx, {
          measured: Math.abs(fine.lock - c.dt / 2 - c.lockTime),
          tolerance: c.dt / 2 + 1.1 * c.lockTimeError! + c.chronoStep,
          note: 'lock-up time: the middle of the engine’s locking step less Chrono’s, s',
        });
    },
  );
});
