import { describe, expect, it } from 'vitest';
import { createRng, rngFromState } from './rng.js';
import { ksTest } from './stats.js';
import { erf } from './special.js';

describe('seeded RNG (xoshiro128**)', () => {
  it('is reproducible from a seed', () => {
    const a = createRng(42);
    const b = createRng(42);
    for (let i = 0; i < 1000; i++) expect(a.next()).toBe(b.next());
  });

  it('gives different streams for different seeds', () => {
    expect(createRng(1).next()).not.toBe(createRng(2).next());
  });

  it('next() is two steps of nextUint32, 27 bits then 26, written out for speed', () => {
    for (const seed of [0, 1, 7, 0xffffffff, 123456789]) {
      const a = createRng(seed);
      const b = createRng(seed);
      for (let i = 0; i < 10_000; i++) {
        const hi = b.nextUint32() >>> 5;
        const lo = b.nextUint32() >>> 6;
        expect(a.next()).toBe((hi * 67108864 + lo) / 9007199254740992);
      }
      expect(a.state()).toEqual(b.state());
    }
  });

  it('clones and restores state exactly', () => {
    const a = createRng(7);
    for (let i = 0; i < 10; i++) a.normal();
    const b = a.clone();
    const c = rngFromState(a.state());
    const xa = Array.from({ length: 50 }, () => a.next());
    expect(Array.from({ length: 50 }, () => b.next())).toEqual(xa);
    expect(Array.from({ length: 50 }, () => c.next())).toEqual(xa);
  });

  it('state() carries a held normal deviate, so a restored generator continues exactly', () => {
    const a = createRng(11);
    a.normal(); // draws a pair: the second is held
    expect(a.state()).toHaveLength(5);
    const b = rngFromState(a.state());
    const draws = (r: typeof a) => Array.from({ length: 21 }, () => [r.normal(), r.next()]);
    expect(draws(b)).toEqual(draws(a));
    expect(createRng(11).state()).toHaveLength(4);
  });

  it('rngFromState rejects a state that is not one', () => {
    expect(() => rngFromState([1, 2, 3])).toThrow(/4 words/);
    expect(() => rngFromState([1, 2, 3, 0.5])).toThrow(/word 3/);
    expect(() => rngFromState([1, 2, 3, 4, Number.NaN])).toThrow(/held normal/);
  });

  it('produces uniform [0,1) values (KS test, fixed seed)', () => {
    const rng = createRng(2024);
    const xs = Array.from({ length: 20_000 }, () => rng.next());
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThan(1);
    expect(ksTest(xs, (x) => Math.min(Math.max(x, 0), 1)).pValue).toBeGreaterThan(0.01);
  });

  it('produces standard normal deviates (KS test, fixed seed)', () => {
    const rng = createRng(99);
    const xs = Array.from({ length: 20_000 }, () => rng.normal());
    const cdf = (x: number) => 0.5 * (1 + erf(x / Math.SQRT2));
    expect(ksTest(xs, cdf).pValue).toBeGreaterThan(0.01);
  });

  it('int(n) covers 0…n−1 evenly', () => {
    const rng = createRng(5);
    const counts = new Array(6).fill(0);
    for (let i = 0; i < 60_000; i++) counts[rng.int(6)]++;
    for (const c of counts) expect(Math.abs(c - 10_000)).toBeLessThan(400); // ~4σ
  });
});
