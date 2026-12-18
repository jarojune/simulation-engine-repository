import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRng, defaultParams } from '@simengr/kernel';
import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import { type VibrationParams, vibrationLab as engine } from './vibration-lab.js';

/**
 * Vibration Lab against PyChrono (P4-D11, P5-D9): traces recorded once by
 * tools/references/vibration-lab-pychrono.py and checked in with Chrono's version, so CI needs
 * no Chrono. The script and the file are described in reference/README.md.
 */

interface ReferenceCase {
  readonly name: string;
  readonly params: VibrationParams;
  readonly dt: number;
  readonly every: number;
  readonly chronoStep: number;
  readonly x: readonly number[];
  readonly v: readonly number[];
  readonly xError: readonly number[];
  readonly vError: readonly number[];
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

/** The engine's displacement every `every` steps, starting with t = 0. */
function trace(p: VibrationParams, every: number, samples: number): number[] {
  const rng = createRng(testSeed(1));
  const s = engine.init(p, rng);
  const dt = engine.timestep(p);
  const xs = [s.x];
  for (let i = 0; i < samples; i++) {
    for (let j = 0; j < every; j++) engine.step(s, p, dt, rng);
    xs.push(s.x);
  }
  return xs;
}

describe('Vibration Lab: PyChrono reference', () => {
  it('the traces were recorded by the checked-in script, for every preset', () => {
    expect(reference.engine).toBe('vibration-lab');
    expect(reference.chronoVersion).toMatch(/^\d+\.\d+/);
    const script = readFileSync(new URL(`../../../${reference.script}`, import.meta.url));
    expect(createHash('sha256').update(script).digest('hex')).toBe(reference.scriptSha256);
    const presets = engine.manifest.presets!;
    expect(reference.cases.map((c) => c.name)).toEqual(presets.map((p) => p.id));
    for (const [i, c] of reference.cases.entries()) {
      const p = { ...defaultParams(engine.params), ...presets[i]!.params, stepsPerPeriod: 2000 };
      expect(c.params).toEqual(p);
      expect(c.dt).toBe(engine.timestep(p));
    }
  });

  it.for(reference.cases.map((c) => [c.name, c] as const))(
    'agrees with PyChrono on preset %s, within both methods’ error estimates @claim:vibration-lab/pychrono',
    ([, c], ctx) => {
      const samples = c.x.length - 1;
      const fine = trace(c.params, c.every, samples);
      const coarse = trace({ ...c.params, stepsPerPeriod: 1000 }, c.every / 2, samples);
      // Error analysis: both methods are second order, so each one's error is estimated by
      // Richardson extrapolation, a third of the difference between a run and one at half the
      // resolution: the engine's from its run at 1000 steps a period, Chrono's from the
      // script's second run. Their sum bounds the gap between the two, with 10 % for the
      // estimates' own higher-order error and 10⁻¹² m for rounding.
      let gap = 0;
      let engineError = 0;
      let chronoError = 0;
      for (let i = 0; i <= samples; i++) {
        gap = Math.max(gap, Math.abs(fine[i]! - c.x[i]!));
        engineError = Math.max(engineError, Math.abs(coarse[i]! - fine[i]!) / 3);
        chronoError = Math.max(chronoError, c.xError[i]!);
      }
      claim(ctx, {
        measured: gap,
        tolerance: 1.1 * (engineError + chronoError) + 1e-12,
        note: `largest |x − x_Chrono| over ${samples} samples in 10 s, m`,
      });
    },
  );
});
