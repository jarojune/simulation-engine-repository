import { describe, expect, it } from 'vitest';
import { WCA_CUTOFF, wcaPotential, wcaSecondVirial2d } from './virial.js';

describe('WCA potential', () => {
  it('is zero (and smooth) at the cutoff and has minimum value 0', () => {
    expect(wcaPotential(WCA_CUTOFF)).toBe(0);
    expect(wcaPotential(WCA_CUTOFF - 1e-9)).toBeCloseTo(0, 12);
    expect(wcaPotential(1)).toBeCloseTo(1, 12);
  });
});

describe('second virial coefficient of the 2D WCA fluid', () => {
  // Independent midpoint-rule integration (400 000 points) in Python.
  it.each([
    [0.01, 1.9246087358229245],
    [1.0, 1.6228465110745718],
    [2.5, 1.5087176028546516],
    [10.0, 1.3127303758271516],
  ])('B₂(T* = %f) = %f σ²', (T, expected) => {
    expect(wcaSecondVirial2d(T)).toBeCloseTo(expected, 6);
  });

  it('approaches hard disks of diameter 2^{1/6}σ as T → 0 and shrinks as T rises', () => {
    expect(wcaSecondVirial2d(1e-4) / ((Math.PI * WCA_CUTOFF ** 2) / 2)).toBeGreaterThan(0.99);
    let prev = Infinity;
    for (const T of [0.1, 0.5, 1, 2, 5, 20]) {
      const b = wcaSecondVirial2d(T);
      expect(b).toBeLessThan(prev);
      prev = b;
    }
  });
});
