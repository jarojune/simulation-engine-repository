# Simulation Engine Repository

A collection of physics simulation engines that any program can use, and that each
come with evidence that their results are correct.

Each engine is a small, pure TypeScript package. A learning site, a game, an
engineering tool, a notebook or a batch data job can all run the same engine and get
the same numbers. Each release also publishes the record of checks it passed:
conservation laws, convergence orders, exact solutions, statistical tests and
reference data.

The repository is also meant as a verification and trust layer for software that AI
writes. An AI-built program can call an engine whose physics has already been checked,
instead of relying on physics code that nobody has verified.

The engines and the methodology come from
[thermo-explore](https://github.com/jarojune/thermo-explore), an interactive
thermodynamics course. Its engines were built to be pure, seeded and tested against
physics rather than against snapshots. This repository takes them out of that site so
other programs can use them too. thermo-explore then becomes the first program that
uses them.

## Status

**Phases 1 to 3 are done; phase 4 is under way; phase 5 has started.**

- **Phase 1, the foundation (done 2026-12-11).** `@simengr/kernel`, `@simengr/equations` and
  `@simengr/verify` moved out of thermo-explore with their git history.
- **Phase 2, deterministic engines (done 2026-12-12).** Heat Grid and Thermal Network are on
  contract v2, with manifests, ledgers, claims, golden traces and gallery pages.
- **Phase 3, stochastic engines (done 2026-12-28).** Particle Lab, Piston Lab, Quanta Exchange
  and Monte Carlo are published on contract v2, each with a physics review signed off, and
  `@simengr/runtime` holds the engine driver, the Web Worker host and block-averaged error
  bars. thermo-explore installs all of them from npm. The 200-seed sweep passes, and so
  do 14 nightly random-seed runs in a row ([results](docs/spikes/phase3.md)).
- **Phase 4, hosts beyond the browser (under way).** Run records, batch sweeps, a CLI and JSON
  protocol, and a first program outside thermo-explore. Done so far: exact maths (steps 0 and 1):
  the kernel computes `exp`, `log`, `pow`, `sin` and their kin itself, so every engine gives the
  same bits in Chromium and in Node, and the owner confirmed the numbers (2026-12-28); save and
  restore (step 2): every engine writes its state as numbers and restores it, the driver saves the
  generator beside it, and the conformance suite checks that a restored run continues bit for bit;
  run records in `@simengr/runtime` (step 3): a run as JSON that replays bit for bit, recorded the
  same in a worker as on the main thread; batch sweeps in `@simengr/runtime` (step 4);
  `@simengr/protocol` (step 5): the `simengr` CLI, which drives any engine over JSON on stdio
  ([specification](docs/protocol.md)), replays run records and runs sweeps in parallel; the gallery
  (step 6): each demo's link holds its run record, which downloads, and a record pasted, opened or
  linked replays in place, and "Use it" shows batch and protocol snippets; a Python client for the
  protocol (step 7, [`clients/python`](clients/python/README.md)): its `replay.py` replays the
  gallery's run records through `simengr serve`, bit for bit in CI for every engine; and the tools
  for new engines (step 7b): `pnpm new-engine`, `pnpm golden:record`, `pnpm cost:engine` and `pnpm
seed-sweep:engine`. Every decision of the plan is accepted. The release (step 8) is done
  (2027-01-01): kernel 0.4.0 and fourteen other packages, among them `simengr`, phase 5's three
  engines and Beam ([checks](docs/spikes/phase4-release.md)). thermo-explore runs on the new versions
  (step 9). The gate passed on 2027-01-01, with every item met (step 10,
  [results](docs/spikes/phase4.md)).
- **Phase 5, new engines (under way).** The [plan](docs/phase-5-plan.md) is accepted:
  `vibration-lab` as the admission pilot, `pipe-network` (EPANET stage 1) alongside it, then
  `driveline`, with the contract additions they need. Kernel 1.0 waits for more engines (owner,
  2026-12-17). Step 0, the [contract gap register](docs/spikes/phase5-contract-gaps.md), is done.
  Step 1: `vibration-lab` is built, with its claims, golden traces and an independent-routes claim
  against PyChrono traces ([build notes](docs/spikes/vibration-lab.md)), a gallery page, and a
  [reviewer's guide](docs/vibration-lab-physics-review.md); its physics review is approved (owner,
  2026-12-18). Step 2, the contract additions, is done: structured model input, per-element results
  and a ledger class for iterative solvers, in the kernel, verify, the runtime (driver, saved runs,
  run records, sweeps), the protocol and the Python client, with [ADR
  0027](docs/adr/0027-model-input-and-results.md) and [ADR
  0028](docs/adr/0028-solver-ledger-class.md) accepted (2026-12-18). Step 3, the sparse Cholesky
  solver in the kernel's numerics, is done ([build notes](docs/spikes/sparse-solver.md)). Step 4 is
  done: the head-loss laws (Hazen–Williams, Darcy–Weisbach with EPANET's friction factor,
  Chezy–Manning, minor losses) are in `@simengr/equations`, in the registry and as EPANET 2.2's own
  forms, with ten claims, one of them against the EPANET manual's printed coefficients. Step 5
  passed its go/no-go: `pipe-network` is built, with twenty claims, among them heads and flows
  against OWA-EPANET 2.2 compiled at a pinned commit, on hand-built and random networks and modified
  versions of Net1 to Net3 ([build notes](docs/spikes/pipe-network.md)), a gallery page that draws
  the network, and a [reviewer's guide](docs/pipe-network-physics-review.md). Its physics review is
  approved (owner, 2026-12-19). An input checker and a `convergence` claim restated to allow for its
  continuity residual, made since ([notes](docs/spikes/pipe-network-input-checker.md)), were
  approved too (owner, 2026-12-21). Step 6: `driveline` is built, with five built-in scenes
  (torsional rigs, a gear pair, a clutch, an engine line), ten claims, among them the natural
  frequencies, clutch lock-up and slip events, a clutch that never makes negative heat, energy and
  angular momentum ledgers and agreement with PyChrono traces of Chrono's own shaft elements ([build
  notes](docs/spikes/driveline.md)), a gallery page, and a [reviewer's
  guide](docs/driveline-physics-review.md). Its physics review is approved (owner, 2026-12-21),
  after changes to the clutch. All three engines are released at 0.1.0, with kernel 0.4.0. Step 7,
  the designs for steps of varying length and for coupling engines, is done: [ADR
  0029](docs/adr/0029-steps-of-varying-length.md) and [ADR
  0030](docs/adr/0030-coupling-engines-in-the-runtime.md) are accepted (2026-12-22), tried first in
  a [spike](docs/spikes/phase5-step7.md).
- **Phase 6, the contract's open gaps (under way).** The [plan](docs/phase-6-plan.md) is accepted
  (2026-12-22): `beam`, `torsional-modes` and `pipe-network` stage 2, then the owner's decision on
  kernel 1.0. Step 0 is done: the outside software each engine will be compared with is
  [confirmed](docs/spikes/phase6-references.md). Step 2 is done: the kernel's
  numerics have an eigensolver for natural frequencies and mode shapes
  ([build notes](docs/spikes/eigensolver.md)), and an engine can declare that time means nothing to
  it ([ADR 0031](docs/adr/0031-steady-engines.md), accepted). Step 3 is under way: `beam` is built,
  with nineteen claims, among them exact static deflections, natural frequencies and mode
  shapes, and agreement with ROSS and PyChrono ([build notes](docs/spikes/beam.md)). A host reads its
  modes without a special case, which was the step's go/no-go. It has a gallery page, which draws the beam
  and its mode shapes, and a [reviewer's guide](docs/beam-physics-review.md). Its physics
  review is approved with notes, and it is released at 0.1.0, with kernel 0.4.0. Static moments, shears
  and support reactions are built for 0.2.0, with four more claims, and their physics review is
  approved (owner, 2027-01-01). Step 4 is under way: `torsional-modes` is built, private for now, with
  eleven claims, among them closed-form frequencies, Holzer's method and agreement with ROSS and with
  Driveline's motion in time ([build notes](docs/spikes/torsional-modes.md)). It is the first engine
  without time. It has a gallery page, which draws its Campbell diagram, and a
  [reviewer's guide](docs/torsional-modes-physics-review.md). Its physics review is open.

Every package is published on npm with provenance, from CI.

- [Repository concept](docs/concept.md): goals, architecture, the engine contract,
  verification, and the migration by phases.
- Phase plans and results:
  - [phase 1 plan](docs/phase-1-plan.md) and [results](docs/spikes/phase1.md);
  - [phase 2 plan](docs/phase-2-plan.md) and [results](docs/spikes/phase2.md);
  - [phase 3 plan](docs/phase-3-plan.md) and [gate write-up](docs/spikes/phase3.md);
  - [phase 4 plan](docs/phase-4-plan.md), accepted;
  - [phase 5 plan](docs/phase-5-plan.md), accepted: new engines;
  - [phase 6 plan](docs/phase-6-plan.md), accepted: close the contract's open gaps.
- [Engine gallery](apps/gallery/README.md): a static site with one page per engine, generated
  from its manifest and verification record, with a live demo of each engine in a Web Worker.
  It is deployed to Cloudflare Pages from CI ([deploy](docs/deploy.md)).
- Physics review guides for [phase 2](docs/phase2-physics-review.md),
  [phase 3](docs/phase3-physics-review.md),
  [Vibration Lab](docs/vibration-lab-physics-review.md),
  [Pipe Network](docs/pipe-network-physics-review.md),
  [Driveline](docs/driveline-physics-review.md), [Beam](docs/beam-physics-review.md) and
  [Torsional Modes](docs/torsional-modes-physics-review.md);
  each engine's model card records its sign-off.
- Explorations of phase 5 candidates: [EPANET](docs/exploration-epanet.md) (water distribution
  networks, and what they ask of the contract), [Project Chrono](docs/exploration-chrono.md)
  (mechanical engines), [utility candidates](docs/exploration-utility-candidates.md) (engines
  ranked by use), [five more candidates](docs/exploration-five-candidates.md) (controls,
  kinetics, circuits, optics, epidemics),
  [the Driveline roadmap](docs/exploration-driveline-roadmap.md) (vehicle launch, torsional
  modes, e-powertrain), and
  [one ranked list](docs/exploration-candidate-ranking.md) that combines them. A separate
  [exploration of Rattle](docs/exploration-rattle.md) looks at what Anthropic's verified ray
  tracer offers our verification. [Beam after its first release](docs/exploration-beam-roadmap.md)
  puts moments, shears and reactions next; the static ones are built.
- [Decision records](docs/adr/README.md): the ADRs behind the packages, contract, versioning,
  verification and releases.
- [Instructions for agents](AGENTS.md): the house rules for changing code and documents here.
- [Writing an engine](docs/engine-authoring.md): how to build a new engine for the repository,
  from the first check against the contract to the first release (draft).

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

Packages publish under the `@simengr` scope on npm. The foundation, the runtime and six
engines are published; the protocol is built and waits for phase 4's release step.

```bash
npm install @simengr/kernel @simengr/equations @simengr/runtime
npm install @simengr/heat-grid @simengr/thermal-network
npm install @simengr/particle-lab @simengr/piston-lab @simengr/quanta-exchange @simengr/monte-carlo
npm install --save-dev @simengr/verify
```

| Package                    | Contents                                                                                                   | Version | Phase |
| -------------------------- | ---------------------------------------------------------------------------------------------------------- | ------- | ----- |
| `@simengr/kernel`          | Engine and equation contracts, units and dimensions, quantities, constants, numerics, RNG                  | 0.4.1   | 1     |
| `@simengr/equations`       | Equation registry and analytic models (ideal gas, van der Waals, Planck, Einstein solid, pipe head loss …) | 0.2.1   | 1     |
| `@simengr/verify`          | Contract checks, the conformance suite, claim and seed helpers (dev dependency)                            | 0.4.1   | 1     |
| `@simengr/heat-grid`       | 2D finite-volume heat conduction with materials, boundaries and energy ledgers                             | 0.2.1   | 2     |
| `@simengr/thermal-network` | Lumped thermal bodies joined by conductances                                                               | 0.2.1   | 2     |
| `@simengr/particle-lab`    | Molecular dynamics of disks (WCA or Lennard-Jones), walls, gravity, two pressure routes                    | 0.2.1   | 3     |
| `@simengr/piston-lab`      | A gas under a moving piston: work and heat ledgers, a partition, Maxwell's demon                           | 0.2.1   | 3     |
| `@simengr/quanta-exchange` | Einstein solids exchanging quanta, the Ehrenfest urn, a solid against a reservoir                          | 0.2.1   | 3     |
| `@simengr/monte-carlo`     | Metropolis sampling of the 2D Ising model and a paramagnet                                                 | 0.2.1   | 3     |
| `@simengr/runtime`         | Engine driver, Web Worker host, `Estimator` (error bars), batch sweeps, run records                        | 0.2.1   | 3     |
| `@simengr/protocol`        | The `simengr` CLI and a JSON protocol over stdio, so other languages can drive an engine                   | 0.1.1   | 4     |
| `@simengr/vibration-lab`   | A driven mass–spring–damper: free decay, resonance, an energy ledger                                       | 0.1.1   | 5     |
| `@simengr/pipe-network`    | Steady flows and heads in water pipe networks, EPANET stage 1                                              | 0.1.1   | 5     |
| `@simengr/driveline`       | Shafts, torsion springs, gears and a friction clutch: rigs, lock-up, vehicle launch                        | 0.1.1   | 5     |
| `@simengr/beam`            | A beam in bending: motion under live loads, static deflection and forces, natural frequencies, mode shapes | 0.1.1   | 6     |
| `@simengr/torsional-modes` | Shaft lines in twist: natural frequencies, mode shapes, critical speeds, response to orders                | planned | 6     |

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
