# Verified simulation engines — repository concept

Dec 10, 2026 · @James · updated Dec 16, 2026 to match the decisions of phases 2 to 4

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

The engines were built for one consumer, the site, and a few assumptions leak out of that. Each gap below is small in code but decides whether an outside program can use an engine without reading its source. The table describes thermo-explore's engines as they were on Dec 10, 2026. Phases 2 and 3 closed every gap for the six engines: contract v2 manifests ([ADR 0011](adr/0011-engine-contract-v2.md)), declared snapshot layouts ([ADR 0012](adr/0012-snapshot-layouts.md)), claims, `verification.json` and golden traces ([ADR 0017](adr/0017-claims-and-golden-traces.md)), and the `Estimator` and engine driver in `@simengr/runtime` ([ADR 0021](adr/0021-runtime-package.md)). The one part still open is the guarantee across JavaScript engines, which exact maths gives in phase 4 (P4-D1).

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
    protocol["@simengr/protocol<br/><small>CLI, JSON over stdio</small>"]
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

`@simengr/verify` is the one dev-only package: every engine's tests import it, and no runtime code does. Engines may also use `@simengr/equations` as a peer dependency ([ADR 0020](adr/0020-engines-may-use-equations.md)). The gallery builds its controls from manifests itself (`apps/gallery/src/demo/`); a separate controls package is not planned.

```
simulation-engine-repository/
├─ packages/
│  ├─ kernel/        contract v1 and v2, ParamSpec, units, quantities, constants, numerics, RNG, snapshot decoder
│  ├─ equations/     equation registry + analytic models (ideal gas, vdW, Planck, Einstein solid, pipe head loss …)
│  ├─ verify/        contract checks, the conformance suite, claim and seed helpers (Node-only entry points)
│  ├─ runtime/       engine driver, runUntil, Web Worker SimHost, Estimator; batch sweeps (`sweep`) and run records (`record`, `replay`), phase 4
│  └─ protocol/      the simengr CLI (serve, list, replay, sweep) and its JSON protocol, Node only (ADR 0026), phase 4
├─ engines/
│  └─ heat-grid/     src/heat-grid.ts · manifest.ts · contract.test.ts · claims.test.ts · MODEL.md · golden/
├─ apps/gallery/     generated engine pages, with a live demo of each engine in a Web Worker
├─ bibliography/     the shared bibliography that manifests and model cards cite by key
├─ clients/python/   the first outside program: a Python client for the protocol and replay.py, phase 4
├─ tools/            verification records, golden traces, cost, seed sweeps, nightly report, new-engine scaffold
└─ docs/             this concept, phase plans, ADRs, spikes, physics review guides, the engine authoring guide, explorations
```

Presets live in the manifest. A new engine also keeps its golden cases in `src/cases.ts` and the unit of work a step does in `src/cost.ts`, which the build leaves out (P4-D12, [ADR 0017](adr/0017-claims-and-golden-traces.md)). An engine checked against an outside reference keeps the reference's recorded traces in `reference/`, beside the script in `tools/references/` that recorded them (P5-D9; `vibration-lab` is the first). [`engine-authoring.md`](engine-authoring.md) goes through every file, and `pnpm new-engine` scaffolds them.

## Engine contract v2

The v1 interface stays the hot path unchanged; v2 adds declarations around it. An engine is still a plain object with pure functions, so existing engines migrate by adding fields, not by rewriting physics.

```ts
export interface EngineV2<P, I, S, O, M> extends Engine<P, S, O> {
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
    modelInput?: ModelInputSpec; // a structured model's JSON Schema and examples (ADR 0027)
    results?: ResultSpec[]; // per-element float64 arrays (ADR 0027)
  };
  /** As v1, plus a structured model, checked against the schema by the host (ADR 0027). */
  init(params: P, rng: Rng, model?: M): S;
  /** Per-element results, in SI and float64, the same arrays every call (ADR 0027). */
  results?(state: S): Record<string, Float64Array>;
  /** Live inputs, applied before each step. Never forces a re-init. */
  applyInputs?(state: S, inputs: I, params: P): void;
  /** Problems a host should know about: out of envelope, drift past tolerance, heavy subcycling. */
  diagnostics?(state: S, params: P): Diagnostic[];
  /** The state as numbers, in the engine's own layout; the host saves the RNG beside it. */
  save?(state: S, params: P): Float64Array;
  /** A state rebuilt from `save`'s numbers that continues the run bit for bit. */
  restore?(data: Float64Array, params: P, model?: M): S;
}
```

**Observables, declared.** Each `ObservableSpec` gives the key, a quantity id (or a dimension when the quantity is engine-specific, which may name its SI unit, such as J/m), its kind (`instant`, `interval` from `measure`, or `cumulative`), and whether an error estimate is available. Interval measurements can return a value with its standard error, so `P2` comes with `P2.se` and the host never computes error bars on its own.

**Inputs, separate from params.** Params configure a run and may require a fresh `init`. Inputs are numbers a host sets between steps: heater power, ambient temperature, piston force, external field. This is what lets a game or a control loop drive an engine continuously.

**Ledgers.** A `LedgerSpec` names a conserved total and the tallied flows that change it, for example `U_free = U0 + Q_hot + Q_cold + Q_bnd`, with a tolerance class (rounding, integrator order, or, since [ADR 0028](adr/0028-solver-ledger-class.md), an iterative solver's tolerance) and, optionally, a note that qualifies it. The conformance suite checks every declared ledger over random runs inside the envelope.

**Snapshot layout.** Header fields, record types and strides, declared as data. A generic decoder in the kernel replaces hand-written `decodeParticleSnapshot`-style helpers, and a host in another language can read the buffer from the manifest alone.

**Structured models and per-element results ([ADR 0027](adr/0027-model-input-and-results.md)).** An engine whose setup is more than a few numbers, such as a water network, declares `modelInput`: a JSON Schema, in a subset the kernel checks, and named example models, the first of which is the default. The host checks a model against the schema, freezes it and passes it to `init`; a model that fails is refused before `init`. The model is fixed for a run, so params, presets, sweeps and inputs are unchanged, and a preset names an example by id. `results(state)` returns float64 arrays keyed by element kind, each declared with its quantity and the model array it follows (`of: '/junctions'`); snapshots stay float32 for drawing. The envelope may give ranges over the model's numbers by JSON pointer. Phase 5, step 2 built these in the kernel and verify, and carries the model through the driver, saved runs, run records (an optional `model` field in `simengr-run/1`), sweeps, the protocol's `open`, `restore` and new `results` operation, and the Python client.

**Envelope and diagnostics.** The envelope is the parameter region where the claims were verified, often narrower than the `ParamSpec` ranges. Running outside it is allowed but flagged, so a host can tell users the result is unverified.

**Run records.** A run is `engine@version + seed + params + a log of params, inputs, actions and resets, each at a step count`. Counting in steps rather than seconds means a replay never depends on how a host split its time into `advance` calls. Checkpoints in the record hold the observables themselves, so a reader can see what differs. Replaying a run record reproduces every observable bit for bit on the same engine version. This generalises the URL state of thermo-explore: a URL is one way to serialise a run record, and the gallery's demo writes its record into its URL (phase 4, step 6). The format, `simengr-run/1`, is decided in the [phase 4 plan](phase-4-plan.md) (P4-D2, accepted 2026-12-17) and was built in its step 3: `@simengr/runtime` records a run in the driver, in a worker or on the main thread alike, replays it and reports the first observable that differs, and ships the format's JSON Schema. A checkpoint at a step holds the observables after every change at that step. JSON lacks −0, NaN and the infinities, so the record writes those as strings. A program outside JavaScript reads it too: the Python client's `replay.py` (phase 4, step 7) replays the gallery's records through `simengr serve`, checkpoint by checkpoint.

**Restorable state.** Each engine writes its own state as a `Float64Array` with `save` and rebuilds it with `restore`, so a host can stop a run and carry on later, and a run record can start from a saved state (P4-D3, accepted 2026-12-17). The engine chooses what is state and what is a cache it can recompute; the kernel's `packState` and `StateReader` do the bookkeeping. The driver's `save()` adds the seed, params, inputs and the generator's state, and its `restore()` refuses a state saved by another engine or version. All six engines have both since phase 4, step 2.

**Versioning.** Any change that alters an observable for a given run record is at least a minor version, and the changelog says which claims were re-verified. Golden traces (hashes of observables after N steps for fixed seeds) make such changes impossible to ship by accident.

## Verification: conformance suite and claims dossier

Every engine faces two layers of tests: a **conformance suite** generated from its manifest, the same for all engines, and a **claims dossier** of physics tests written for that engine. This mirrors thermo-explore's split between generated equation contract tests and hand-written physics tests.

### Conformance suite (generated, every engine)

- **Determinism.** The same run record gives bit-identical observables in Node, in a worker and on the main thread, and after a snapshot/restore, within one JavaScript engine and version; the gallery's browser tests check this for every preset in Chromium's Web Workers and main thread. Across engines (Chromium and Node, say), a run may differ in the last bit today, since `Math.exp`, `Math.log` and the trigonometric functions are implementation-approximated ([phase 3 plan, step 7](phase-3-plan.md#step-7-gallery)). The owner decided on 2026-12-15 that the kernel makes them exact with a port of fdlibm (P4-D1 in the [phase 4 plan](phase-4-plan.md)). It lands after phase 3's gate, and every engine then gets a minor release with new golden traces (P4-D9). From then on the check drops "within one JavaScript engine and version", and the browser test fails on any difference between Chromium and Node (P4-D8).
- **Save and restore.** A run saved at a random step and restored, with its generator, continues bit for bit: the same observables at every later checkpoint and the same snapshot at the end. Saving changes nothing, and the restored state shares no memory with the saved data (P4-D3).
- **No allocation in `step`.** Heap growth over 10,000 steps stays under a small budget; `results`, where an engine has it, is held to the same budget.
- **Models and results** (ADR 0027). Each preset runs at its example model and each other example runs too; random runs draw a model from the examples or from a generator the engine supplies in a dev-only file. Results have the declared keys and lengths, stay the same arrays, change nothing when read, and are compared bit for bit wherever observables are.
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

CI writes `verification.json` per engine version: each claim, its status, measured error against tolerance, seeds, and the commit. It ships inside the npm package, so a host can check at runtime which claims hold for the version it loaded. Every test takes its seed from `testSeed(n)`, so the same tests can run at random seeds. Each statistical claim states how often it may fail by chance, at most 1 run in 1,000 unless it declares its own rate, and a sweep of 200 random seeds checks it ([ADR 0022](adr/0022-random-seeds-and-failure-rates.md)). A nightly workflow runs every engine's tests at random seeds and counts each claim's failures against its designed rate ([ADR 0023](adr/0023-nightly-random-seed-runs.md)). A test tuned to its seed may change only with that evidence and a physics review ([ADR 0024](adr/0024-tolerances-tuned-to-a-seed.md)).

## How host programs consume an engine

A host chooses one of four ways to drive an engine; all four run the same `EngineDriver` loop, so results match across them.

| Mode                    | API                                                                                                                                                       | Typical host                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Direct (synchronous)    | `const d = createDriver(heatGrid, {params, seed}); d.setInputs({...}); d.advance(seconds)`                                                                | A game loop, a Node service, a test                         |
| Worker (browser)        | `SimHost` over `postMessage`, transferable snapshots                                                                                                      | Interactive pages, including the gallery and thermo-explore |
| Batch                   | `sweep(engine, {grid, seeds, until})` returns a table of averages with standard errors, as JSON or CSV                                                    | Design studies, dataset generation, notebooks               |
| Protocol (any language) | `simengr serve` speaks newline-delimited JSON over stdio, with snapshots in base64 ([specification](protocol.md)); WebSocket and binary frames come later | Python, Rust, Unity, a spreadsheet add-in                   |

Three helpers cover most needs beyond stepping:

- **`runUntil(predicate)`** for steady states and events, with a step budget (generalises the `runToSteady` helper in the Heat Grid tests).
- **`Estimator`** for running means with block-averaged standard errors, moved out of the UI recorder.
- **`record()` / `replay()`** for run records (built in phase 4, step 3). Sweeps export JSON and CSV; Parquet waits, since it needs a dependency.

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

1. **Live demo.** The engine in a worker with controls generated from `params` and `inputs`, using the presets the engine ships, each on its example model if the engine takes one, and a picture of any grid or network the snapshot holds. Since phase 4 (step 6), the page's URL holds the demo's run record, compressed, after `#run=`, so a link reproduces the run; a record pasted, opened from a file or linked is replayed in place and checked checkpoint by checkpoint.
2. **Datasheet.** Model summary, model input with its examples, observables with units, inputs, actions, per-element results, snapshot layout, envelope and measured cost, all rendered from the manifest.
3. **Verified.** Every claim with its status, measured error against tolerance, and a link to the test, read from `verification.json` for the version shown.
4. **Use it.** Copy-paste snippets for direct, worker, batch and protocol use, each run by the gallery's tests, plus a downloadable run record of the demo (phase 4, step 6).
5. **Changelog.** Versions, which claims each version re-verified, and golden-trace changes.

The gallery is also the integration test for hosts: if a page cannot be generated from an engine's manifest, the manifest is incomplete.

## Admission criteria: definition of done for an engine

An engine is published only when every box below is ticked. This adapts thermo-explore's definition of done for a concept to an engine with no page around it.

- [ ] **Pure and self-contained.** Implements contract v2; imports only `@simengr/kernel`, `@simengr/equations` (as peer dependencies) and its own models; no DOM, timers or runtime dependencies.
- [ ] **Manifest complete.** Every param, input and observable declared with quantity or dimension; ledgers, snapshot layout, envelope, cost and references filled in.
- [ ] **Conformance suite passes** in Node and in a worker.
- [ ] **Claims dossier.** At least one claim from each class that applies (conservation, convergence, analytic limit, statistical, independent routes, reference data), each with tolerance and seeds. A class that does not apply is named in the model card, with the reason.
- [ ] **Statistical claims** state their failure rate and pass a sweep of 200 random seeds (`pnpm seed-sweep:engine`).
- [ ] **Spike recorded.** Cost per step measured on a stated machine (`pnpm cost:engine` prints the manifest's `cost` block), and the choices it drove written down (as in `docs/spikes`).
- [ ] **Model card.** Equations solved, discretisation, assumptions, units mapping (reduced to SI), known limitations, and at least two references from the shared bibliography. The bibliography lives in `bibliography/references.ts`, in thermo-explore's format, and every article DOI is checked against Crossref with `pnpm check:references`; an entry not yet checked against its source is marked `needsChecking` ([ADR 0018](adr/0018-shared-bibliography.md)).
- [ ] **Golden traces** recorded for each golden case at seeds 1, 2 and 3, with `pnpm golden:record`, once the claims pass and before the physics review.
- [ ] **Gallery page builds** from the manifest, with at least two presets.
- [ ] **Physics review** signed off by someone other than the author, with cited references, and recorded in the model card ([ADR 0019](adr/0019-physics-review.md)). An engine whose physics is outside the owner's field is reviewed by a named outside specialist where one is available, and carries an independent-routes claim against an established reference implementation, checked in CI (P4-D11); for mechanical engines, traces recorded with PyChrono and checked in.

A candidate that cannot meet a box (an engine with no known analytic limit, say) states why in its model card, and the reviewer accepts or rejects the reason.

## Migration plan from thermo-explore

The engines move one group at a time, and thermo-explore stays green after every phase because it becomes the first consumer of the new packages. Each phase closes with a gate.

| Phase                                    | Scope                                                                                                          | Gate                                                              | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 · Extract the foundation               | kernel, equations and verify move out of thermo-explore's core; thermo-explore imports the published packages  | Every thermo-explore test (1316 at the baseline) passes unchanged | **Done** 2026-12-11 ([plan](phase-1-plan.md), [results](spikes/phase1.md), [ADRs](adr/README.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 2 · Deterministic engines on contract v2 | heat-grid and thermal-network: manifests, ledgers, claims, golden traces, first gallery pages                  | Conformance and claims pass; pages build from manifests           | **Done** 2026-12-12 ([plan](phase-2-plan.md), [results](spikes/phase2.md), [ADRs](adr/README.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 3 · Stochastic engines                   | particle-lab, piston-lab, quanta-exchange, monte-carlo; block-averaged error bars move into a headless package | Statistical claims hold in nightly random-seed runs               | Gate under way: waits for 14 nightly runs ([plan](phase-3-plan.md), [write-up](spikes/phase3.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 4 · Hosts beyond the browser             | Batch sweeps, CLI and JSON protocol, run records; a first program outside thermo-explore uses an engine        | An outside program replays a gallery run bit for bit              | Under way ([plan](phase-4-plan.md), accepted 2026-12-17). Steps 0 (exact-maths spike), 2 (save and restore), 3 (run records), 4 (batch sweeps), 5 (the protocol and the `simengr` CLI), 6 (the gallery's run records and snippets), 7 (a Python client whose `replay.py` replays the gallery's records through `simengr serve`) and 7b (tools for new engines) done; the strict Chromium and Node checks of steps 6 and 7 wait for step 1; every decision, P4-D1 to D12, decided                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 5 · New engines                          | Each new engine enters through the admission criteria; engine coupling is designed once two engines need it    | Admission checklist ticked and physics review signed, per engine  | Under way. [Writing an engine](engine-authoring.md) and the step 7b tools are ready; candidates are explored ([EPANET](exploration-epanet.md), [Chrono](exploration-chrono.md), [by use](exploration-utility-candidates.md), [five more](exploration-five-candidates.md), [Driveline roadmap](exploration-driveline-roadmap.md)) and ranked in [one list](exploration-candidate-ranking.md); the owner chose (2026-12-16) to start with `vibration-lab`, with `pipe-network` alongside; the [phase 5 plan](phase-5-plan.md) is accepted (2026-12-17): `vibration-lab`, `pipe-network` stage 1 and `driveline`, coupling decided (E9), and kernel 1.0 waiting for more engines than these three; step 0, the [contract gap register](spikes/phase5-contract-gaps.md), is done and, with the explorations, meets ADR 0015's criterion 5 (owner, 2026-12-17); step 1 is under way: `vibration-lab` is built, private, with its claims, PyChrono reference traces ([build notes](spikes/vibration-lab.md)), a gallery page and a [reviewer's guide](vibration-lab-physics-review.md), and its physics review is approved (owner, 2026-12-18); its release waits for kernel 0.4.0; step 2 (contract additions) is done: structured model input, per-element results and the solver ledger class, in the kernel, verify, the runtime, the protocol and the Python client, with ADRs [0027](adr/0027-model-input-and-results.md) and [0028](adr/0028-solver-ledger-class.md) accepted (owner, 2026-12-18); step 3 (the sparse Cholesky solver in the kernel's numerics, [build notes](spikes/sparse-solver.md)) is done; step 4 is done: the head-loss laws are in `@simengr/equations`, in the registry and as EPANET 2.2's own forms, with ten claims, one of them against the EPANET manual's printed coefficients; step 5 is under way and passed its go/no-go: `pipe-network` is built, private, with nineteen claims, among them heads and flows against OWA-EPANET 2.2 on hand-built and random networks and modified versions of Net1 to Net3 ([build notes](spikes/pipe-network.md)), a gallery page that draws the network, and a [reviewer's guide](pipe-network-physics-review.md); its physics review is approved (owner, 2026-12-19) and its release waits for kernel 0.4.0; step 6 is under way: `driveline` is built, private, with five built-in scenes, ten claims and PyChrono reference traces of Chrono's shaft elements ([build notes](spikes/driveline.md)), a gallery page and a [reviewer's guide](driveline-physics-review.md); its physics review is approved (owner, 2026-12-21), after changes to the clutch, and its release waits for kernel 0.4.0 |

Heat Grid and Thermal Network go first because they are deterministic and conserve energy to rounding error, so their claims are the easiest to state exactly. The stochastic engines follow once the headless error-bar estimator exists, since their claims depend on it.

## Open decisions

Each has a recommended default in the style of thermo-explore's `decisions.md`. The Input column marks the ones the owner has decided. E3 was confirmed on 2026-12-16; E1 was amended the same day by [ADR 0025](adr/0025-scope-beyond-physics.md); E4 is settled by phase 1's `@simengr/equations` package and [ADR 0020](adr/0020-engines-may-use-equations.md); E9 was decided on 2026-12-17 with the phase 5 plan (P5-D12).

| #   | Decision                     | Recommendation                                                                                                                                                                                                                              | Input       |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| E1  | Scope                        | Physics first (thermal, mechanical, statistical); other mechanistic domains one at a time, after the gate in [ADR 0025](adr/0025-scope-beyond-physics.md) (2026-12-16)                                                                      | **decided** |
| E2  | Repository shape             | One pnpm monorepo, one npm package per engine, versioned independently with Changesets                                                                                                                                                      | **decided** |
| E3  | Language                     | TypeScript only; WASM for a hot engine only if a spike shows the need; other languages through the protocol                                                                                                                                 | **decided** |
| E4  | Equations registry           | Its own package (`@simengr/equations`), so the kernel stays small and engines that need no equations skip it                                                                                                                                | **decided** |
| E5  | thermo-explore's role        | Port it: thermo-explore becomes the first consumer, depends on the published packages and keeps only teaching content                                                                                                                       | **decided** |
| E6  | Visibility and licence       | Same as thermo-explore: MIT for code; CC BY 4.0 for documents and model cards                                                                                                                                                               | **decided** |
| E7  | Name                         | simulation-engine-repository; npm scope `@simengr`                                                                                                                                                                                          | **decided** |
| E8  | Error estimates in `measure` | Value plus standard error as paired keys (`P2`, `P2.se`), not objects, to keep the hot path allocation-free                                                                                                                                 | **decided** |
| E9  | Coupling                     | Host-side: a coupler in `@simengr/runtime` passes one engine's observables to another's inputs at a shared timestep, with no contract change; built when two admitted engines need it ([phase 5 plan](phase-5-plan.md), P5-D12, 2026-12-17) | **decided** |
