import { describe, expect, it } from 'vitest';
import {
  Histogram,
  RunningStats,
  blockAverage,
  chiSquaredTest,
  ksTest,
  mean,
  variance,
} from './stats.js';
import { createRng } from './rng.js';

describe('RunningStats', () => {
  it('matches two-pass mean and variance', () => {
    const rng = createRng(3);
    const xs = Array.from({ length: 5000 }, () => 1e6 + rng.normal());
    const rs = new RunningStats();
    xs.forEach((x) => rs.push(x));
    expect(rs.mean).toBeCloseTo(mean(xs), 9);
    expect(rs.variance).toBeCloseTo(variance(xs), 9);
    expect(rs.count).toBe(5000);
  });
});

describe('blockAverage', () => {
  it('corrects the error bar for correlated samples (AR(1) process)', () => {
    // x_{t+1} = φ x_t + noise has stationary variance 1/(1−φ²) and integrated autocorrelation
    // time (1+φ)/(1−φ), so the true standard error of the mean is √(var·τ/n).
    const rng = createRng(11);
    const phi = 0.9;
    const n = 200_000;
    const xs: number[] = [];
    let x = 0;
    for (let i = 0; i < n; i++) {
      x = phi * x + rng.normal();
      xs.push(x);
    }
    const naive = Math.sqrt(variance(xs) / n);
    const trueErr = Math.sqrt(((1 / (1 - phi * phi)) * ((1 + phi) / (1 - phi))) / n);
    const block = blockAverage(xs, 50);
    expect(block.stdErr).toBeGreaterThan(3 * naive);
    expect(block.stdErr / trueErr).toBeGreaterThan(0.6);
    expect(block.stdErr / trueErr).toBeLessThan(1.5);
  });
});

describe('Histogram', () => {
  it('estimates a density that integrates to the in-range fraction', () => {
    const rng = createRng(8);
    const h = new Histogram(0, 1, 20).pushAll(Array.from({ length: 10_000 }, () => rng.next()));
    const total = h.density().reduce((s, d) => s + d * h.width, 0);
    expect(total).toBeCloseTo(1, 12);
    expect(h.outside).toBe(0);
  });
});

describe('ksTest', () => {
  it('rejects samples from the wrong distribution', () => {
    const rng = createRng(4);
    const xs = Array.from({ length: 2000 }, () => rng.next() ** 2);
    expect(ksTest(xs, (x) => x).pValue).toBeLessThan(1e-6);
  });
});

describe('chiSquaredTest', () => {
  it('accepts samples from the model and rejects samples from another', () => {
    const rng = createRng(17);
    const p = [0.1, 0.2, 0.3, 0.4];
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < 4000; i++) {
      const u = rng.next();
      counts[u < 0.1 ? 0 : u < 0.3 ? 1 : u < 0.6 ? 2 : 3]!++;
    }
    const good = chiSquaredTest(counts, p);
    expect(good.dof).toBe(3);
    expect(good.pValue).toBeGreaterThan(0.01);
    expect(chiSquaredTest(counts, [0.25, 0.25, 0.25, 0.25]).pValue).toBeLessThan(1e-10);
  });

  it('p-values of true models are uniform: about 5% fall below 0.05', () => {
    const rng = createRng(29);
    const p = [0.5, 0.25, 0.125, 0.125];
    let below = 0;
    const trials = 400;
    for (let t = 0; t < trials; t++) {
      const c = [0, 0, 0, 0];
      for (let i = 0; i < 200; i++) {
        const u = rng.next();
        c[u < 0.5 ? 0 : u < 0.75 ? 1 : u < 0.875 ? 2 : 3]!++;
      }
      if (chiSquaredTest(c, p).pValue < 0.05) below++;
    }
    expect(below / trials).toBeGreaterThan(0.02);
    expect(below / trials).toBeLessThan(0.09);
  });

  it('merges sparse bins and puts missing probability in the last bin', () => {
    const r = chiSquaredTest([50, 30, 1, 0, 0], [0.5, 0.3, 0.01, 0.005, 0.001]);
    expect(r.bins).toBe(3);
    expect(r.dof).toBe(2);
  });
});
