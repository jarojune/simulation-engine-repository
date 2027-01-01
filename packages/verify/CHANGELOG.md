# @simengr/verify

## 0.4.1

### Patch Changes

- No change to the code or to any number. This version is published through npm trusted publishing,
  with no npm token, which npm needs to see once for each package before it will keep the setting.

## 0.4.0

### Minor Changes

- Conformance checks for the contract's additions, and a steadier allocation check (phases 4 to 6).

  - **Save and restore** (`checkSaveRestore`): a run saved at a random step and restored continues
    bit for bit, at the suite's cases and at 20 random runs inside the envelope.
  - **Models and results** (`checkModels`, `checkResults`): an engine with `modelInput` runs at
    each example model and refuses one that fails its schema; results have the lengths their model
    gives and allocate nothing. Random runs draw a model from the examples, or from a generator
    passed as `conformance(engine, { models })`. Golden traces hash results for engines that have
    them.
  - **Steady engines** (`checkSteady`): repeating a step changes nothing but the time.
  - **Allocation**: a step whose first reading is over the budget passes only after three readings
    in a row within it, and otherwise fails on the median. Late compilation no longer fails a step
    that allocates nothing. The 32-byte budget is unchanged.
  - Random params and the statistics use the kernel's exact maths.

  Needs kernel 0.4.0.

## 0.3.0

### Minor Changes

- Seeds, statistical claims and more conformance checks (phase 3).

  - A new Node-only entry point, `@simengr/verify/seeds`: `testSeed(n)` returns `n`, or with
    `SIMENGR_SEEDS=random` a seed derived from a base, so the same tests can run with random
    seeds; `SIMENGR_SEED_BASE` repeats a run. The global setup `@simengr/verify/seed-setup`
    draws and prints the base once per run.
  - `claim()` takes `statistical: true` (designed to fail by chance in at most 1 in 1,000 runs)
    or `statistical: { failureRate }`. `verification.json` is schema 2: it records each
    statistical claim's rate, the seed mode and the base.
  - The conformance suite checks that observables declared `se: true` come with no `.se` values
    from the engine, that `relevantWhen` observables are present exactly when relevant, that
    re-applying the inputs in effect changes nothing, and that taking a snapshot changes no
    observable. Golden traces compare the observables recorded at the baseline, so an engine may
    add one. Three new options, each entry with its reason: `recounts`, params whose change
    recounts a running total (compared to 1e-12 relative, not bit for bit); `sets`, params whose
    change sets part of the state on purpose (their round trip is not compared); and `resets`,
    observables that every in-place change restarts.

  Needs kernel 0.3.0.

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
