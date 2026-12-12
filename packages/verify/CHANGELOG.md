# @simengr/verify

## 0.2.0

### Minor Changes

- The contract v2 conformance suite, as a second entry point, `@simengr/verify/conformance` (ADR 0013). It runs in Node under Vitest, which is now a peer dependency (`>=5.0.0 <6.0.0`). `conformance(engine, options)` generates tests for the manifest, determinism on one thread and in a `worker_threads` worker, allocation per step, observables, snapshots, params, inputs, ledgers and golden traces. It also provides `claim()` for recording measurements in tests, `writeVerification` for `verification.json`, and `checkModelCard`. The kernel peer range is now `>=0.2.0 <1.0.0`, because the conformance suite needs contract v2. The equation contract checks in `@simengr/verify` are unchanged.

## 0.1.1

### Patch Changes

- 0dd13e1: Accept any 0.x release of `@simengr/kernel` from 0.1.0 (`>=0.1.0 <1.0.0`) as the peer dependency, instead of only 0.1.x. A host can then upgrade the kernel to a new minor version without a second copy being installed.

## 0.1.0

First release. The code moved here from [thermo-explore](https://github.com/jarojune/thermo-explore)
(`packages/core` at `4d11e58`) with its git history and its tests; nothing in it behaves
differently.

- Equation contract checks: `checkExamples`, `checkRoundTrip`, `checkDimensions` and
  `checkEquationContracts`, with `sampleConsistent` and `drawFromRange`.
