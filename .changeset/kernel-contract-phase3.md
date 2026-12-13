---
'@simengr/kernel': minor
---

Contract v2 for stochastic engines (ADR 0011, amended). `se: true` now means that averages of
the observable carry a block-averaged standard error, `<key>.se`, which the host's estimator
computes from the time series; `observe` and `measure` return values only, and `checkManifest`
rejects `se` on a cumulative observable. New optional fields: `relevantWhen` and
`keyIsQuantity: false` on an observable, and `timeUnit` in the manifest. The documentation now
says that `applyInputs` must be idempotent and that `snapshot` may reset only render buffers.
No published engine declared `se`, so none is affected.
