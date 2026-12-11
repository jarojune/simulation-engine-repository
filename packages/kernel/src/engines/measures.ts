/**
 * What a declared number is a measure of (contract v2, ADR 0011): a quantity id from the
 * registry, which supplies symbol, unit and dimension, or, for an engine-specific number,
 * its dimension. Counts, modes and other pure numbers declare `dimension: {}`.
 */

import type { DimensionSpec } from '../units/dimension.js';

export type Measures =
  | { readonly quantity: string; readonly dimension?: never }
  | { readonly dimension: DimensionSpec; readonly quantity?: never };
