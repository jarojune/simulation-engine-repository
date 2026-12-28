/**
 * Physical dimensions as exponent vectors over the seven SI base dimensions.
 *
 * A dimension is written as a sparse object of base-unit exponents, e.g.
 * pressure = { kg: 1, m: -1, s: -2 }. Internally it is normalised to a fixed-order tuple.
 */

import * as exact from '../numerics/exact.js';

export const BASE_UNITS = ['m', 'kg', 's', 'K', 'mol', 'A', 'cd'] as const;
export type BaseUnit = (typeof BASE_UNITS)[number];

/** Sparse authoring form: only non-zero exponents need to be given. */
export type DimensionSpec = Partial<Record<BaseUnit, number>>;

/** Normalised form: exponents in BASE_UNITS order. */
export type Dimension = readonly [number, number, number, number, number, number, number];

export const DIMENSIONLESS: Dimension = [0, 0, 0, 0, 0, 0, 0];

export function dim(spec: DimensionSpec = {}): Dimension {
  return BASE_UNITS.map((b) => spec[b] ?? 0) as unknown as Dimension;
}

export function dimMul(a: Dimension, b: Dimension): Dimension {
  return a.map((x, i) => x + b[i]!) as unknown as Dimension;
}

export function dimDiv(a: Dimension, b: Dimension): Dimension {
  return a.map((x, i) => x - b[i]!) as unknown as Dimension;
}

export function dimPow(a: Dimension, p: number): Dimension {
  return a.map((x) => x * p) as unknown as Dimension;
}

export function dimEquals(a: Dimension, b: Dimension): boolean {
  return a.every((x, i) => Math.abs(x - b[i]!) < 1e-12);
}

export function isDimensionless(a: Dimension): boolean {
  return dimEquals(a, DIMENSIONLESS);
}

/** Human-readable SI form, e.g. "kg·m⁻¹·s⁻²". */
export function formatDimension(a: Dimension): string {
  const sup: Record<string, string> = {
    '-': '⁻',
    '0': '⁰',
    '1': '¹',
    '2': '²',
    '3': '³',
    '4': '⁴',
    '5': '⁵',
    '6': '⁶',
    '7': '⁷',
    '8': '⁸',
    '9': '⁹',
    '.': '·',
  };
  const parts = BASE_UNITS.flatMap((b, i) => {
    const e = a[i]!;
    if (e === 0) return [];
    if (e === 1) return [b];
    return [
      b +
        String(e)
          .split('')
          .map((c) => sup[c] ?? c)
          .join(''),
    ];
  });
  return parts.length ? parts.join('·') : '1';
}

/**
 * The factor by which a quantity of dimension `a` rescales when each SI base unit is
 * rescaled by `scales[i]`. Used by the dimensional-covariance test (architecture §8.1).
 */
export function dimensionScale(a: Dimension, scales: readonly number[]): number {
  let f = 1;
  for (let i = 0; i < BASE_UNITS.length; i++) {
    const e = a[i]!;
    if (e !== 0) f *= exact.pow(scales[i]!, e);
  }
  return f;
}

/** Commonly used dimensions. */
export const DIM = {
  none: DIMENSIONLESS,
  length: dim({ m: 1 }),
  area: dim({ m: 2 }),
  volume: dim({ m: 3 }),
  mass: dim({ kg: 1 }),
  time: dim({ s: 1 }),
  temperature: dim({ K: 1 }),
  amount: dim({ mol: 1 }),
  speed: dim({ m: 1, s: -1 }),
  force: dim({ kg: 1, m: 1, s: -2 }),
  energy: dim({ kg: 1, m: 2, s: -2 }),
  power: dim({ kg: 1, m: 2, s: -3 }),
  pressure: dim({ kg: 1, m: -1, s: -2 }),
  /** Force per unit length: the "pressure" of a two-dimensional gas. */
  pressure2d: dim({ kg: 1, s: -2 }),
  entropy: dim({ kg: 1, m: 2, s: -2, K: -1 }),
  heatCapacity: dim({ kg: 1, m: 2, s: -2, K: -1 }),
  molarHeatCapacity: dim({ kg: 1, m: 2, s: -2, K: -1, mol: -1 }),
  molarMass: dim({ kg: 1, mol: -1 }),
  irradiance: dim({ kg: 1, s: -3 }),
  thermalConductance: dim({ kg: 1, m: 2, s: -3, K: -1 }),
  acceleration: dim({ m: 1, s: -2 }),
  /** Magnetic flux density B, tesla. */
  magneticField: dim({ kg: 1, s: -2, A: -1 }),
  /** Magnetic moment μ, J/T = A·m². */
  magneticMoment: dim({ m: 2, A: 1 }),
  molarVolume: dim({ m: 3, mol: -1 }),
  molarEnergy: dim({ kg: 1, m: 2, s: -2, mol: -1 }),
  /** van der Waals a: pressure × (molar volume)², Pa·m⁶/mol². */
  vdwA: dim({ kg: 1, m: 5, s: -2, mol: -2 }),
  /** Slope of a coexistence curve, Pa/K. */
  pressurePerTemperature: dim({ kg: 1, m: -1, s: -2, K: -1 }),
  /** W/(m·K). */
  thermalConductivity: dim({ kg: 1, m: 1, s: -3, K: -1 }),
  /** W/(m²·K). */
  heatTransferCoefficient: dim({ kg: 1, s: -3, K: -1 }),
  /** K/W. */
  thermalResistance: dim({ kg: -1, m: -2, s: 3, K: 1 }),
  /** m²/s: thermal diffusivity and the diffusion coefficient. */
  diffusivity: dim({ m: 2, s: -1 }),
  /** Power per unit area per unit wavelength, W/m³. */
  spectralExitance: dim({ kg: 1, m: -1, s: -3 }),
  /** Drag (friction) coefficient, kg/s. */
  dragCoefficient: dim({ kg: 1, s: -1 }),
  /** Dynamic viscosity, Pa·s. */
  viscosity: dim({ kg: 1, m: -1, s: -1 }),
  density: dim({ kg: 1, m: -3 }),
  /** Specific heat capacity, J/(kg·K). */
  specificHeat: dim({ m: 2, s: -2, K: -1 }),
  /** J/kg: specific enthalpy, specific work and heat. */
  specificEnergy: dim({ m: 2, s: -2 }),
  /** W/K: entropy produced or carried per second. */
  entropyRate: dim({ kg: 1, m: 2, s: -3, K: -1 }),
} as const;
