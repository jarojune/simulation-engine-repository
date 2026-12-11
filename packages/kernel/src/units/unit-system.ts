/**
 * Systems of units other than SI, such as the reduced (Lennard-Jones) units used inside
 * the Particle Lab (architecture §4.1): lengths in σ, energies in ε, masses in m.
 *
 * A unit system fixes one SI value for each base dimension. Converting any quantity then
 * only needs its dimension, which every quantity and constant carries.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { type Dimension, dimensionScale } from './dimension.js';
import { k_B, m_u } from '../constants/constants.js';

export interface UnitSystem {
  readonly name: string;
  /** SI value of one unit of each base dimension, in BASE_UNITS order (m, kg, s, K, mol, A, cd). */
  readonly base: readonly number[];
  /** Convert a value expressed in this system to SI. */
  toSI(value: number, dim: Dimension): number;
  /** Convert an SI value into this system. */
  fromSI(value: number, dim: Dimension): number;
}

export function createUnitSystem(
  name: string,
  { length = 1, mass = 1, time = 1, temperature = 1, amount = 1, current = 1, luminosity = 1 } = {},
): UnitSystem {
  const base = Object.freeze([length, mass, time, temperature, amount, current, luminosity]);
  return Object.freeze({
    name,
    base,
    toSI: (value: number, dim: Dimension) => value * dimensionScale(dim, base),
    fromSI: (value: number, dim: Dimension) => value / dimensionScale(dim, base),
  });
}

export const SI: UnitSystem = createUnitSystem('SI');

export interface LennardJonesParameters {
  /** Particle diameter σ, m. */
  readonly sigma: number;
  /** Well depth divided by k_B, K. */
  readonly epsilonOverK: number;
  /** Particle mass, kg. */
  readonly mass: number;
}

/**
 * Argon, the classic Lennard-Jones gas: σ = 3.405 Å, ε/k_B = 119.8 K, m = 39.948 u
 * (Rahman, Phys. Rev. 136, A405 (1964)).
 */
export const ARGON: LennardJonesParameters = Object.freeze({
  sigma: 3.405e-10,
  epsilonOverK: 119.8,
  mass: 39.948 * m_u.value,
});

/**
 * Reduced units in which σ = ε = m = k_B = 1. The unit of time is τ = σ√(m/ε) and the unit
 * of temperature is ε/k_B, so that k_B is exactly 1.
 */
export function reducedUnits(p: LennardJonesParameters): UnitSystem {
  const epsilon = p.epsilonOverK * k_B.value;
  return createUnitSystem(`reduced (σ = ${p.sigma} m)`, {
    length: p.sigma,
    mass: p.mass,
    time: p.sigma * Math.sqrt(p.mass / epsilon),
    temperature: p.epsilonOverK,
  });
}
