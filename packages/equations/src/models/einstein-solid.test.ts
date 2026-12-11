import { describe, expect, it } from 'vitest';
import {
  einsteinProperties,
  lnMultiplicity,
  multiplicity,
  sharedQuanta,
} from './einstein-solid.js';

/** Count microstates by brute force: ways to place q quanta in N oscillators. */
function bruteForce(N: number, q: number): number {
  if (N === 1) return 1;
  let total = 0;
  for (let k = 0; k <= q; k++) total += bruteForce(N - 1, q - k);
  return total;
}

describe('Einstein solid multiplicity @concept:entropy-as-counting', () => {
  it('matches brute-force counting', () => {
    for (let N = 1; N <= 5; N++)
      for (let q = 0; q <= 6; q++) expect(Number(multiplicity(N, q))).toBe(bruteForce(N, q));
  });

  it('Ω(3, 3) = 10 (the textbook table)', () => {
    expect(multiplicity(3, 3)).toBe(10n);
  });

  it('ln Ω is accurate for large systems', () => {
    expect(lnMultiplicity(300, 100)).toBeCloseTo(Math.log(Number(multiplicity(300, 100))), 8);
  });
});

describe('two solids sharing energy @concept:entropy-as-counting', () => {
  it('probabilities sum to 1', () => {
    const d = sharedQuanta(300, 200, 100);
    expect(d.probability.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
  });

  it('the most probable split gives each solid energy in proportion to its size (equal temperatures)', () => {
    const d = sharedQuanta(3000, 1000, 2000);
    // equal temperature ⇔ equal energy per oscillator for identical oscillators
    expect(Math.abs(d.mostProbable - 1500)).toBeLessThanOrEqual(1);
  });

  it('the distribution sharpens as the system grows (relative width ∝ 1/√N)', () => {
    const width = (scale: number) => {
      const d = sharedQuanta(100 * scale, 100 * scale, 100 * scale);
      const m = d.qA.reduce((s, q, i) => s + q * d.probability[i]!, 0);
      const v = d.qA.reduce((s, q, i) => s + (q - m) ** 2 * d.probability[i]!, 0);
      return Math.sqrt(v) / m;
    };
    expect(width(16) / width(1)).toBeCloseTo(1 / 4, 1);
  });
});

describe('Einstein solid thermodynamics (third law) @concept:third-law', () => {
  it('with no quanta there is exactly one microstate, so S = k_B ln 1 = 0 for any size', () => {
    for (const N of [1, 10, 1000, 1e6]) {
      expect(multiplicity(Math.min(N, 1000), 0)).toBe(1n);
      expect(lnMultiplicity(N, 0)).toBe(0);
    }
    // One quantum already gives N microstates: S jumps to k_B ln N, the smallest step up.
    expect(multiplicity(50, 1)).toBe(50n);
  });

  it('heat capacity and entropy vanish as T → 0', () => {
    const cold = einsteinProperties(0.02);
    expect(cold.heatCapacity).toBeLessThan(1e-15);
    expect(cold.entropy).toBeLessThan(1e-15);
  });

  it('heat capacity approaches k_B per oscillator at high T (Dulong–Petit)', () => {
    expect(einsteinProperties(100).heatCapacity).toBeCloseTo(1, 4);
  });

  it('C = dU/dT', () => {
    for (const t of [0.2, 0.5, 1, 3]) {
      const h = 1e-5;
      const dUdT = (einsteinProperties(t + h).energy - einsteinProperties(t - h).energy) / (2 * h);
      expect(einsteinProperties(t).heatCapacity).toBeCloseTo(dUdT, 7);
    }
  });

  it('matches the microcanonical entropy ln Ω / N for large N', () => {
    // At energy U/Nε = u the canonical entropy should equal ln Ω(N, uN)/N as N → ∞.
    const t = 1.3;
    const { energy: u, entropy } = einsteinProperties(t);
    const N = 200_000;
    expect(lnMultiplicity(N, Math.round(u * N)) / N).toBeCloseTo(entropy, 3);
  });
});
