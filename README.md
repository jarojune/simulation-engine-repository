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

**Phase 1 done (2026-12-11); phase 2 has started.** The shared foundation moved out of
thermo-explore with its git history and is published on npm, with provenance, as
`@simengr/kernel`, `@simengr/equations` and `@simengr/verify`. thermo-explore now
installs them from npm, and every one of its 1316 tests passes unchanged.

- [Repository concept](docs/concept.md): goals, architecture, the engine contract,
  verification, and the five-phase migration.
- [Phase 1 plan](docs/phase-1-plan.md) and [results](docs/spikes/phase1.md): what moved, and
  the gate check against thermo-explore's [baseline](docs/spikes/phase1-extract-baseline/README.md).
- [Phase 2 plan](docs/phase-2-plan.md) and its [baseline](docs/spikes/phase2-baseline/README.md):
  contract v2, and moving Heat Grid and Thermal Network into packages of their own.
- [Engine gallery](apps/gallery/README.md): a static site with one page per engine,
  generated from its manifest and verification record. It is deployed to Cloudflare Pages
  from CI ([deploy](docs/deploy.md)).
- [EPANET exploration](docs/exploration-epanet.md): whether and how water distribution
  network engines could follow thermo-explore's, and what they would ask of the contract.
- [Decision records](docs/adr/README.md): the ADRs behind the packages, versioning and
  releases.

## Development

Needs Node 22.23 (`.nvmrc`) and pnpm 10.28 (`corepack enable` picks it up from
`package.json`).

```bash
pnpm install
pnpm verify   # lint, format, typecheck, layering rules, tests, build, pack check
pnpm --filter @simengr/gallery dev   # the gallery, after pnpm test
```

Scope: physics simulations first (thermal, mechanical, statistical). The contracts
are kept general enough to add other domains later.

## Packages

Packages publish under the `@simengr` scope on npm. The foundation and the first two
engines are published; the rest are planned.

```bash
npm install @simengr/kernel @simengr/equations
npm install @simengr/heat-grid @simengr/thermal-network
npm install --save-dev @simengr/verify
```

| Package              | Contents                                                                                                   | Phase |
| -------------------- | ---------------------------------------------------------------------------------------------------------- | ----- |
| `@simengr/kernel`    | Engine and equation contracts, units and dimensions, quantities, constants, numerics, RNG                  | 1     |
| `@simengr/equations` | Equation registry and analytic models (ideal gas, van der Waals, Planck, Einstein solid …)                 | 1     |
| `@simengr/verify`    | Contract checks and test helpers every engine and equation must pass (dev dependency)                      | 1     |
| One per engine       | `heat-grid`, `thermal-network` (published); `particle-lab`, `piston-lab`, `quanta-exchange`, `monte-carlo` | 2–3   |
| `@simengr/runtime`   | Drivers: direct, Web Worker, batch sweeps; error-bar estimation; run records                               | 3–4   |
| `@simengr/protocol`  | CLI and a JSON protocol, so other languages can drive an engine                                            | 4     |

## Principles

1. **Pure.** Engines have no DOM, no timers, no runtime dependencies and no unseeded
   randomness. They run unchanged in Node, a Web Worker or a browser main thread.
2. **SI at the boundary.** Parameters, timesteps and outputs are SI values tied to a
   registry of physical quantities, or pure numbers where a model has no physical scale
   (Monte Carlo). Engines may use reduced units internally.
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
