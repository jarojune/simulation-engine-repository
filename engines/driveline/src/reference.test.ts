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
  readonly params: DrivelineParams;
  readonly dt: number;
  readonly every: number;
  readonly chronoStep: number;
  readonly chronoMethod: 'trapezoidal' | 'euler';
  readonly channels: Readonly<Record<string, readonly number[]>>;
  readonly errors: Readonly<Record<string, readonly number[]>>;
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

/** The engine's comparison resolution, and half of it for its own error estimate. */
const FINE = { stepsPerPeriod: 2000, maxTimestep: 1e-4 };
const COARSE = { stepsPerPeriod: 1000, maxTimestep: 2e-4 };

/** The engine's observables named in `keys`, every `every` steps, starting with t = 0. */
function trace(p: DrivelineParams, keys: readonly string[], every: number, samples: number) {
  const rng = createRng(testSeed(1));
  const s = engine.init(p, rng);
  const dt = engine.timestep(p);
  const out: Record<string, number[]> = Object.fromEntries(keys.map((k) => [k, []]));
  const take = () => {
    const o = engine.observe(s, p) as Record<string, number>;
    for (const k of keys) out[k]!.push(o[k]!);
  };
  take();
  for (let i = 0; i < samples; i++) {
    for (let j = 0; j < every; j++) engine.step(s, p, dt, rng);
    take();
  }
  return out;
}

describe('Driveline: PyChrono reference', () => {
  it('the traces were recorded by the checked-in script, for every preset', () => {
    expect(reference.engine).toBe('driveline');
    expect(reference.chronoVersion).toMatch(/^\d+\.\d+/);
    const script = readFileSync(new URL(`../../../${reference.script}`, import.meta.url));
    expect(createHash('sha256').update(script).digest('hex')).toBe(reference.scriptSha256);
    const presets = engine.manifest.presets!;
    expect(reference.cases.map((c) => c.name)).toEqual(presets.map((p) => p.id));
    for (const [i, c] of reference.cases.entries()) {
      const p = { ...defaultParams(engine.params), ...presets[i]!.params, ...FINE };
      expect(c.params).toEqual(p);
      expect(c.dt).toBe(engine.timestep(p));
      // The channels are the speeds and twists the scene reports.
      const o = engine.observe(engine.init(p, createRng(1)), p);
      const expected = Object.keys(o).filter((k) => /^(omega|twist)\d$/.test(k));
      expect(Object.keys(c.channels).sort()).toEqual(expected.sort());
    }
  });

  it.for(reference.cases.map((c) => [c.name, c] as const))(
    'agrees with PyChrono on preset %s, every shaft’s speed and every spring’s twist, within both methods’ error estimates @claim:driveline/pychrono',
    ([, c], ctx) => {
      const keys = Object.keys(c.channels);
      const samples = c.channels[keys[0]!]!.length - 1;
      const fine = trace(c.params, keys, c.every, samples);
      const coarse = trace({ ...c.params, ...COARSE }, keys, c.every / 2, samples);
      // Error analysis: each method's error is estimated by Richardson extrapolation from a
      // run at half the resolution: a third of the difference for a second-order method, the
      // whole difference for a first-order one. The engine is second order where the motion
      // is smooth, but a clutch's lock-up lands on the end of a step, so in the scenes with a
      // clutch its estimate is taken as first order. Chrono's comes from the script's second
      // run (trapezoidal, second order, without a clutch; implicit Euler, first order, with
      // one). Over a whole trace, the largest of the two estimates, summed, bounds the largest
      // gap between the methods, with 10 % for the estimates' own higher-order error and 10⁻⁹
      // of the channel's largest value for rounding and Chrono's solver tolerance. Each
      // channel is checked in its own unit (rad/s or rad).
      const clutch = c.params.scene === SCENE.clutch || c.params.scene === SCENE.engineLine;
      const engineFactor = clutch ? 1 : 1 / 3;
      for (const key of keys) {
        const chrono = c.channels[key]!;
        const chronoError = c.errors[key]!;
        expect(fine[key]!.length).toBe(chrono.length);
        let gap = 0;
        let engineError = 0;
        let chronoMax = 0;
        let scale = 0;
        for (let i = 0; i < chrono.length; i++) {
          gap = Math.max(gap, Math.abs(fine[key]![i]! - chrono[i]!));
          engineError = Math.max(
            engineError,
            Math.abs(coarse[key]![i]! - fine[key]![i]!) * engineFactor,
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
    },
  );
});
