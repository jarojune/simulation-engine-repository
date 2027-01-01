# @simengr/pipe-network

## 0.1.1

### Patch Changes

- No change to the code or to any number. This version is published through npm trusted publishing,
  with no npm token, which npm needs to see once for each package before it will keep the setting.

## 0.1.0

First release. Steady flows and heads in a network of water pipes, stage 1 of EPANET 2.2's
hydraulics. The physics review of this version is approved (JRJune, 2026-12-19, and 2026-12-21
for the input checker and the restated `convergence` claim).

- Junctions, fixed-head reservoirs and pipes under Hazen–Williams, Darcy–Weisbach or
  Chezy–Manning, solved by the global gradient algorithm on a sparse matrix.
- The network is a structured model (ADR 0027), JSON in SI units checked against a schema.
  `checkNetwork` lists the structural problems it can find before a run. Heads and flows come
  as per-element results.
- Claims against exact solutions, 60-digit solutions and OWA-EPANET 2.2, whose heads and flows it
  matches to within both solvers' last corrections, and 27 golden traces.
- On contract v2, with three presets, two live inputs, `save` and `restore`, and diagnostics for a
  solve that has not converged, a large continuity correction and low service pressure.

It has no tanks, pumps, valves or time patterns. Needs kernel 0.4.0 and equations 0.2.0. Its model
card, `MODEL.md`, ships with it.
