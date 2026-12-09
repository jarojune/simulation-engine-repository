import { describe, expect, it } from 'vitest';
import { createRng } from '@thermo/core';
import { RingBuffer, Recorder, WeightedSamples } from './recorder';
import { EngineDriver, type Frame } from './driver';

describe('RingBuffer', () => {
  it('keeps the newest values, oldest first', () => {
    const r = new RingBuffer(3);
    [1, 2, 3, 4, 5].forEach((v) => r.push(v));
    expect([...r.toArray()]).toEqual([3, 4, 5]);
  });
});

describe('WeightedSamples', () => {
  it('compaction preserves the weighted mean exactly', () => {
    const rng = createRng(1);
    const w = new WeightedSamples(64);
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
      const w = new WeightedSamples();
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
      const w = new WeightedSamples();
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
    const w = new WeightedSamples();
    for (let i = 0; i < 5; i++) w.push(i, 1);
    expect(w.estimate()!.stderr).toBeNaN();
    w.push(1, 0); // zero weight ignored
    w.push(NaN, 1); // non-finite ignored
    expect(w.length).toBe(5);
  });
});

describe('Recorder', () => {
  function run(steps: number[], params = { N: 80, L: 0 }) {
    const d = new EngineDriver('particle-lab', params, 2);
    const rec = new Recorder({ capacity: 50, exclude: ['impulse', 'impulseSmooth', 'perimeter'] });
    const frames: Frame[] = [];
    for (const s of steps) {
      const f = d.tick(s);
      frames.push(f);
      rec.push(f);
    }
    return { d, rec, frames };
  }

  it('averages rates as a ratio of totals', () => {
    const { rec, frames } = run([0, ...Array(30).fill(200)]);
    const first = frames[0]!.obs;
    const last = frames.at(-1)!.obs;
    const span = (last.t! - first.t!) * last.perimeter!;
    const total = (last.impulseSmooth! - first.impulseSmooth!) / span;
    expect(rec.average('P2')!.mean / total).toBeCloseTo(1, 10);
    const wall = (last.impulse! - first.impulse!) / span;
    expect(rec.average('P2wall')!.mean / wall).toBeCloseTo(1, 10);
    expect(rec.keys()).not.toContain('impulse');
  });

  it('aligns series with time and pads missing values', () => {
    const { rec } = run([0, 10, 10, 10]);
    const { t, v } = rec.getSeries('P2');
    expect(t.length).toBe(4);
    expect(v.length).toBe(4);
    expect(Number.isNaN(v[0]!)).toBe(true);
    expect(rec.getSeries('T').v.every(Number.isFinite)).toBe(true);
  });

  it('restarts averages on a parameter change and clears on re-init', () => {
    const { d, rec } = run([0, ...Array(10).fill(50)]);
    expect(rec.average('T')!.samples).toBe(10);
    d.setParams({ T: 600 });
    rec.push(d.tick(50));
    rec.push(d.tick(50));
    expect(rec.average('T')!.samples).toBe(2);
    expect(rec.getSeries('T').t.length).toBe(13);
    d.setParams({ N: 90 });
    rec.push(d.tick(0));
    expect(rec.getSeries('T').t.length).toBe(1);
  });

  it('ignores refresh frames that add no time', () => {
    const { d, rec } = run([0, 10]);
    rec.push(d.tick(0));
    expect(rec.getSeries('T').t.length).toBe(2);
  });

  it('exports CSV with units in the header', () => {
    const { rec } = run([0, 10, 10]);
    const csv = rec.toCSV(['T', 'P2'], { T: 'K', P2: 'N/m' });
    const lines = csv.trim().split('\n');
    expect(lines[0]).toBe('t (s),T (K),P2 (N/m)');
    expect(lines.length).toBe(4);
    expect(lines[1]!.split(',')[2]).toBe(''); // no pressure on the first frame
    expect(Number(lines[2]!.split(',')[1])).toBeGreaterThan(0);
  });
});

describe('Recorder: running totals', () => {
  it('records cumulative observables but does not average them', () => {
    const d = new EngineDriver('particle-lab', { N: 50 }, 1);
    const rec = new Recorder({ cumulative: ['impulse'] });
    for (let i = 0; i < 5; i++) rec.push(d.tick(10));
    expect(rec.keys()).toContain('impulse');
    expect(rec.average('impulse')).toBeNull();
    expect(rec.average('T')).not.toBeNull();
  });
});
