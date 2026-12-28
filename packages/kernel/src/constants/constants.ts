/**
 * Physical constants.
 *
 * The seven SI defining constants are exact by definition (SI Brochure, 9th ed., 2019).
 * Constants that follow from them (R, σ, b, ħ …) are *computed*, never typed in, so they
 * stay exactly consistent with the defining values. Measured constants carry their
 * CODATA 2022 recommended value.
 */

import * as exact from '../numerics/exact.js';
import { type Dimension, DIM, dim } from '../units/dimension.js';
import { brent } from '../numerics/roots.js';

export interface Constant {
  readonly id: string;
  /** LaTeX symbol. */
  readonly symbol: string;
  readonly name: string;
  /** Value in SI units. */
  readonly value: number;
  readonly dimension: Dimension;
  readonly siUnit: string;
  /** exact: SI defining constant; derived: computed from exact constants; measured: CODATA. */
  readonly status: 'exact' | 'derived' | 'measured' | 'conventional';
  readonly source: string;
}

function defineConstant(c: Constant): Constant {
  return Object.freeze(c);
}

const SI2019 = 'SI Brochure, 9th edition (2019): defining constant';

export const k_B = defineConstant({
  id: 'k_B',
  symbol: 'k_B',
  name: 'Boltzmann constant',
  value: 1.380_649e-23,
  dimension: DIM.entropy,
  siUnit: 'J/K',
  status: 'exact',
  source: SI2019,
});

export const N_A = defineConstant({
  id: 'N_A',
  symbol: 'N_A',
  name: 'Avogadro constant',
  value: 6.022_140_76e23,
  dimension: dim({ mol: -1 }),
  siUnit: '1/mol',
  status: 'exact',
  source: SI2019,
});

export const h = defineConstant({
  id: 'h',
  symbol: 'h',
  name: 'Planck constant',
  value: 6.626_070_15e-34,
  dimension: dim({ kg: 1, m: 2, s: -1 }),
  siUnit: 'J·s',
  status: 'exact',
  source: SI2019,
});

export const c = defineConstant({
  id: 'c',
  symbol: 'c',
  name: 'Speed of light in vacuum',
  value: 299_792_458,
  dimension: DIM.speed,
  siUnit: 'm/s',
  status: 'exact',
  source: SI2019,
});

export const e = defineConstant({
  id: 'e',
  symbol: 'e',
  name: 'Elementary charge',
  value: 1.602_176_634e-19,
  dimension: dim({ A: 1, s: 1 }),
  siUnit: 'C',
  status: 'exact',
  source: SI2019,
});

export const R = defineConstant({
  id: 'R',
  symbol: 'R',
  name: 'Molar gas constant',
  value: k_B.value * N_A.value,
  dimension: DIM.molarHeatCapacity,
  siUnit: 'J/(mol·K)',
  status: 'derived',
  source: 'R = k_B N_A',
});

export const hbar = defineConstant({
  id: 'hbar',
  symbol: '\\hbar',
  name: 'Reduced Planck constant',
  value: h.value / (2 * Math.PI),
  dimension: h.dimension,
  siUnit: 'J·s',
  status: 'derived',
  source: 'ħ = h / 2π',
});

export const sigma_SB = defineConstant({
  id: 'sigma_SB',
  symbol: '\\sigma',
  name: 'Stefan–Boltzmann constant',
  value:
    (2 * exact.pow(Math.PI, 5) * exact.pow(k_B.value, 4)) /
    (15 * exact.pow(h.value, 3) * c.value ** 2),
  dimension: dim({ kg: 1, s: -3, K: -4 }),
  siUnit: 'W/(m²·K⁴)',
  status: 'derived',
  source: 'σ = 2π⁵k_B⁴ / (15h³c²)',
});

/**
 * Wien's displacement constant b = hc / (k_B x), where x solves x = 5(1 − e^{−x}),
 * the condition for the peak of the Planck spectrum in wavelength. Found numerically.
 */
const wienX = brent((x) => 5 * (1 - exact.exp(-x)) - x, 4, 6, { tol: 1e-15 }).root;

export const b_Wien = defineConstant({
  id: 'b_Wien',
  symbol: 'b',
  name: 'Wien wavelength displacement constant',
  value: (h.value * c.value) / (k_B.value * wienX),
  dimension: dim({ m: 1, K: 1 }),
  siUnit: 'm·K',
  status: 'derived',
  source: 'b = hc / (k_B x), x = 5(1 − e^{−x})',
});

export const m_u = defineConstant({
  id: 'm_u',
  symbol: 'm_u',
  name: 'Atomic mass constant',
  value: 1.660_539_068_92e-27,
  dimension: DIM.mass,
  siUnit: 'kg',
  status: 'measured',
  source: 'CODATA 2022',
});

export const mu_B = defineConstant({
  id: 'mu_B',
  symbol: '\\mu_B',
  name: 'Bohr magneton',
  value: 9.274_010_065_7e-24,
  dimension: DIM.magneticMoment,
  siUnit: 'J/T',
  status: 'measured',
  source: 'CODATA 2022',
});

export const g_n = defineConstant({
  id: 'g_n',
  symbol: 'g_n',
  name: 'Standard acceleration of gravity',
  value: 9.806_65,
  dimension: dim({ m: 1, s: -2 }),
  siUnit: 'm/s²',
  status: 'conventional',
  source: 'CGPM 1901 conventional value',
});

export const atm = defineConstant({
  id: 'atm',
  symbol: 'P_\\text{atm}',
  name: 'Standard atmosphere',
  value: 101_325,
  dimension: DIM.pressure,
  siUnit: 'Pa',
  status: 'conventional',
  source: 'CGPM 1954 conventional value',
});

/**
 * The unit coefficient of the Hazen–Williams formula v = k C R^0.63 S^0.54 in SI (phase 5,
 * step 4). C is quoted as a pure number in every unit system, so k carries the units: 1.318
 * ft^0.37/s in US units, 1.318 × 0.3048^0.37 = 0.849 m^0.37/s in SI.
 */
export const k_HW = defineConstant({
  id: 'k_HW',
  symbol: 'k_\\text{HW}',
  name: 'Hazen–Williams unit coefficient',
  value: 0.849,
  dimension: dim({ m: 0.37, s: -1 }),
  siUnit: 'm^0.37/s',
  status: 'conventional',
  source: 'Williams and Hazen, Hydraulic Tables (1905), in SI as usually quoted (0.849)',
});

export const CONSTANTS = {
  k_B,
  N_A,
  h,
  c,
  e,
  R,
  hbar,
  sigma_SB,
  b_Wien,
  m_u,
  mu_B,
  g_n,
  atm,
  k_HW,
} as const;

export type ConstantId = keyof typeof CONSTANTS;

export function getConstant(id: string): Constant | undefined {
  return (CONSTANTS as Record<string, Constant>)[id];
}
