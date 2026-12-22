/**
 * @simengr/verify/conformance: the conformance suite for contract v2 engines, golden traces,
 * claims and verification.json (docs/phase-2-plan.md, step 2). Node only, for use in Vitest.
 */

export { conformance, DEFAULT_CASE, defaultCases, type ConformanceOptions } from './suite.js';
export {
  checkDeterminism,
  checkIdempotentInputs,
  checkInputs,
  checkLedgers,
  checkModels,
  checkObservables,
  checkParams,
  checkResults,
  allowedResidual,
  RECOUNT_TOLERANCE,
  checkSnapshotNeutrality,
  checkSnapshots,
  checkSaveRestore,
  checkSteady,
  type RandomRuns,
  type RoundTripExemptions,
} from './checks.js';
export { checkWorkerDeterminism, traceInWorker, type EngineModule } from './worker-check.js';
export { checkAllocation, bytesPerCall, type AllocationOptions } from './allocation.js';
export {
  checkGolden,
  compareGolden,
  firstDifference,
  hashObservables,
  hashResults,
  hashSnapshot,
  recordGolden,
  traceCase,
  type CaseTrace,
  type Checkpoint,
  type GoldenFile,
} from './golden.js';
export {
  simulate,
  initRun,
  results,
  runModel,
  startInputs,
  type AnyEngine,
  type AnyEngineV2,
  type RunCase,
  type RunEvent,
  type RunInterrupt,
  type RunPoint,
  type Values,
} from './run.js';
export {
  sampleInputs,
  sampleModel,
  sampleParamChange,
  sampleParams,
  type ModelGenerator,
} from './sample.js';
export {
  claim,
  CLAIM_TAG,
  DEFAULT_FAILURE_RATE,
  type ClaimMeasurement,
  type ClaimRecord,
} from './claim.js';
export {
  buildVerification,
  writeVerification,
  type AnyVerification,
  type CheckResult,
  type ClaimResult,
  type Verification,
  type VerificationMeta,
  type VerificationV1,
  type VitestJsonReport,
} from './verification.js';
export { suiteName } from './names.js';
export { checkModelCard, claimIdsIn, MODEL_CARD_SECTIONS } from './model-card.js';
