/**
 * The Einstein solid (curriculum 2.6, 2.8, 3.1): N independent quantum oscillators sharing
 * q identical energy quanta ε. The smallest system where entropy can be counted exactly.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { binomialBig, exact, lnBinomial } from '@simengr/kernel';

/** Multiplicity Ω(N, q) = C(q + N − 1, q), exactly. */
export function multiplicity(N: number, q: number): bigint {
  return binomialBig(q + N - 1, q);
}

/** ln Ω(N, q), usable for large N and q. */
export function lnMultiplicity(N: number, q: number): number {
  return lnBinomial(q + N - 1, q);
}

export interface SharedDistribution {
  /** qA = 0 … q */
  readonly qA: number[];
  /** Probability of each qA (all microstates of the combined system equally likely). */
  readonly probability: number[];
  /** ln Ω_A + ln Ω_B for each qA. */
  readonly lnOmegaTotal: number[];
  /** qA with the highest probability. */
  readonly mostProbable: number;
}

/** Two solids A and B in thermal contact sharing q quanta. */
export function sharedQuanta(NA: number, NB: number, q: number): SharedDistribution {
  const qA: number[] = [];
  const lnOmegaTotal: number[] = [];
  for (let k = 0; k <= q; k++) {
    qA.push(k);
    lnOmegaTotal.push(lnMultiplicity(NA, k) + lnMultiplicity(NB, q - k));
  }
  const max = Math.max(...lnOmegaTotal);
  const w = lnOmegaTotal.map((x) => exact.exp(x - max));
  const Z = w.reduce((s, x) => s + x, 0);
  const probability = w.map((x) => x / Z);
  return { qA, probability, lnOmegaTotal, mostProbable: lnOmegaTotal.indexOf(max) };
}

/** Thermodynamic properties per oscillator at temperature T, with t = k_B T / ε. */
export interface EinsteinPerOscillator {
  /** U / (N ε) */
  readonly energy: number;
  /** C / (N k_B) */
  readonly heatCapacity: number;
  /** S / (N k_B) */
  readonly entropy: number;
}

/** Canonical-ensemble results for the Einstein solid at reduced temperature t = k_B T / ε. */
export function einsteinProperties(t: number): EinsteinPerOscillator {
  if (t <= 0) return { energy: 0, heatCapacity: 0, entropy: 0 };
  const x = 1 / t;
  const em1 = exact.expm1(x); // e^x − 1
  const energy = 1 / em1;
  // x² eˣ / (eˣ − 1)², written to avoid overflow for large x
  const heatCapacity = x > 700 ? 0 : (x * x * exact.exp(x)) / (em1 * em1);
  const entropy = x / em1 - exact.log1p(-exact.exp(-x));
  return { energy, heatCapacity, entropy };
}
