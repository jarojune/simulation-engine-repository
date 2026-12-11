import { describe, expect, it } from 'vitest';
import {
  binaryEntropy,
  binaryEntropyBits,
  doubleWell,
  eraseBits,
  erasureSchedule,
  landauerBound,
  partialErasureBound,
  szilardCycles,
  szilardMeanWork,
  szilardWork,
} from './information.js';
import { createRng } from '@simengr/kernel';

describe('information and thermodynamics @concept:information-and-thermodynamics', () => {
  it('Landauer: one bit at room temperature costs at least 2.87 zJ', () => {
    // k_B·300 K·ln 2 = 2.8710e-21 J
    expect(landauerBound(300)).toBeCloseTo(2.871e-21, 24);
    expect(landauerBound(300, 8)).toBeCloseTo(8 * landauerBound(300), 30);
    expect(partialErasureBound(1)).toBeCloseTo(Math.LN2, 12);
    expect(partialErasureBound(0.5)).toBeCloseTo(0, 12);
  });

  it('binary entropy: one bit for a fair coin, symmetric, concave', () => {
    expect(binaryEntropyBits(0.5)).toBeCloseTo(1, 12);
    expect(binaryEntropy(0)).toBe(0);
    for (const p of [0.1, 0.3, 0.45])
      expect(binaryEntropy(p)).toBeCloseTo(binaryEntropy(1 - p), 12);
    expect(binaryEntropy(0.3)).toBeGreaterThan((binaryEntropy(0.1) + binaryEntropy(0.5)) / 2);
  });

  it('Szilard: a centred partition yields kT ln 2 per cycle; off-centre yields the information', () => {
    expect(szilardWork(0.5, 'left')).toBeCloseTo(Math.LN2, 12);
    expect(szilardMeanWork(0.5)).toBeCloseTo(Math.LN2, 12);
    for (const f of [0.1, 0.25, 0.5]) {
      const { works } = szilardCycles(f, 100000, createRng(1));
      const mean = works.reduce((a, b) => a + b, 0) / works.length;
      expect(mean).toBeCloseTo(szilardMeanWork(f), 2);
      // never more than kT ln 2 on average
      expect(mean).toBeLessThan(Math.LN2 + 0.01);
    }
  });

  it('the erasure protocol lowers, tilts, raises and untilts the double well', () => {
    expect(erasureSchedule(0)).toEqual({ b: 1, f: 0 });
    expect(erasureSchedule(0.25)).toEqual({ b: 0, f: 0 });
    expect(erasureSchedule(0.5)).toEqual({ b: 0, f: 1 });
    expect(erasureSchedule(0.75)).toEqual({ b: 1, f: 1 });
    expect(erasureSchedule(1)).toEqual({ b: 1, f: 0 });
    // wells at ±1, barrier E_b at the top
    expect(doubleWell(0, 12, 1, 0) - doubleWell(1, 12, 1, 0)).toBeCloseTo(12, 12);
  });

  it('erasing a bit: slow erasure nears kT ln 2 and never beats the bound on average', () => {
    const results = [1, 4, 30].map((duration) => {
      const r = eraseBits(createRng(duration), { duration, runs: 240 });
      const n = r.works.length;
      const mean = r.works.reduce((a, b) => a + b, 0) / n;
      const sd = Math.sqrt(r.works.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
      return { r, mean, se: sd / Math.sqrt(n) };
    });
    // faster costs more
    expect(results[0]!.mean).toBeGreaterThan(results[1]!.mean);
    expect(results[1]!.mean).toBeGreaterThan(results[2]!.mean);
    for (const { r, mean, se } of results)
      expect(mean).toBeGreaterThan(partialErasureBound(r.success) - 3 * se);
    const slow = results[2]!;
    expect(slow.r.success).toBeGreaterThan(0.95);
    expect(slow.mean).toBeLessThan(Math.LN2 + 0.35);
    // individual erasures fluctuate below the bound
    expect(Array.from(slow.r.works).some((w) => w < Math.LN2)).toBe(true);
    // about half the bits started on the wrong side
    expect(slow.r.startedLeft).toBeGreaterThan(0.35);
    expect(slow.r.startedLeft).toBeLessThan(0.65);
  });
});
