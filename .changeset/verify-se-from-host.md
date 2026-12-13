---
'@simengr/verify': minor
---

The conformance suite no longer expects `<key>.se` from `observe` or `measure` for an
observable declared `se: true`: the host's estimator reports standard errors (kernel 0.3.0,
ADR 0011). A `.se` key returned by the engine is now reported, with the reason.
