# @simengr/runtime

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
