/**
 * What a declared number is a measure of (contract v2, ADR 0011): a quantity id from the
 * registry, which supplies symbol, unit and dimension, or, for an engine-specific number,
 * its dimension. Counts, modes and other pure numbers declare `dimension: {}`.
 *
 * A number declared by dimension may also name its SI unit, `unit: 'J'`: the dimension
 * alone cannot, since J/m and N share one. The value stays SI; the unit only names it, so
 * `checkManifest` requires a unit of the declared dimension with no scale factor (J, not kJ).
 */

import type { DimensionSpec } from '../units/dimension.js';

export type Measures =
  | { readonly quantity: string; readonly dimension?: never; readonly unit?: never }
  | {
      readonly dimension: DimensionSpec;
      readonly quantity?: never;
      /** The SI unit's name, e.g. 'J', 'W/m' or 'N·s'. Omitted: the dimension in base units. */
      readonly unit?: string;
    };
