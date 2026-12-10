# Simulation Engine Repository

A collection of physics simulation engines that any program can use, and that each
come with evidence that their results are correct.

Each engine is a small, pure TypeScript package. A learning site, a game, an
engineering tool, a notebook or a batch data job can all run the same engine and get
the same numbers. Each release also publishes the record of checks it passed:
conservation laws, convergence orders, exact solutions, statistical tests and
reference data.

The engines and the methodology come from
[thermo-explore](https://github.com/jarojune/thermo-explore), an interactive
thermodynamics course. Its engines were built to be pure, seeded and tested against
physics rather than against snapshots. This repository takes them out of that site so
other programs can use them too. thermo-explore then becomes the first program that
uses them.

## Status

**Concept and phase 1 planning.** No packages are published yet.

- [Repository concept](<Verified simulation engines — repository concept.md>): goals,
  architecture, the engine contract, verification, and the five-phase migration.
- [Phase 1 plan](docs/phase-1-plan.md): moving the shared foundation out of
  thermo-explore.

Scope: physics simulations first (thermal, mechanical, statistical). The contracts
are kept general enough to add other domains later.

## Planned packages

The npm scope is not chosen yet; `@simeng/*` is a placeholder.

| Package             | Contents                                                                                    | Phase |
| ------------------- | ------------------------------------------------------------------------------------------- | ----- |
| `@simeng/kernel`    | Engine and equation contracts, units and dimensions, quantities, constants, numerics, RNG   | 1     |
| `@simeng/equations` | Equation registry and analytic models (ideal gas, van der Waals, Planck, Einstein solid …)  | 1     |
| `@simeng/verify`    | Contract checks and test helpers every engine and equation must pass (dev dependency)      | 1     |
| One per engine      | `heat-grid`, `thermal-network`, `particle-lab`, `piston-lab`, `quanta-exchange`, `monte-carlo` | 2–3   |
| `@simeng/runtime`   | Drivers: direct, Web Worker, batch sweeps; error-bar estimation; run records                 | 3–4   |
| `@simeng/protocol`  | CLI and a JSON protocol, so other languages can drive an engine                              | 4     |

## Principles

1. **Pure.** Engines have no DOM, no timers, no runtime dependencies and no unseeded
   randomness. They run unchanged in Node, a Web Worker or a browser main thread.
2. **SI at the boundary.** Parameters, timesteps and outputs are SI values tied to a
   registry of physical quantities. Engines may use reduced units internally.
3. **Reproducible.** The same parameters, seed and inputs reproduce a run bit for bit.
4. **Verified by physics.** Every engine states claims (conservation, convergence,
   analytic limits, statistics, reference data) and CI checks each one.
5. **Honest uncertainty.** Measured values come with standard errors. Where two
   independent routes to one quantity exist, both are reported and must agree.
6. **Decisions written down.** Measurements are recorded before choices are made, and
   choices are recorded as ADRs.

## Licence

Same terms as thermo-explore:

- Code: MIT ([`LICENSE`](LICENSE)).
- Written content (documents and model cards): CC BY 4.0
  ([`LICENSE-CONTENT.md`](LICENSE-CONTENT.md)).
