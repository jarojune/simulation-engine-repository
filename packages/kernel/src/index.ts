/**
 * @simengr/kernel: engine and equation contracts, units, quantities, constants and
 * numerics. Pure TypeScript: no DOM, no timers, no unseeded randomness, no runtime
 * dependencies.
 *
 * Exports the same names @thermo/core exported for these modules (thermo-explore 4d11e58),
 * plus engine contract v2 (phase 2).
 */

export * from './units/dimension.js';
export * from './units/units.js';
export * from './units/unit-system.js';
export * from './units/formula.js';

export { type Constant, type ConstantId, CONSTANTS, getConstant } from './constants/constants.js';
/** Individual constants: `constants.k_B`, `constants.R`, … Also `@simengr/kernel/constants`. */
export * as constants from './constants/constants.js';

export {
  type Quantity,
  defineQuantity,
  getQuantity,
  requireQuantity,
  allQuantities,
} from './quantities/quantities.js';
/** Individual quantities: `quantities.T`, `quantities.P`, … */
export * as quantities from './quantities/quantities.js';

export * from './numerics/index.js';

/** The equation format (P1-D2). The equations themselves are in @simengr/equations. */
export * from './equations/define.js';

/** Engine contract v1. */
export * from './engines/engine.js';

/** Engine contract v2: manifests, inputs, ledgers, snapshot layouts, diagnostics (ADR 0011). */
export * from './engines/engine-v2.js';
export * from './engines/snapshot-layout.js';
export { checkManifest } from './engines/check-manifest.js';

/** Structured model input and per-element results (P5-D5, ADR 0027). */
export {
  checkJsonSchema,
  validateJson,
  jsonEquals,
  escapePointer,
  parsePointer,
  resolvePointer,
  type JsonTypeName,
} from './engines/json-schema.js';
export {
  checkModel,
  defaultModel,
  exampleModel,
  prepareModel,
  resultLengths,
} from './engines/model.js';

/** Restorable state (P4-D3): helpers for an engine's `save` and `restore`. */
export { packState, StateReader, expectSize, type StatePart } from './engines/saved-state.js';
