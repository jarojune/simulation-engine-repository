import { describe, expect, it } from 'vitest';
import { binomialBig, erf, lnBinomial, lnFactorial, lnGamma } from './special';

describe('special functions', () => {
  it('lnGamma matches known values', () => {
    expect(lnGamma(0.5)).toBeCloseTo(0.5 * Math.log(Math.PI), 13);
    expect(lnGamma(10)).toBeCloseTo(Math.log(362880), 12);
    expect(lnGamma(171.5)).toBeCloseTo(709.1431630309282, 9); // Python math.lgamma
  });

  it('lnFactorial agrees with exact factorials', () => {
    let f = 1;
    for (let n = 1; n <= 25; n++) {
      f *= n;
      expect(lnFactorial(n)).toBeCloseTo(Math.log(f), 10);
    }
  });

  it('lnBinomial agrees with exact BigInt binomials', () => {
    for (const [n, k] of [
      [10, 3],
      [52, 5],
      [200, 100],
      [1000, 7],
    ] as const) {
      const exact = binomialBig(n, k);
      expect(lnBinomial(n, k)).toBeCloseTo(Math.log(Number(exact)), 9);
    }
    expect(binomialBig(52, 5)).toBe(2_598_960n);
  });

  it('erf matches tabulated values', () => {
    expect(erf(0)).toBe(0);
    expect(erf(0.5)).toBeCloseTo(0.5204998778130465, 14);
    expect(erf(1)).toBeCloseTo(0.8427007929497149, 14);
    expect(erf(2)).toBeCloseTo(0.9953222650189527, 14);
    expect(erf(3)).toBeCloseTo(0.9999779095030014, 14);
    expect(erf(-1)).toBeCloseTo(-0.8427007929497149, 14);
  });
});
