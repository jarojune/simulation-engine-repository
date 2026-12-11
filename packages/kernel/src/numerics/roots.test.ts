import { describe, expect, it } from 'vitest';
import { RootError, bracketRoot, brent } from './roots.js';

describe('Brent root finder', () => {
  it('solves cos x = x (Dottie number)', () => {
    const r = brent((x) => Math.cos(x) - x, 0, 1);
    expect(r.converged).toBe(true);
    expect(r.root).toBeCloseTo(0.7390851332151607, 14);
  });

  it('handles a cubic with a nearby double turning point', () => {
    const r = brent((x) => (x - 1) * (x - 1) * (x + 2), -3, 0);
    expect(r.root).toBeCloseTo(-2, 12);
  });

  it('converges quickly on smooth functions', () => {
    const r = brent((x) => Math.exp(x) - 5, 0, 10);
    expect(r.root).toBeCloseTo(Math.log(5), 12);
    expect(r.iterations).toBeLessThan(20);
  });

  it('refuses an interval that does not bracket a root', () => {
    expect(() => brent((x) => x * x + 1, -1, 1)).toThrow(RootError);
  });
});

describe('bracketRoot', () => {
  it('finds a bracket across many orders of magnitude on a log scale', () => {
    const f = (x: number) => x - 3.7e-9;
    const [lo, hi] = bracketRoot(f, 1, { positive: true });
    expect(lo).toBeGreaterThan(0);
    expect(f(lo) * f(hi)).toBeLessThanOrEqual(0);
  });

  it('finds a bracket for signed roots', () => {
    const f = (x: number) => x + 1234.5;
    const [lo, hi] = bracketRoot(f, 0);
    expect(f(lo) * f(hi)).toBeLessThanOrEqual(0);
  });
});
