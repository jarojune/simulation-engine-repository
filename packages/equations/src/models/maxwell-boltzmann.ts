/**
 * Maxwell–Boltzmann speed distributions (curriculum 1.5) in two and three dimensions.
 * The 2D form is what the 2D Particle Lab's histogram is compared against.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { k_B } from '@simengr/kernel/constants';
import { erf, exact } from '@simengr/kernel';
import type { Rng } from '@simengr/kernel';

export type Dim = 2 | 3;

/** Velocity-component scale a = √(k_B T / m). */
const scale = (T: number, m: number) => Math.sqrt((k_B.value * T) / m);

/** Probability density of speed v. */
export function speedPdf(v: number, T: number, m: number, d: Dim): number {
  if (v < 0) return 0;
  const a = scale(T, m);
  const u = v / a;
  if (d === 2) return (u / a) * exact.exp((-u * u) / 2);
  return Math.sqrt(2 / Math.PI) * ((u * u) / a) * exact.exp((-u * u) / 2);
}

/** Cumulative distribution of speed. */
export function speedCdf(v: number, T: number, m: number, d: Dim): number {
  if (v <= 0) return 0;
  const u = v / scale(T, m);
  if (d === 2) return -exact.expm1((-u * u) / 2);
  return erf(u / Math.SQRT2) - Math.sqrt(2 / Math.PI) * u * exact.exp((-u * u) / 2);
}

/** Most probable, mean and root-mean-square speeds. */
export function characteristicSpeeds(
  T: number,
  m: number,
  d: Dim,
): { mostProbable: number; mean: number; rms: number } {
  const a = scale(T, m);
  if (d === 2) return { mostProbable: a, mean: a * Math.sqrt(Math.PI / 2), rms: a * Math.SQRT2 };
  return { mostProbable: a * Math.SQRT2, mean: a * Math.sqrt(8 / Math.PI), rms: a * Math.sqrt(3) };
}

/** Draw one speed by sampling each velocity component from a Gaussian. */
export function sampleSpeed(rng: Rng, T: number, m: number, d: Dim): number {
  const a = scale(T, m);
  let s = 0;
  for (let i = 0; i < d; i++) {
    const c = a * rng.normal();
    s += c * c;
  }
  return Math.sqrt(s);
}
