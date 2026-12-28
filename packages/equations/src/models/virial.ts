/**
 * Second virial coefficient of the 2D WCA fluid used by the Particle Lab.
 *
 * At low density n = N/A, P A / (N k_B T) ≈ 1 + B₂(T) n, where in two dimensions
 * B₂(T) = −π ∫₀^∞ (e^{−u(r)/k_BT} − 1) r dr. For hard disks of diameter d this is πd²/2; for
 * the soft WCA potential the effective diameter shrinks slowly as T rises. This is the
 * "excluded-area correction" the Particle Lab overlay draws next to the ideal gas law.
 */

import { adaptiveSimpson, exact } from '@simengr/kernel';

export const WCA_CUTOFF = exact.pow(2, 1 / 6);

/** WCA pair potential in reduced units (σ = ε = 1). */
export function wcaPotential(r: number): number {
  if (r >= WCA_CUTOFF) return 0;
  const inv6 = 1 / exact.pow(r, 6);
  return 4 * inv6 * (inv6 - 1) + 1;
}

/** B₂ for the 2D WCA fluid, in units of σ², at reduced temperature T* = k_B T / ε. */
export function wcaSecondVirial2d(Tstar: number): number {
  // Below r ≈ 0.5 the Boltzmann factor is 0 to machine precision at any sensible T*.
  const integrand = (r: number) => (r === 0 ? -0 : (exact.exp(-wcaPotential(r) / Tstar) - 1) * r);
  return -Math.PI * adaptiveSimpson(integrand, 0, WCA_CUTOFF, 1e-12);
}
