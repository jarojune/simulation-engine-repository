# ADR 0021: `@simengr/runtime` runs engines by object, with the Estimator for error bars

- **Status:** accepted by the owner on 2026-12-12 (P3-D4, P3-D5, P3-D6). Amended on
  2027-01-01 to record batch sweeps (P4-D6, accepted by the owner on 2026-12-17)
- **Date:** 2026-12-15
- **Implements:** [phase 3 plan](../phase-3-plan.md), steps 3, 7 and 9

## Context

thermo-explore runs engines through `@thermo/runtime`: a driver, `SimHost` with its worker
protocol, and `WeightedSamples`, which gives running means with block-averaged standard
errors. The gallery's live demos need the same, and so will phase 4's batch runs and outside
hosts. thermo-explore's driver looks engines up by id in a table of all of them, so its worker
bundles every engine.

The standard errors cannot come from the engine: `measure` sees one interval, and a single
interval has no standard error. ADR 0011's amendment of 2026-12-13 (P3-D3) moved them to the
host. This ADR says which part of the host provides them.

## Decision

- **A new package, `@simengr/runtime`,** imported from thermo-explore with its history (ADR
  0009). It depends only on the kernel and touches no DOM, so it runs in Node, a worker or a
  browser (P3-D5). It holds:
  - `createDriver(engine, { params, seed })`: deterministic stepping, live inputs applied
    before every step (`applyInputs`), actions, `advance(time)` and per-frame diagnostics;
  - `runUntil(predicate, { maxSteps, every })`;
  - `SimHost`, the same API in a worker or on the main thread, with identical frames;
  - the worker protocol and `serveEngines` for the worker side;
  - `Estimator` and `Averages`.
- **The Estimator is thermo-explore's `WeightedSamples`, its arithmetic unchanged** (P3-D4):
  - time-weighted samples, so a rate such as pressure averages as Σ impulse / Σ time;
  - a fixed number of blocks (10) that lengthen as data accumulates;
  - `estimate()` gives the mean, standard error, sample count, blocks and total weight.

  `Averages` keeps one per observable and reports `<key>.se` for those declared `se: true`.
  The kernel keeps `blockAverage` for batch use in tests.

- **Engines are passed as objects, not ids** (P3-D6). The host writes the worker file,
  `serveEngines({ 'particle-lab': particleLab })`, and passes `SimHost` a `createWorker`. A
  page bundles only the engines it runs, and the package has no worker URL for a bundler to
  resolve. A worker that does not serve the engine reports a fatal error, and `SimHost` falls
  back to the main thread with the same params, inputs and seed.
- **Not yet:** the batch driver, run records and the JSON protocol are phase 4's.

## Consequences

- 23 of thermo-explore's 41 runtime tests moved with the code. The other 18 (`connect`,
  params, URL state, `RingBuffer` and `Recorder`) stay in thermo-explore.
- `@thermo/runtime` re-exports the driver, `SimHost` and the protocol, still takes engine ids,
  and serves its six engines from its own worker entry. `Recorder` keeps its API on top of
  `Estimator` (thermo-explore pull request 3).
- The gallery's demos use the same `SimHost`, with one worker for all six engines.
- Particle Lab's wall-pressure block means are anti-correlated, so their error bars come out
  2–3 times too large. That errs on the safe side; the model card lists it as a known
  limitation.

## Amendment: batch sweeps (2027-01-01)

P4-D6 in the [phase 4 plan](../phase-4-plan.md), accepted by the owner on 2026-12-17 and built in
its step 4. Written down at phase 4's gate.

- **`sweep(engine, spec)` is part of the runtime,** synchronous and pure. The spec holds a grid of
  params, a list of seeds, a stopping rule, a warm-up to discard and the observables to average.
- **Each row depends only on the spec and its point.** `simengr sweep` can therefore split rows
  between `worker_threads`, and the table does not depend on how many ran.
- **Averages come from `Averages`,** so a sweep gives the same numbers and standard errors as a
  driver over the same frames.
- **JSON and CSV export.** Parquet waits, since it needs a dependency.
