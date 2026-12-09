import { describe, expect, it } from 'vitest';
import { Histogram, RunningStats, blockAverage, ksTest, mean, variance } from './stats';
import { createRng } from './rng';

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
