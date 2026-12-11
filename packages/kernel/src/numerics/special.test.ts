import { describe, expect, it } from 'vitest';
import { binomialBig, erf, gammaQ, lnBinomial, lnFactorial, lnGamma } from './special.js';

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

describe('regularized incomplete gamma Q(a, x)', () => {
  it('matches closed forms: Q(1, x) = e^{−x}, Q(1/2, x) = erfc √x, Q(2, x) = (1 + x) e^{−x}', () => {
    for (const x of [0, 0.01, 0.5, 1, 2, 3.5, 10, 40]) {
      expect(gammaQ(1, x)).toBeCloseTo(Math.exp(-x), 12);
      expect(gammaQ(0.5, x)).toBeCloseTo(1 - erf(Math.sqrt(x)), 7);
      expect(gammaQ(2, x)).toBeCloseTo((1 + x) * Math.exp(-x), 12);
    }
  });

  it('is the χ² survival function: Q(k/2, x/2) at tabulated critical values', () => {
    // 5% critical values of χ² for 1, 5 and 10 degrees of freedom.
    expect(gammaQ(0.5, 3.841459 / 2)).toBeCloseTo(0.05, 6);
    expect(gammaQ(2.5, 11.0705 / 2)).toBeCloseTo(0.05, 5);
    expect(gammaQ(5, 18.307 / 2)).toBeCloseTo(0.05, 4);
  });
});
