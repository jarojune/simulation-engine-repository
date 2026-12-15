# Verified simulation engines — repository concept

Dec 10, 2026 · @James

## Summary

Pull the engines out of thermo-explore into their own repository, where each engine is a standalone package that any program can drive and that carries proof of its own correctness. A learning site, a game, an engineering tool, a notebook or a batch data job should all get the same engine, the same numbers, and the same evidence that the numbers are right.

The thermo-explore engines are already most of the way there: pure TypeScript, seeded, SI at the boundary, and tested against conservation laws, convergence orders, exact solutions and statistics. What is missing is everything a _stranger_ to the site needs: a machine-readable description of each engine, declared observables with uncertainties, a host-agnostic runtime, a uniform conformance suite, and a published verification record per version.

Name: **simulation-engine-repository**. Packages publish under the `@simengr` npm scope.

## The methodology carried over from thermo-explore

Ten practices in thermo-explore make its engines trustworthy. The new repository keeps all ten and makes each one a rule an engine must pass, not a habit.

| #   | Practice                                                                                                                                                                                                                                                                                                              | Where it lives in thermo-explore today                                                                          |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1   | **Purity.** Physics code has no DOM, no timers, no runtime dependencies, so it runs unchanged in Node, a Web Worker or the main thread.                                                                                                                                                                               | `packages/core`, enforced by dependency-cruiser and ESLint purity rules                                         |
| 2   | **One engine contract.** `init` (seeded) · `timestep` · `step` (in place, no allocation) · `observe` · `measure` · `reconfigure` · `actions` · `snapshot`.                                                                                                                                                            | `engines/engine.ts`                                                                                             |
| 3   | **SI at the public face.** Reduced units inside (σ = ε = m = k\_B = 1), SI for params, timestep and observables. A model with no physical scale (Monte Carlo's Ising model) uses pure numbers with dimension `{}` instead.                                                                                            | Decision D8; Particle Lab maps reduced units to argon; Monte Carlo declares `{}` (ADR 0011, phase 3 amendments) |
| 4   | **Quantities, units and constants as registries.** Every parameter and observable names a quantity id with a dimension, or declares a dimension itself; a key that shares an id with a quantity but not its meaning says `keyIsQuantity: false`; derived constants are computed from the exact SI defining constants. | `quantities/`, `units/`, `constants/`                                                                           |
| 5   | **One equation definition, used everywhere.** Solvers, domain, validity, worked examples, `derivedFrom` lineage.                                                                                                                                                                                                      | `equations/registry.ts`                                                                                         |
| 6   | **Ledgers that close.** Heat and work are tallied where they cross a boundary, so ΔU = Q + W can be checked to integrator error, and a `balance` residual is exposed.                                                                                                                                                 | Piston Lab, Heat Grid (`balance` observable)                                                                    |
| 7   | **Verification by physics, not by snapshot.** Measured convergence order, conservation to rounding, maximum principle, exact solutions (Onsager), KS and χ² tests, reference data with citations, laws as property-based tests.                                                                                       | `*.test.ts`, `laws.test.ts`                                                                                     |
| 8   | **Honest uncertainty.** Block-averaged error bars; two independent routes to one quantity that must agree (wall pressure vs virial pressure).                                                                                                                                                                         | `runtime/recorder.ts`, spikes phase 0 and 1                                                                     |
| 9   | **Reproducibility.** Same params + seed reproduce a run exactly; a URL reproduces a setup. Fixed seeds in CI, random seeds nightly.                                                                                                                                                                                   | `EngineDriver`, `url-state.ts`                                                                                  |
| 10  | **Decisions and measurements written down.** Spikes record numbers before choices; ADRs record choices; tests are tagged and surfaced as Verified panels.                                                                                                                                                             | `docs/spikes`, `docs/adr`, `@concept:` tags, `build-test-report.ts`                                             |

## Gaps between site engines and pluggable engines

The engines were built for one consumer, the site, and a few assumptions leak out of that. Each gap below is small in code but decides whether an outside program can use an engine without reading its source.

| Gap                                         | What happens today                                                                                      | What a plug-in engine needs                                                                                                          |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Observables are untyped                     | `Observables = Record<string, number>`; non-quantity keys are "documented by the engine" in comments    | Every observable declared: key, quantity id or dimension, kind (instant, interval, cumulative), whether it carries an error estimate |
| Uncertainty lives in the UI runtime         | Block averaging is in `runtime/recorder.ts`, next to ring buffers for plots                             | Uncertainty estimation in a headless package, so a batch job gets the same error bars as the site                                    |
| Engines are found through a hard-coded map  | `ENGINES` in core; `EngineDriver` looks engines up by id                                                | Hosts receive the engine object; a registry is optional and lives outside the kernel                                                 |
| Snapshot layouts are prose                  | Particle Lab's header and stride are described in `architecture.md` and decoded by hand-written helpers | A declared layout (header fields, stride, record types) so any host can decode it                                                    |
| Parameters mix configuration and live input | Changing a heater temperature goes through `reconfigure`, same as changing the grid size                | Separate _inputs_ a host drives every step (heater power, piston force) from _params_ that configure a run                           |
| No cross-version guarantee                  | A refactor that shifts numerics changes outputs silently, unless a physics test catches it              | Golden traces per seed, and a versioning rule for any change in outputs                                                              |
| Verification is visible only on the site    | Tests are tagged `@concept:<page>`; the report feeds Verified panels                                    | Claims tagged by engine, published as a machine-readable record per release                                                          |
| Validity is stated in docs, not enforced    | Ranges in `ParamSpec`, validity notes in prose                                                          | A declared validity envelope; the engine flags runs outside it, and drift or substep warnings                                        |

## Repository architecture

Four layers, each importing only the layer below, enforced with dependency-cruiser as in thermo-explore. Hosts never reach into engine internals; engines never know which host runs them.

```mermaid
flowchart TB
  subgraph hosts["Hosts: programs that use engines"]
    direction LR
    gallery["Gallery site<br/><small>one page per engine</small>"]
    thermo["thermo-explore<br/><small>teaches with engines</small>"]
    games["Games and tools<br/><small>drive engines directly</small>"]
    langs["Other languages<br/><small>Python, Rust, Unity</small>"]
  end
  subgraph adapters["Adapters: how a host drives an engine"]
    direction LR
    runtime["@simengr/runtime<br/><small>direct, worker, batch drivers</small>"]
    protocol["@simengr/protocol<br/><small>CLI, JSON over stdio or WS</small>"]
    ui["@simengr/ui<br/><small>controls from manifests</small>"]
  end
  subgraph engines["Engines: one package each, with manifest, claims and golden traces"]
    direction LR
    heatgrid["heat-grid<br/><small>2D finite-volume conduction</small>"]
    network["thermal-network<br/><small>lumped bodies, RK4</small>"]
    particle["particle-lab<br/><small>2D molecular dynamics</small>"]
    piston["piston-lab<br/><small>MD under a piston, Q and W</small>"]
    quanta["quanta-exchange<br/><small>Einstein solids, exact counts</small>"]
    mc["monte-carlo<br/><small>Metropolis Ising and spins</small>"]
  end
  subgraph foundation["Foundation: shared by every engine"]
    direction LR
    kernel["@simengr/kernel<br/><small>contract, units, numerics, RNG</small>"]
    equations["@simengr/equations<br/><small>equation registry, models</small>"]
    verify["@simengr/verify<br/><small>checks every engine, dev-only</small>"]
  end
  hosts -- "depends on" --> adapters
  adapters -- "depends on" --> engines
  engines -- "depends on" --> foundation
```

`@simengr/verify` is the one dev-only package: every engine's tests import it, and no runtime code does.

```
simulation-engine-repository/
├─ packages/
│  ├─ kernel/        contract v2, ParamSpec, units, quantities, constants, numerics, snapshot decoder
│  ├─ equations/     equation registry + analytic models (ideal gas, vdW, Planck …)
│  ├─ verify/        conformance suite generator, ledger/convergence/KS/χ² helpers, golden traces
│  ├─ runtime/       EngineDriver, worker SimHost, batch sweeps, Estimator, run records
│  ├─ protocol/      CLI and JSON protocol server
│  └─ ui/            optional React controls generated from manifests
├─ engines/
│  └─ heat-grid/     src/engine.ts · manifest.ts · MODEL.md · presets/ · claims/*.test.ts · golden/
├─ apps/gallery/     generated engine pages
└─ docs/             decisions, ADRs, spikes, authoring guide for new engines
```

## Engine contract v2

The v1 interface stays the hot path unchanged; v2 adds declarations around it. An engine is still a plain object with pure functions, so existing engines migrate by adding fields, not by rewriting physics.

```ts
export interface EngineV2<P, I, S, O> extends Engine<P, S, O> {
  readonly manifest: {
    id: string; // 'heat-grid'
    version: string; // semver, see Versioning
    contract: '2';
    model: string; // one-line physics: '2D finite-volume conduction, explicit, flux form'
    observables: ObservableSpec[];
    inputs?: InputSpec[]; // live signals the host drives each step
    ledgers?: LedgerSpec[]; // conserved totals and the flows that change them
    snapshot?: SnapshotLayout;
    envelope: Envelope; // where the verification claims hold
    cost: CostModel; // measured, e.g. '≈ 0.4 µs per cell per substep'
    references: Citation[]; // keys into a shared bibliography, with chapter or section
    presets?: Preset[]; // named starting points for demos, the gallery and tests
  };
  /** Live inputs, applied before each step. Never forces a re-init. */
  applyInputs?(state: S, inputs: I, params: P): void;
  /** Problems a host should know about: out of envelope, drift past tolerance, heavy subcycling. */
  diagnostics?(state: S, params: P): Diagnostic[];
}
```

**Observables, declared.** Each `ObservableSpec` gives the key, a quantity id (or a dimension when the quantity is engine-specific, which may name its SI unit, such as J/m), its kind (`instant`, `interval` from `measure`, or `cumulative`), and whether an error estimate is available. Interval measurements can return a value with its standard error, so `P2` comes with `P2.se` and the host never computes error bars on its own.

**Inputs, separate from params.** Params configure a run and may require a fresh `init`. Inputs are numbers a host sets between steps: heater power, ambient temperature, piston force, external field. This is what lets a game or a control loop drive an engine continuously.

**Ledgers.** A `LedgerSpec` names a conserved total and the tallied flows that change it, for example `U_free = U0 + Q_hot + Q_cold + Q_bnd`, with a tolerance class (rounding, or integrator order) and, optionally, a note that qualifies it. The conformance suite checks every declared ledger over random runs inside the envelope.

**Snapshot layout.** Header fields, record types and strides, declared as data. A generic decoder in the kernel replaces hand-written `decodeParticleSnapshot`-style helpers, and a host in another language can read the buffer from the manifest alone.

**Envelope and diagnostics.** The envelope is the parameter region where the claims were verified, often narrower than the `ParamSpec` ranges. Running outside it is allowed but flagged, so a host can tell users the result is unverified.

**Run records.** A run is `engine@version + seed + params + a timestamped log of inputs and actions`. Replaying a run record reproduces every observable bit for bit on the same engine version. This generalises the URL state of thermo-explore: a URL is one way to serialise a run record.

**Versioning.** Any change that alters an observable for a given run record is at least a minor version, and the changelog says which claims were re-verified. Golden traces (hashes of observables after N steps for fixed seeds) make such changes impossible to ship by accident.

## Verification: conformance suite and claims dossier

Every engine faces two layers of tests: a **conformance suite** generated from its manifest, the same for all engines, and a **claims dossier** of physics tests written for that engine. This mirrors thermo-explore's split between generated equation contract tests and hand-written physics tests.

### Conformance suite (generated, every engine)

- **Determinism.** The same run record gives bit-identical observables in Node, in a worker and on the main thread, and after a snapshot/restore, within one JavaScript engine and version. Across engines (Chromium and Node, say), a run may differ in the last bit, since `Math.exp`, `Math.log` and the trigonometric functions are implementation-approximated ([phase 3 plan, step 7](phase-3-plan.md#step-7-gallery)); whether the kernel should make them exact is decided at the start of phase 4.
- **No allocation in `step`.** Heap growth over 10,000 steps stays under a small budget.
- **Declarations match behaviour.** Every declared observable appears and is finite; every undeclared key fails; units match declared dimensions; the snapshot decodes against its layout.
- **Params.** Defaults are valid and clamping is idempotent. A param `reconfigure` changes in place, changed and changed back, leaves the run exactly as it was ([ADR 0013](adr/0013-conformance-suite.md)).
- **Inputs.** An input that mirrors a param gives bit-identical results to changing the param in place, and does not change the timestep.
- **Ledgers close** within their tolerance class over random runs inside the envelope, drawn from a seeded generator so a failure names the run to repeat.
- **Dimensional covariance** for analytic models and equations, as in thermo-explore §8.1.
- **Golden traces** match the recorded hashes for the current version.

### Claims dossier (hand-written, per engine)

A claim is a sentence a consumer can rely on, with its method, tolerance and test. Claims are tagged in test names as `@claim:<engine>/<id>`, the way thermo-explore tags `@concept:`.

| Claim class              | Example from the current engines                                               | Required when                            |
| ------------------------ | ------------------------------------------------------------------------------ | ---------------------------------------- |
| Conservation             | Heat Grid conserves energy to 1e-13 on an insulated plate with mixed materials | The engine has a ledger                  |
| Convergence              | Heat Grid error falls at second order (16 → 32 → 64 cells)                     | The engine discretises space or time     |
| Exact or analytic limit  | Monte Carlo magnetisation collapses near Onsager's T\_c ≈ 2.269 J/k            | A known solution exists in some limit    |
| Statistical              | Particle Lab speeds pass a KS test against 2D Maxwell–Boltzmann                | The engine is stochastic or chaotic      |
| Independent routes agree | Wall pressure and virial pressure agree within their error bars                | Two estimators of one quantity exist     |
| Reference data           | Material properties from CRC / Incropera; vdW critical constants               | Real-world inputs or outputs are claimed |

CI writes `verification.json` per engine version: each claim, its status, measured error against tolerance, seeds, and the commit. It ships inside the npm package, so a host can check at runtime which claims hold for the version it loaded. Nightly random-seed runs track each statistical claim's failure rate, as thermo-explore already plans.

## How host programs consume an engine

A host chooses one of four ways to drive an engine; all four run the same `EngineDriver` loop, so results match across them.

| Mode                    | API                                                                                                         | Typical host                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Direct (synchronous)    | `const d = createDriver(heatGrid, {params, seed}); d.setInputs({...}); d.advance(seconds)`                  | A game loop, a Node service, a test                         |
| Worker (browser)        | `SimHost` over `postMessage`, transferable snapshots                                                        | Interactive pages, including the gallery and thermo-explore |
| Batch                   | `sweep(engine, {grid, seeds, until})` returns a table of measurements with standard errors                  | Design studies, dataset generation, notebooks               |
| Protocol (any language) | `simengr serve heat-grid` speaks newline-delimited JSON over stdio or WebSocket; snapshots as binary frames | Python, Rust, Unity, a spreadsheet add-in                   |

Three helpers cover most needs beyond stepping:

- **`runUntil(predicate)`** for steady states and events, with a step budget (generalises the `runToSteady` helper in the Heat Grid tests).
- **`Estimator`** for running means with block-averaged standard errors, moved out of the UI recorder.
- **`record()` / `replay()`** for run records, with CSV, JSON and Parquet export.

Example: a building game drives the Heat Grid from its own clock.

```ts
import { heatGrid } from '@simengr/heat-grid';
import { createDriver } from '@simengr/runtime';

const sim = createDriver(heatGrid, { params: { scene: 5, nx: 64, boundary: 2 }, seed: 1 });
sim.action('paint', [20, 10, 3, PAINT.material, MAT.brick]);

function onGameTick(dtSeconds: number) {
  sim.setInputs({ T0: weather.outdoorKelvin });
  const frame = sim.advance(dtSeconds); // substeps as stability needs
  ui.showIndoorTemp(frame.obs.Tmean);
  if (frame.diagnostics.length) log(frame.diagnostics);
}
```

Coupling engines to each other (a Thermal Network body whose temperature is a Heat Grid boundary) comes later, through inputs and observables. Each engine stays unaware of the other; a small coupler exchanges values at a shared timestep, and its own ledger test checks that nothing is lost at the seam.

## The demonstration gallery

The gallery is a static site with one page per engine, generated mostly from the manifest and the verification record, so a new engine gets a page without page-specific code. It is a showroom and a datasheet, not a course: thermo-explore stays the place that teaches.

Each engine page has five parts:

1. **Live demo.** The engine in a worker with controls generated from `params` and `inputs`, using the presets the engine ships. The URL is a run record.
2. **Datasheet.** Model summary, observables with units, inputs, actions, snapshot layout, envelope and measured cost, all rendered from the manifest.
3. **Verified.** Every claim with its status, measured error against tolerance, and a link to the test, read from `verification.json` for the version shown.
4. **Use it.** Copy-paste snippets for direct, worker, batch and protocol use, plus a downloadable run record of the demo.
5. **Changelog.** Versions, which claims each version re-verified, and golden-trace changes.

The gallery is also the integration test for hosts: if a page cannot be generated from an engine's manifest, the manifest is incomplete.

## Admission criteria: definition of done for an engine

An engine is published only when every box below is ticked. This adapts thermo-explore's definition of done for a concept to an engine with no page around it.

- [ ] **Pure and self-contained.** Implements contract v2; imports only `@simengr/kernel`, `@simengr/equations` (as peer dependencies) and its own models; no DOM, timers or runtime dependencies.
- [ ] **Manifest complete.** Every param, input and observable declared with quantity or dimension; ledgers, snapshot layout, envelope, cost and references filled in.
- [ ] **Conformance suite passes** in Node and in a worker.
- [ ] **Claims dossier.** At least one claim from each class that applies (conservation, convergence, analytic limit, statistical, independent routes, reference data), each with tolerance and seeds.
- [ ] **Spike recorded.** Cost per step measured on a stated machine, and the choices it drove written down (as in `docs/spikes`).
- [ ] **Model card.** Equations solved, discretisation, assumptions, units mapping (reduced to SI), known limitations, and at least two references from the shared bibliography. The bibliography follows thermo-explore's format (`apps/site/src/references.ts`), and every article DOI is checked against Crossref, as its `check:references` tool does.
- [ ] **Golden traces** recorded for at least three seeds.
- [ ] **Gallery page builds** from the manifest, with at least two presets.
- [ ] **Physics review** signed off by someone other than the author, with cited references.

A candidate that cannot meet a box (an engine with no known analytic limit, say) states why in its model card, and the reviewer accepts or rejects the reason.

## Migration plan from thermo-explore

The engines move one group at a time, and thermo-explore stays green after every phase because it becomes the first consumer of the new packages. Each phase closes with a gate.

| Phase                                    | Scope                                                                                                          | Gate                                                              | Status                                                                                            |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1 · Extract the foundation               | kernel, equations and verify move out of thermo-explore's core; thermo-explore imports the published packages  | Every thermo-explore test (1316 at the baseline) passes unchanged | **Done** 2026-12-11 ([plan](phase-1-plan.md), [results](spikes/phase1.md), [ADRs](adr/README.md)) |
| 2 · Deterministic engines on contract v2 | heat-grid and thermal-network: manifests, ledgers, claims, golden traces, first gallery pages                  | Conformance and claims pass; pages build from manifests           | **Done** 2026-12-12 ([plan](phase-2-plan.md), [results](spikes/phase2.md), [ADRs](adr/README.md)) |
| 3 · Stochastic engines                   | particle-lab, piston-lab, quanta-exchange, monte-carlo; block-averaged error bars move into a headless package | Statistical claims hold in nightly random-seed runs               | Gate under way: waits for 14 nightly runs ([plan](phase-3-plan.md), [write-up](spikes/phase3.md)) |
| 4 · Hosts beyond the browser             | Batch sweeps, CLI and JSON protocol, run records; a first program outside thermo-explore uses an engine        | An outside program replays a gallery run bit for bit              | Planning ([plan](phase-4-plan.md), proposed)                                                      |
| 5 · New engines                          | Each new engine enters through the admission criteria; engine coupling is designed once two engines need it    | Admission checklist ticked and physics review signed, per engine  |                                                                                                   |

Heat Grid and Thermal Network go first because they are deterministic and conserve energy to rounding error, so their claims are the easiest to state exactly. The stochastic engines follow once the headless error-bar estimator exists, since their claims depend on it.

## Open decisions

Each has a recommended default in the style of thermo-explore's `decisions.md`. The ones marked **needs input** depend on what you want the repository to be.

| #   | Decision                     | Recommendation                                                                                                         | Input       |
| --- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------- |
| E1  | Scope                        | Physics only at first (thermal, mechanical, statistical); the contract stays general enough to add other domains later | **decided** |
| E2  | Repository shape             | One pnpm monorepo, one npm package per engine, versioned independently with Changesets                                 | **decided** |
| E3  | Language                     | TypeScript only; WASM for a hot engine only if a spike shows the need; other languages through the protocol            |             |
| E4  | Equations registry           | Its own package (`@simengr/equations`), so the kernel stays small and engines that need no equations skip it           |             |
| E5  | thermo-explore's role        | Port it: thermo-explore becomes the first consumer, depends on the published packages and keeps only teaching content  | **decided** |
| E6  | Visibility and licence       | Same as thermo-explore: MIT for code; CC BY 4.0 for documents and model cards                                          | **decided** |
| E7  | Name                         | simulation-engine-repository; npm scope `@simengr`                                                                     | **decided** |
| E8  | Error estimates in `measure` | Value plus standard error as paired keys (`P2`, `P2.se`), not objects, to keep the hot path allocation-free            | **decided** |
| E9  | Coupling                     | Out of scope for v1; designed for through inputs and observables                                                       |             |
