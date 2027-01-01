# @simengr/runtime

## 0.2.1

### Patch Changes

- No change to the code or to any number. This version is published through npm trusted publishing,
  with no npm token, which npm needs to see once for each package before it will keep the setting.

## 0.2.0

### Minor Changes

- Run records, saved runs, batch sweeps and structured models (phases 4 and 5).

  - **Breaking for code that switches over every worker message.** The exported types `ToWorker`
    and `FromWorker` gain members (`FromWorker`: `record`, `saved`, `results` and `replayed`), and
    an `error` message may carry the `id` of the request that failed. An exhaustive `switch` needs
    the new cases. Code that uses `SimHost` and `serveEngines` needs no change.
  - **Run records**, `"format": "simengr-run/1"`: a run as plain JSON that replays bit for bit.
    `startRecording`, `record` and `stopRecording` on the driver and on `SimHost`; `replay`,
    `replayRun` and `SimHost.replay`; `parseRunRecord` and `checkRunRecord`. The JSON Schema ships
    as `schema/run-record.schema.json`.
  - **Save and restore**: `save()` returns the run as plain data and `restore()` carries on from it,
    for engines with `save` and `restore`.
  - **Batch sweeps**: `sweep` runs an engine over a grid of params and seeds and returns averages
    with standard errors; `sweepToJSON` and `sweepToCSV` export the table.
  - **Models and results** (ADR 0027): `createDriver`, `EngineDriver`, `SimHost`, saved runs, run
    records and sweeps take a structured model, and `results()` gives per-element results from the
    driver or, as a promise, from `SimHost`.

  Needs kernel 0.4.0: with an older one a restored run that draws normal deviates could differ.

## 0.1.0

First release. The code moved here from
[thermo-explore](https://github.com/jarojune/thermo-explore)'s `@thermo/runtime` (at `4dedd6c`) with
its git history and the tests that cover it.

- `createDriver` and `EngineDriver`: a deterministic driver for any contract engine, with live
  inputs, actions, `advance(time)` and `runUntil(predicate)`. Every frame carries the
  observables, the inputs and the engine's diagnostics.
- `SimHost`: runs an engine in a Web Worker, or on the main thread with the same frames, one
  tick per animation frame. `serveEngines` answers it inside the worker, serving only the
  engines the host's worker module imports.
- `Estimator` and `Averages`: running means with block-averaged standard errors in bounded
  memory, reported as `<key>.se` for the observables an engine declares `se: true`.

Headless and dependency-free: it runs unchanged in a browser, a Web Worker or Node.
