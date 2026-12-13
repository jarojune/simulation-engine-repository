import { createRng } from '@simengr/kernel';
import { describe, expect, it } from 'vitest';
import { EngineDriver } from './driver.js';
import { Averages, Estimator } from './estimator.js';
import { walkers } from './fixtures/walkers.js';

// thermo-explore's WeightedSamples tests, unchanged but for the name. Its RingBuffer and
// Recorder tests stay in thermo-explore with the classes.
describe('Estimator', () => {
  it('compaction preserves the weighted mean exactly', () => {
    const rng = createRng(1);
    const w = new Estimator(64);
    let sw = 0;
    let swv = 0;
    for (let i = 0; i < 1000; i++) {
      const v = rng.normal();
      const wt = rng.uniform(0.5, 1.5);
      w.push(v, wt);
      sw += wt;
      swv += wt * v;
    }
    expect(w.length).toBeLessThanOrEqual(64);
    expect(w.estimate()!.mean).toBeCloseTo(swv / sw, 12);
    expect(w.estimate()!.weight).toBeCloseTo(sw, 9);
  });

  it('gives σ/√n for independent samples', () => {
    const trials = 200;
    let covered = 0;
    for (let t = 0; t < trials; t++) {
      const rng = createRng(100 + t);
      const w = new Estimator();
      for (let i = 0; i < 2000; i++) w.push(rng.normal(), 1);
      const e = w.estimate(20)!;
      expect(e.stderr).toBeGreaterThan(0.5 / Math.sqrt(2000));
      expect(e.stderr).toBeLessThan(1.6 / Math.sqrt(2000));
      if (Math.abs(e.mean) < e.stderr) covered++;
    }
    // ±1 standard error covers about 68 % (t-distribution with 19 dof: ≈ 67 %).
    expect(covered / trials).toBeGreaterThan(0.55);
    expect(covered / trials).toBeLessThan(0.8);
  });

  it('estimates the true error of correlated samples (AR(1), τ ≈ 20), across compaction', () => {
    // 20 000 samples overflow the 4096-sample store several times, exercising pooling.
    const phi = 0.95;
    const n = 20000;
    const truth = Math.sqrt((1 + phi) / (1 - phi) / n); // ≈ 6.2 × the naive σ/√n
    const ratios: number[] = [];
    for (let seed = 0; seed < 40; seed++) {
      const rng = createRng(seed);
      const w = new Estimator();
      let x = 0;
      for (let i = 0; i < n; i++) {
        x = phi * x + Math.sqrt(1 - phi * phi) * rng.normal();
        w.push(x, 1);
      }
      ratios.push(w.estimate(10)!.stderr / truth);
    }
    const meanRatio = ratios.reduce((a, r) => a + r, 0) / ratios.length;
    // Unbiased on average (a stride bug once inflated this to 1.75) …
    expect(meanRatio).toBeGreaterThan(0.85);
    expect(meanRatio).toBeLessThan(1.15);
    // … and far above the naive error that ignores correlation.
    expect(Math.min(...ratios) * truth * Math.sqrt(n)).toBeGreaterThan(2);
  });

  it('withholds error bars until there are enough samples', () => {
    const w = new Estimator();
    for (let i = 0; i < 5; i++) w.push(i, 1);
    expect(w.estimate()!.stderr).toBeNaN();
    w.push(1, 0); // zero weight ignored
    w.push(NaN, 1); // non-finite ignored
    expect(w.length).toBe(5);
  });
});

describe('Averages', () => {
  it('averages a run’s observables and measurements over time, with se for se: true keys', () => {
    const d = new EngineDriver(walkers, { N: 200 }, 3);
    const avg = new Averages(walkers);
    for (let i = 0; i < 400; i++) avg.push(d.tick(10, false));
    const v = avg.values();
    // Uniform walkers on [0, 10]: ⟨x⟩ = 5.
    expect(v.xMean).toBeGreaterThan(4);
    expect(v.xMean).toBeLessThan(6);
    expect(v['xMean.se']).toBeGreaterThan(0);
    expect(v.rate).toBeGreaterThan(0);
    expect(v['rate.se']).toBeGreaterThan(0);
    expect(v.x2).toBeDefined();
    expect('x2.se' in v).toBe(false); // not declared se: true
    expect('hits' in v).toBe(false); // cumulative: never averaged
    expect('t' in v).toBe(false);
    expect(avg.get('rate')!.blocks).toBe(10);
  });

  it('weights each frame by the time it covers, and ignores refreshes', () => {
    const d = new EngineDriver(walkers, {}, 1);
    const avg = new Averages(walkers);
    const f0 = d.tick(0, false);
    const f1 = d.tick(10, false);
    const f2 = d.tick(30, false);
    for (const f of [f0, f1, d.tick(0, false), f2]) avg.push(f);
    const w1 = f1.obs.t! - f0.obs.t!;
    const w2 = f2.obs.t! - f1.obs.t!;
    expect(avg.get('x2')!.mean).toBeCloseTo((w1 * f1.obs.x2! + w2 * f2.obs.x2!) / (w1 + w2), 12);
    expect(avg.get('x2')!.weight).toBeCloseTo(w1 + w2, 12);
  });

  it('restarts on a change, and clears on re-initialisation', () => {
    const d = new EngineDriver(walkers, {}, 1);
    const avg = new Averages(walkers);
    for (let i = 0; i < 5; i++) avg.push(d.tick(10, false));
    d.setInputs({ bias: 0.2 });
    const after = d.tick(10, false);
    avg.push(after);
    // Only the frame after the change counts, with the time since the previous frame.
    expect(avg.get('x2')!.mean).toBe(after.obs.x2);
    expect(avg.get('x2')!.weight).toBeCloseTo(0.1, 12);
    d.setParams({ N: 10 });
    avg.push(d.tick(0, false));
    expect(avg.values()).toEqual({});
  });

  it('needs the observable t', () => {
    const avg = new Averages(walkers);
    const f = new EngineDriver(walkers).tick(1);
    expect(() => avg.push({ ...f, obs: { x2: 1 } })).toThrow(/needs an observable "t"/);
  });
});
