# Phase 3 plan: stochastic engines and the runtime

**Status: accepted (2026-12-12).** The owner answered yes to all six questions (section 7),
so every decision in section 2 is decided. Steps 0 to 4 are done (2026-12-13), and step 5
(2026-12-14): Monte Carlo and Quanta Exchange, Particle Lab and Piston Lab, and a follow-up with
the owner's decisions on two claims. Step 6, the nightly workflow, is done (2026-12-14). Step 7,
the gallery, is done (2026-12-15): pages, live demos and the browser Web Worker test, with
determinism across JavaScript engines answered (one engine for phase 3; exact maths is decided
in phase 4). Step 8, the release, is done (2026-12-15): kernel and verify 0.3.0, Heat Grid
and Thermal Network 0.1.2, and the runtime and four engines at 0.1.0, all with provenance.
Step 9 is done (2026-12-15): thermo-explore uses the published packages (thermo-explore pull
request 3). Step 10, the gate check, is done (2026-12-28): the 14th nightly run in a row
passed, so every gate item passes ([write-up](spikes/phase3.md)). Phase 3 is done.

**Goal.** Move thermo-explore's four stochastic engines, Particle Lab, Piston Lab, Quanta
Exchange and Monte Carlo, into this repository as engine packages on contract v2, each meeting
the [admission criteria](concept.md#admission-criteria-definition-of-done-for-an-engine). Move
the block-averaged error bars out of thermo-explore's UI recorder into a headless package,
`@simengr/runtime`, together with the engine driver and the Web Worker host that the gallery's
live demo needs (P2-D8). Run every statistical claim with random seeds every night, and switch
thermo-explore to the published packages with no change in behaviour.

**Gate** (from the [roadmap](concept.md#migration-plan-from-thermo-explore)). Statistical
claims hold in nightly random-seed runs. In practice (P3-D9):

- Every statistical claim states how often it may fail by chance. A sweep of 200 random seeds
  shows no claim failing more often than that, and the nightly job has run for 14 nights in a
  row with every failure explained.
- As in phases 1 and 2, thermo-explore must not notice: every golden trace recorded before
  the move is reproduced bit for bit by the published packages, every engine test still
  exists and passes at its fixed seed, and thermo-explore's `pnpm verify`, end-to-end tests
  and Verified panels are unchanged.

**Why these four now.** Their claims are statistical: a Kolmogorov–Smirnov test of particle
speeds, a pressure within its standard error, a magnetisation near Onsager's curve. A claim
like that holds only most of the time, so it needs honest error bars and a record of how
often it fails with seeds nobody chose. Both arrive in this phase.

Baseline: thermo-explore at `4dedd6c` (phase 2 merged), with `@simengr/kernel` 0.2.0,
`@simengr/verify` 0.2.0, `@simengr/equations` 0.1.1, `@simengr/heat-grid` 0.1.1 and
`@simengr/thermal-network` 0.1.1.

---

## 1. What moves where

Engines are under `packages/core/src/engines/` in thermo-explore, and the runtime is
`packages/runtime/src/`.

| Source in thermo-explore                                              | Destination                                             | Notes                                                                                                                                                                                                      |
| --------------------------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `particle-lab.ts`, `particle-lab.test.ts`                             | `engines/particle-lab/` → `@simengr/particle-lab`       | 898 lines, 34 tests (25 s). Disks with a WCA or Lennard-Jones potential, velocity Verlet, cell lists, reflecting, thermal or periodic walls, gravity. Has `measure` (pressure by wall impulse and virial). |
| `piston-lab.ts`, `piston-lab.test.ts`                                 | `engines/piston-lab/` → `@simengr/piston-lab`           | 882 lines, 13 tests (22 s). A gas under a moving piston, with work and heat ledgers, a partition and Maxwell's demon. Has `measure`.                                                                       |
| `quanta-exchange.ts`, `quanta-exchange.test.ts`                       | `engines/quanta-exchange/` → `@simengr/quanta-exchange` | 428 lines, 13 tests (2 s). Einstein solids exchanging quanta, the Ehrenfest urn, a small solid against a reservoir.                                                                                        |
| `monte-carlo.ts`, `monte-carlo.test.ts`                               | `engines/monte-carlo/` → `@simengr/monte-carlo`         | 403 lines, 11 tests (1 s). Metropolis sampling of the 2D Ising model and a paramagnet.                                                                                                                     |
| `runtime/driver.ts`, `sim-host.ts`, `protocol.ts`, `engine-worker.ts` | `packages/runtime/` → `@simengr/runtime`                | 509 lines, plus 233 lines of tests. `EngineDriver`, `SimHost` (worker or main thread), the worker protocol. Takes engine objects instead of ids (P3-D6).                                                   |
| `runtime/recorder.ts`: `WeightedSamples`                              | `@simengr/runtime` as `Estimator`                       | Time-weighted running means with block-averaged standard errors (P3-D4).                                                                                                                                   |
| `runtime/recorder.ts`: `RingBuffer`, `Recorder`, CSV export           | Stays in thermo-explore                                 | Plot buffers are UI. `Recorder` keeps its API and uses `Estimator` for its averages.                                                                                                                       |
| `runtime/stores.ts`, `connect.ts`, `params.ts`, `url-state.ts`        | Stays in thermo-explore                                 | Nanostores channels and URL state belong to the site. `@thermo/runtime` re-exports what moved, so `packages/ui` imports do not change.                                                                     |
| `index.ts`: `ENGINES`, `ENGINE_IDS`                                   | Stays in thermo-explore                                 | `ENGINES` imports all six engines from their packages.                                                                                                                                                     |
| `ui/` views and `exercises/`                                          | Stay in thermo-explore                                  | Canvas views and exercises are teaching content.                                                                                                                                                           |

The test counts and times are from a run at `4dedd6c`: 71 tests, about 50 s of test time, carrying 38
`@concept:` and `@eq:` tags.

New in this repository:

| Where                       | What                                                                                                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@simengr/kernel` (0.3.0)   | `se: true` redefined (P3-D3), and whatever contract v2 additions the four engines need (step 1)                                                                |
| `@simengr/verify` (0.3.0)   | `testSeed()` and the random-seed mode (P3-D7), statistical claim fields in `claim()` and `verification.json` (P3-D9)                                           |
| `@simengr/runtime` (0.1.0)  | `createDriver`, `runUntil`, `Estimator`, `SimHost`, `serveEngines` (P3-D5, P3-D6)                                                                              |
| `engines/<id>/` (×4, 0.1.0) | As in phase 2: `src/` (engine, manifest), `MODEL.md`, presets, claims, golden traces                                                                           |
| `.github/workflows/`        | `nightly.yml`, the random-seed runs (P3-D8)                                                                                                                    |
| `apps/gallery/`             | Pages for the four engines, and a live demo on every engine page (P3-D11)                                                                                      |
| `bibliography/`             | Entries the four model cards cite: Metropolis et al. (1953), Onsager (1944), Yang (1952), Verlet (1967), Weeks–Chandler–Andersen (1971), Schroeder, and others |

### Package dependencies after phase 3

```mermaid
flowchart TB
  subgraph thermo["thermo-explore"]
    site["apps/site, packages/ui"]
    trt["@thermo/runtime<br/><small>stores, URL state, Recorder</small>"]
    core["@thermo/core<br/><small>facade + exercises</small>"]
  end
  subgraph repo["simulation-engine-repository"]
    gallery["apps/gallery<br/><small>pages + live demos</small>"]
    runtime["@simengr/runtime<br/><small>driver, worker host, Estimator</small>"]
    engines["six engine packages"]
    equations["@simengr/equations"]
    verify["@simengr/verify<br/><small>conformance · dev only</small>"]
    kernel["@simengr/kernel<br/><small>contract v2</small>"]
  end
  site --> trt
  site --> core
  trt --> runtime
  trt --> core
  core --> engines
  core --> equations
  gallery --> runtime
  gallery --> engines
  runtime --> kernel
  engines --> kernel
  engines -- "three of them (P3-D2)" --> equations
  equations --> kernel
  verify --> kernel
  engines -. "dev" .-> verify
```

---

## 2. Decisions to record as ADRs

| #      | Decision                                 | Recommendation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Input       |
| ------ | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| P3-D1  | One package per engine                   | `@simengr/particle-lab`, `@simengr/piston-lab`, `@simengr/quanta-exchange` and `@simengr/monte-carlo`, in `engines/<id>/`, starting at 0.1.0, as ADR 0016 already decides. Piston Lab keeps its own disk dynamics rather than sharing Particle Lab's: the two differ in walls and ledgers, and merging them would change both engines' golden traces.                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | **decided** |
| P3-D2  | Engines may use `@simengr/equations`     | Particle Lab, Piston Lab and Quanta Exchange call equations models in `step` and `init`, not just in tests: the WCA cutoff and second virial coefficient, the Lennard-Jones potential, and Einstein-solid multiplicities. Make `@simengr/equations` a peer dependency of those engines, like the kernel (`>=0.1.1 <1.0.0`, ADR 0010), so a host has one copy. Amend the admission criterion "imports only `@simengr/kernel` and its own models" to allow `@simengr/equations`, which concept E4 already expects. The alternative, copying those functions into each engine, gives two sources for one formula.                                                                                                                                                                                                                      | **decided** |
| P3-D3  | Where standard errors come from          | P2-D4 says an observable declared `se: true` comes with a paired `<key>.se` from the engine. No phase 2 engine used it, and phase 3 shows it cannot work as written: `measure` sees one interval, and a single interval has no standard error. The error bar comes from correlations across many intervals, which only a time series shows. Redefine `se: true` to mean that averages of the observable carry block-averaged standard errors, reported as `<key>.se` (still numbers, not objects, as concept E8 says) by the `Estimator` (P3-D4), in driver averages and, in phase 4, in sweep tables. `observe` and `measure` return values only, and the conformance suite checks that they do. This is kernel 0.3.0: a change in meaning, minor under 0.x, and no published engine declares `se`. ADR 0011 gets an amendment.    | **decided** |
| P3-D4  | The Estimator                            | Move thermo-explore's `WeightedSamples` into `@simengr/runtime` as `Estimator`, unchanged in its arithmetic: time-weighted samples (a rate such as pressure averages as Σ impulse / Σ time), a fixed number of blocks (10) that lengthen as data accumulates, and `estimate()` returning the mean, standard error, sample count, blocks and total weight. Its tests move with it. The kernel keeps `blockAverage` for batch use in tests. Particle Lab's model card keeps thermo-explore's finding as a known limitation: wall-pressure block means are anti-correlated, so their error bars come out 2–3 times too large, which errs on the safe side.                                                                                                                                                                             |             |
| P3-D5  | What `@simengr/runtime` holds in phase 3 | `createDriver(engine, { params, seed })` (thermo-explore's `EngineDriver`, which also calls `applyInputs` on v2 engines), `runUntil(predicate, budget)` from the concept, `Estimator`, `SimHost` with its worker protocol, and `serveEngines` for the worker side. Headless: nothing touches the DOM, and `SimHost` creates a worker only when the host passes one. The batch driver, run records and the JSON protocol wait for phase 4. The driver and host tests move with the code, and the frames stay identical in worker and main-thread modes.                                                                                                                                                                                                                                                                              |             |
| P3-D6  | Engines by object, not by id             | thermo-explore's driver looks engines up in `ENGINES` by id, so its worker bundles every engine. In the package, the driver takes the engine object, and the worker is a file the host writes: `serveEngines({ 'particle-lab': particleLab })`. A page then bundles only the engines it runs, and the package needs no worker URL that bundlers might fail to resolve. thermo-explore's worker serves its six engines, as now.                                                                                                                                                                                                                                                                                                                                                                                                      |             |
| P3-D7  | Seeds in tests                           | Add `testSeed(n)` to `@simengr/verify`. It returns `n` unless `SIMENGR_SEEDS=random`, in which case it returns a seed derived from a base seed, the test's name and `n`, so seeds that differ stay different. The base seed comes from `SIMENGR_SEED_BASE`, or is drawn at random and printed, so any failure reproduces with one variable. Engine tests change from `createRng(5)` to `createRng(testSeed(5))`, a mechanical change that the inventory check allows, as it allowed `(ctx)` in phase 2. fast-check takes its seed from the same base. `verification.json` records the seed mode and base for each run.                                                                                                                                                                                                              |             |
| P3-D8  | The nightly workflow                     | `.github/workflows/nightly.yml`, daily at 03:17 UTC and by hand. It runs every engine's tests (all six) with random seeds, ten base seeds a night in parallel jobs, about 10 minutes in all. It uploads a `nightly.json` artifact listing for each claim the runs, failures and failing base seeds, and `pnpm nightly:report` adds up failure rates over the artifacts kept (90 days). On a failure it opens one issue per claim, or comments on the open one, with the command that reproduces it. That needs `issues: write` on that workflow only.                                                                                                                                                                                                                                                                               | **decided** |
| P3-D9  | How often a statistical claim may fail   | Each statistical claim declares its designed false-failure rate in `claim()`, default 1 in 1,000 runs: a KS or χ² test at α = 0.001, or a tolerance of at least 3.3 standard errors for a normally distributed estimate. The gate sweep runs all engine tests with 200 random base seeds. A claim fails the gate if its failures would be unlikely (p < 0.01) at its designed rate: at 1 in 1,000, that is three or more failures out of 200. Then 14 nights in a row, in which every failure is explained: a bug fixed, a tolerance changed under P3-D10, or chance, when the claim's failures over all runs so far stay within its designed rate. 200 runs cannot prove a rate as low as 1 in 1,000, only catch claims that fail much more often. A tighter bound would take thousands of runs of Particle Lab's 25-second tests. | **decided** |
| P3-D10 | Tolerances set too tight                 | Phase 2 allowed no tolerance change. Here a fixed-seed test may pass only because of its seed. Step 0 finds those by sweeping thermo-explore's own tests with random seeds before anything moves. A tolerance, sample count or run length may then change, but only in this repository, after the move, each with the sweep's evidence in the plan, and each reviewed in the physics review. Every test must still pass at its original fixed seed, so thermo-explore's results do not change.                                                                                                                                                                                                                                                                                                                                      | **decided** |
| P3-D11 | Gallery live demo                        | Every engine page (all six) gets a live demo: the engine in a Web Worker through `SimHost`, controls generated from params and inputs, the presets, live readouts with error bars from the `Estimator`, and a strip chart of the main observables. Snapshot layouts that are a grid (Heat Grid's temperature field, the Ising lattice) also get a simple generic picture, drawn from the layout alone. Nothing else is engine-specific: thermo-explore's canvas views stay there. A Playwright test runs the conformance determinism check in a browser Web Worker against the built gallery, which P2-D11 left for this phase.                                                                                                                                                                                                     | **decided** |
| P3-D12 | Physics review                           | JRJune reviews all four engines, as in phase 2 (ADR 0019): each model card, claim, tolerance and designed failure rate, and any tolerance changed under P3-D10. Monte Carlo and Quanta Exchange go first, since they are small and compare with exact results. Each is reviewed as it lands, with a review guide like [phase 2's](phase2-physics-review.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | **decided** |

---

## 3. Work breakdown

Each step is one pull request unless noted. Steps 0–8 are in this repository; step 9 is in
thermo-explore.

### Step 0: baseline

- Record golden traces from thermo-explore's own four engines at `4dedd6c`, for every
  preset, or every setup its pages use where the engine has no presets yet, and at least
  three seeds. Extend `pnpm golden` to take any engine.
- Record the test inventory and tags of the four engines (71 tests) and of the runtime (41
  tests), with the phase 1 baseline tools.
- **Seed sweep.** Run the 71 tests with 200 random base seeds, with no change to thermo-explore:
  a Vitest setup file wraps `createRng(seed)` so that it mixes in the base seed. List each
  test's failures. Any test that fails more than P3-D9 allows is a candidate for P3-D10.
- Measure cost per step, as in phase 2, and record thermo-explore's page and worker bundle
  sizes.
- Write it up in `docs/spikes/phase3-baseline/`.

**Done (2026-12-13).** [`docs/spikes/phase3-baseline/`](spikes/phase3-baseline/README.md) has
129 golden traces (43 cases × 3 seeds), checked in CI against an installed checkout of
`4dedd6c`, and recorded by `pnpm golden:phase3` rather than a changed `pnpm golden`, so the
phase 2 check stays as it was. It also has the 71 engine tests and 41 runtime tests with their
tags, the page and chunk sizes, and the cost: about 80–90 ns per particle per step for both
gases, 40–55 ns per hop attempt for Quanta Exchange and 40–60 ns per spin per sweep for Monte
Carlo. **The seed sweep found more than expected:** 22 of the 71 tests fail at some of the 200
base seeds, and 19 of them fail more often than P3-D9 allows (three or more times), up to 113
times for the reservoir χ² test. Monte Carlo's tests never failed. Most failures land just
past a tolerance set at one seed, and the one diagnosed so far, the reservoir test, samples too
densely for χ², which assumes independent samples. None points at the physics so far. Step 5
fixes each under P3-D10, with the sweep as evidence, and a second sweep checks the fixes.

### Step 1: contract v2 for stochastic engines (kernel 0.3.0)

- Redefine `se: true` (P3-D3) and update ADR 0011.
- Check every contract v2 type against the four engines before release, the review the
  phase 2 risks table promised: Particle Lab's snapshot (particles plus a variable number of
  recent wall hits, counted in the header), Piston Lab's ledgers (ΔE = Q + W, and the demon's
  entropy), and which params become inputs under P2-D3's rule. Add what is missing, as
  additions only.

**Done (2026-12-13).** The [review](spikes/phase3-contract-review.md) went through every part
of the contract, engine by engine. Kernel 0.3.0 redefines `se: true` (P3-D3) and adds, all
optional:

- `relevantWhen` on an observable: Particle Lab's wall pressure exists only with walls;
- `keyIsQuantity: false` on an observable: Monte Carlo's `m` is magnetisation per spin, not
  the registry's particle mass, and its `t`, like Quanta Exchange's, is not in seconds;
- `timeUnit` in the manifest: a sweep, or a hop attempt;
- `applyInputs` must be idempotent: re-applying Monte Carlo's conditions changed its energy's
  last bits in 15 of 15 runs;
- `snapshot` may reset render-only buffers: both gases consume their wall hits.

Every snapshot fits ADR 0012's layouts as they are. Quanta Exchange's is two consecutive
arrays, the second empty in urn mode. The inputs are Piston Lab's H, u and Td, Quanta
Exchange's contact and eps, and Monte Carlo's kT and h. Particle Lab has none, since its
timestep depends on every param it applies in place. ADR 0011 has an amendment, and the owner
accepted the five additions on 2026-12-13 (answer 7). The conformance suite's `.se` check moved here from step 2,
so the kernel and the suite agree.

### Step 2: verify 0.3.0

- `testSeed()` and the random-seed mode (P3-D7).
- `claim()` takes a statistical claim's designed failure rate (P3-D9), and `verification.json`
  records it with the seed mode and base. If the schema changes, it becomes schema 2, and
  the gallery reads both.
- From the step 1 [review](spikes/phase3-contract-review.md): golden traces compare the
  observables recorded at the baseline, so a moved engine may add one (Particle Lab's ledger
  residual); `measure` is not called across a param change; `relevantWhen` observables are
  present exactly when relevant; re-applying the inputs in effect changes nothing; and taking
  a snapshot changes no observable.

**Done (2026-12-13).** `testSeed` is in a new Node-only entry point, `@simengr/verify/seeds`,
since it reads the running test's name from Vitest and the main entry point stays pure (ADR
0013, amended). It derives seeds as the step 0 sweep did, so the sweep's failures reproduce.
A Vitest global setup, `@simengr/verify/seed-setup`, draws and prints the base once per run,
so every test file uses the same one; Heat Grid's and Thermal Network's configs list it.
`testSeed(n)` also seeds fast-check. `claim()` takes `statistical: true` (1 in 1,000 runs) or
`statistical: { failureRate }`, and records the rate and the run's base seed.
`verification.json` is schema 2, with the seed mode, and the gallery reads schema 1 and 2 and
shows both on the page. All five follow-ups are in: two of them are new tests in the generated
suite, which Heat Grid and Thermal Network pass. Heat Grid's tests pass in the random mode,
and its `verification.json` then records the base.

### Step 3: `@simengr/runtime` 0.1.0

- Import `driver.ts`, `sim-host.ts`, `protocol.ts` and `WeightedSamples` from thermo-explore
  with their history and tests, as phase 2 imported the engines.
- Change the driver to take engine objects and add `serveEngines` (P3-D6), `runUntil` and
  `Estimator` (P3-D4, P3-D5). Determinism tests in Node's main thread and `worker_threads`.

**Done (2026-12-13).** `packages/runtime` came in by `git filter-repo` with the 3
thermo-explore commits that touched its files (ADR 0009), identical to 4dedd6c in the import
merge. Then:

- The driver takes engine objects, and `createDriver(engine, { params, seed })` makes one.
  thermo-explore's driver never called `applyInputs`; this one holds live inputs
  (`setInputs`), applies them before every step once any is set, and lets a mirrored input
  follow its param. Frames carry the inputs and the engine's diagnostics. `action`,
  `advance(time)`, which carries the part of a step left over, and `runUntil(predicate,
{ maxSteps, every })` are new.
- `serveEngines(registry, scope)` replaces the bundled worker entry (P3-D6). SimHost takes the
  engine object and creates a worker only through the host's `createWorker`. A worker that
  does not serve the engine reports a fatal error, and SimHost falls back to the main thread
  with the same params, inputs and seed. Nothing in the package needs DOM or Node types.
- `WeightedSamples` is `Estimator`, its arithmetic unchanged. `Averages` keeps one per
  observable over a run's frames, restarting as thermo-explore's Recorder does, and reports
  `<key>.se` for `se: true` observables (P3-D3).
- Tests: 23 of the 41 runtime tests moved: the driver's 8, SimHost's 11 and the 4
  `WeightedSamples` tests, under the name `Estimator`. The other 18 (connect, params, URL
  state, `RingBuffer` and `Recorder`) stay in thermo-explore. The driver and SimHost tests ran
  on Particle Lab, which arrives in step 4, so they run on a small stochastic fixture engine
  with the same kinds of members; the Heat Grid paint test is unchanged. 25 new tests cover
  inputs, `advance`, `runUntil`, diagnostics, `Averages`, `serveEngines` and the fall-back,
  and one runs SimHost against a real `worker_threads` worker through a script of params,
  inputs, actions, a re-initialisation and a reset, matching the main thread frame for frame.
- The package is `private` at 0.1.0 until step 8, so nothing releases it early. Layering:
  the runtime depends only on the kernel; its tests may use verify and engines, and engine
  tests may use the runtime.

### Step 4: import the engines with their history

- Bring in the four engines and their tests, unchanged, with their git history. Every golden
  trace from step 0 reproduces, and all 71 tests pass, before any change.

**Done (2026-12-13).** The eight files came in with the 15 thermo-explore commits that touched
them, each with an `Imported-From` trailer, rewritten on a throwaway full clone at `4dedd6c`
and merged with `--allow-unrelated-histories` (ADR 0009). No file was ever renamed.
`engines/particle-lab/`, `piston-lab/`, `quanta-exchange/` and `monte-carlo/` are workspace
packages at 0.1.0, private until step 8.

- Four lines changed: each test's `./<id>` import gained `.js`. The engine sources are
  byte-identical to thermo-explore.
- The 71 tests pass, with names and results identical to the step 0 inventory.
- All 129 golden traces are reproduced bit for bit, each package checking its own copy of
  the step 0 recording. Shifting one of Quanta Exchange's draws fails the check at step 10 000.
- Engines may now import `@simengr/equations` (P3-D2); each of the four takes it and the kernel
  as peer dependencies.
- Three checks learned that an engine can be imported but not yet on contract v2, and let it
  wait only while it is private: `sync-engine-versions` skips private packages, which
  changesets does not version; the bibliography check skips a private engine with no v2
  export; and the gallery requires a page for every engine that is not private.

### Step 5: the four engines on contract v2

Two pull requests: Monte Carlo and Quanta Exchange first, then Particle Lab and Piston Lab.

- Manifests with observables (`se: true` where averages need error bars), inputs, ledgers,
  snapshot layouts, envelopes, cost and references; presets, at least two per engine.
- Claims tagged `@claim:<engine>/<id>`, keeping the `@concept:` and `@eq:` tags. Every claim
  class that applies has a claim: statistical (speeds against Maxwell–Boltzmann, the q_A
  histogram against exact counting), independent routes (wall and virial pressure), exact
  limits (Onsager, Yang, the Ehrenfest urn), conservation (Piston Lab's ΔE = Q + W).
- `testSeed()` in every test. Fixes for the 22 tests the step 0 sweep found failing at some
  seeds (longer runs, more or thinner samples, tolerances from standard errors), each listed
  in this plan with its evidence (P3-D10), then a second 200-seed sweep.
- Model cards, the golden traces checked in CI, and bibliography entries.

**First pull request done (2026-12-13): Monte Carlo and Quanta Exchange.** Both are on
contract v2, with manifests, inputs (`kT` and `h`; `contact` and `eps`), snapshot layouts,
envelopes, cost, references, four and five presets, model cards, and claims tagged
`@claim:monte-carlo/<id>` (8) and `@claim:quanta-exchange/<id>` (10; its `verification.json`
lists 11, since `reservoir-boltzmann` is one test for each of $N_A$ = 1 and 3). Each passes the
conformance suite, golden traces included: the step 0 recordings are reproduced bit for bit,
and the conformance suite's own golden cases replace the step 4 golden tests. Every test seeds
through `testSeed()`. The [physics review guide](phase3-physics-review.md) is ready for
P3-D12. Both engines stay private until step 8.

- **One P3-D10 change: Quanta Exchange's `reservoir-boltzmann`,** two of the 22 tests step 0
  found failing (one per $N_A$). Its χ² test took one sample of $q_A$ per $M = N_A + N_B$ hop
  attempts, 20 000 of them, as if independent. Measured on the engine, the autocorrelation of $q_A$ is 0.80 at lag $M$, 0.18 at $10M$, 0.044 at $20M$
  and 0.010 at $30M$; the integrated autocorrelation time is about $5.7M$. The test now takes
  one sample per $30M$, 2000 of them, after a burn-in of $20M$. Over seeds 1–200 (the engine
  seeded directly):

  | Sampling                             | p < 0.001, $N_A$ = 1 and 3 | KS of the p-values against uniform |
  | ------------------------------------ | -------------------------- | ---------------------------------- |
  | One per $M$, 20 000 samples (before) | 116 and 92 of 200          | p = 3.5e-115 and 1.6e-90           |
  | One per $30M$, 2000 samples (after)  | 0 and 1 of 200             | p = 0.75 and 0.46                  |

  Its sensitivity check (called its power check until the physics review), that a reservoir
  10 % colder is rejected, used a random histogram at p < 1e-10; with independent samples that
  p had median 1e-8 and worst 0.033 over the 200 seeds. It now uses the expected histogram at p < 1e-6 (1.6e-7 and 9e-24). The test still
  passes at its seed, 11. Its claim states a failure rate of 1 in 500 (two tests at α = 0.001).

- **No other test changed.** The other 20 tests step 0 found failing are in Particle Lab and
  Piston Lab, which the second pull request takes.
- **Second sweep, for these two engines:** all 24 tests, with `SIMENGR_SEEDS=random` at base
  seeds 1–200, as in step 0. **No test failed at any base.** The closest any statistical claim
  came to its tolerance was 0.87 of it (Monte Carlo's `critical-temperature`, whose value
  moves in steps of the scan's grid). `reservoir-boltzmann`'s smaller p-value of its two tests
  fell below 0.05 in 23 of its 400 runs, below 0.01 in 2 and below 0.001 in none, as a
  calibrated pair of tests should. The physics review guide lists each claim's worst case.
- **`@simengr/kernel`: `next()` written out.** The conformance suite's allocation check
  found a Monte Carlo sweep allocating about 15 bytes per attempted flip: V8 did not inline
  `next()` into the sweep, so each double came back boxed. `next()` now does its two 32-bit
  steps over local variables, with the same arithmetic. A test checks it against two calls of
  `nextUint32()` over 10 000 draws at five seeds; mixed sequences of every draw over 200 seeds
  end in the same state. A sweep now allocates nothing and runs about a fifth faster. It goes
  into kernel 0.3.0's changeset at step 8.
- **`@simengr/verify`: `recounts`.** Monte Carlo recounts its energy from the spins when `h`
  or `J` changes, while the running total it replaces carries rounding, so a param changed
  and back moves the last bits of $E$. Making the running total exact would change the golden
  traces. The conformance option `recounts` lets an engine name such params, each with a
  reason; their round trips are checked to 1e-12 relative instead of bit for bit. Monte Carlo
  no longer recounts on a change of $k_BT$ alone, which made re-applying inputs bit-identical
  (ADR 0011 and 0013, amended).
- **Monte Carlo no longer takes `@simengr/equations` as a peer:** its source imports only the
  kernel. The exact results stay a dev dependency of its tests.
- **For step 8:** the engines' manifests use kernel 0.3.0's additions (`se`, `keyIsQuantity`,
  `timeUnit`), so their kernel peer range becomes `>=0.3.0 <1.0.0` when the kernel's version
  is bumped. The workspace kernel is still at 0.2.0, so the range cannot change before then.
- **Bibliography:** eight entries from thermo-explore, copied verbatim, and one new,
  `yang-1952`, marked `needsChecking` until its DOI is checked against Crossref.

**Second pull request done (2026-12-13): Particle Lab and Piston Lab.** Both are on contract
v2, with manifests, snapshot layouts, envelopes, cost, references, model cards, six and seven
presets, and claims tagged `@claim:particle-lab/<id>` (25) and `@claim:piston-lab/<id>` (12).
Piston Lab has the inputs `H`, `u` and `Td`; Particle Lab has none, as step 1 found. Each passes
the conformance suite with its golden traces, 42 and 36 of them, reproduced bit for bit, and
the conformance suite's golden cases replace the step 4 golden tests. Every test seeds through
`testSeed()`, and each engine has a ledger: Particle Lab's energy, $E - E_0 = Q$, and Piston
Lab's first law, $\Delta(E + E_p) = Q + W$. Both engines stay private until step 8.

- **P3-D10 changes: the other 20 tests step 0 found failing,** 14 in Particle Lab and 6 in
  Piston Lab. None points at the physics. Most measured a fluctuating quantity in one run, too
  short for its tolerance; a few compared with a theory that does not quite hold at their
  setup. Each change below comes from a sweep of the original test's measurement over random
  seeds, run outside the test suite on the engines as step 0 recorded them; the "rate" column
  estimates how often the changed test fails by chance, from the sweep's spread or a tail fit
  to it. Every changed test still passes at its original seed, which is the first of its
  replicas where it has several. The physics review looks at each (P3-D12).

  | Engine | Test (claim)            | Failed in 200 | What the sweep found                                                                                                                                                                                                                                                                               | Change                                                                                                                                                                                       | Rate   |
  | ------ | ----------------------- | ------------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
  | PL     | `ideal-gas-pressure`    |            77 | The precision check (standard error under 0.5 %) fails: raw wall impulse scatters by 1.0 % per replica, smoothed impulse by 0.4 %                                                                                                                                                                  | `measurePressure` uses the smoothed impulse                                                                                                                                                  | 2e-4   |
  | PL     | `pressure-temperature`  |             6 | The ratio of two pairs of replicas scatters by 1 % with raw impulse                                                                                                                                                                                                                                | As above: 0.4 %, so 2 % is 4.9 sd                                                                                                                                                            | <1e-5  |
  | PL     | `pressure-area`         |             3 | The same, with a bias of +0.3 % at 50 σ                                                                                                                                                                                                                                                            | As above: 2 % is 4.2 sd                                                                                                                                                                      | 3e-5   |
  | PL     | `pressure-routes`       |            54 | Raw wall over virial pressure scatters by 0.96 % at 40 000 steps, 0.49 % at 80 000, 0.22 % at 160 000                                                                                                                                                                                              | 160 000 steps                                                                                                                                                                                | <1e-5  |
  | PL     | `kinetic-pressure`      |            50 | $Nm\langle v_x^2\rangle/A$ over $Nk_BT/A$ scatters by 0.85 % at 40 000 steps, and only 0.45 % at 160 000 (slow exchange between x and y)                                                                                                                                                           | **Tolerance 1 % → 3 %** at 40 000 steps (3.5 sd)                                                                                                                                             | 4e-4   |
  | PL     | `barometric`            |            69 | The ideal formula is biased: the disks crowd the floor (B₂n ≈ 0.07), so the mean height is 0.352 L, not 0.343 L; 0.0053 L spread at 3200 frames                                                                                                                                                    | Compare with the profile that includes B₂ (ln n + 2B₂n = C − y/H); 6400 frames (spread about 0.004 L); **bottom/top ratio limit 4.5 → 4** (it is 5.33 ± 0.43 at 3200 frames, as B₂ predicts) | 2e-4   |
  | PL     | `thermal-walls`         |            16 | One run's mean T over 200 000 steps spreads by 1.6 % (200 seeds), falling slower than one over the square root of the length                                                                                                                                                                       | Four runs of 200 000 steps (0.8 %, so 4 % is about 5 sd); the block error bar over all four                                                                                                  | 1.5e-4 |
  | PL     | `diffusion`             |            29 | One run's late/early slope ratio is 1.086 ± 0.20 (350 seeds), with a long upper tail; the +8 % is the 2D long-time tail (corrected after the physics review: mostly the centre of mass's drift, below)                                                                                             | Average the displacement over 12 runs (sd 0.056)                                                                                                                                             | 6e-5   |
  | PL     | `boyle-temperature`     |            11 | Near 90 K the pressure wanders slowly as loose clusters form and break: its error is 0.76 ± 0.51 % at 40 000 steps, with a fat tail                                                                                                                                                                | 160 000 steps: worst of the two temperatures 0.67 % median, 1.34 % at most in 200 seeds                                                                                                      | 4e-5   |
  | PL     | `condensation`          |             4 | One snapshot's neighbour ratio is 3.85 ± 0.52; 11 of 400 seeds at or below 3                                                                                                                                                                                                                       | Average ten snapshots 1000 steps apart: 3.94, none of 400 below 3.39 (4.9 sd in log)                                                                                                         | <1e-5  |
  | PL     | `timestep-scaling`      |             3 | Rare hard collisions jump the energy: 31 of 1000 seeds pass 2e-3 (largest 4.5e-3), mostly large 2 σ disks                                                                                                                                                                                          | **Tolerance 2e-3 → 5e-3**                                                                                                                                                                    | 5e-5   |
  | PL     | `energy-conservation`   |             1 | The same: 6 of 1000 pass 2e-3 (largest 3.0e-3)                                                                                                                                                                                                                                                     | **Tolerance 2e-3 → 5e-3**, as above                                                                                                                                                          | 3e-6   |
  | PL     | `equipartition`         |             1 | Ten blocks give a noisy error bar: 3 standard errors + 0.005 fails about 1 run in 500 (simulated)                                                                                                                                                                                                  | **4 standard errors + 0.005**; the separate "standard error under 0.02" check folds into it                                                                                                  | 3.5e-4 |
  | PL     | snapshots (not a claim) |             3 | 8 of 1000 seeds had no wall hit by step 400; the latest first hit was at step 492                                                                                                                                                                                                                  | 1000 steps                                                                                                                                                                                   | 1e-6   |
  | PiL    | `insulated-first-law`   |            18 | ΔE − W over W: 26 of 1000 seeds pass 2e-3, largest 4.6e-3; the extra check `toBeCloseTo(W, 21)` (5e-22 J, about 1e-3 of W) failed 109                                                                                                                                                              | **Tolerance 2e-3 → 5e-3**; the absolute check dropped, as the relative one covers it                                                                                                         | 2.5e-4 |
  | PiL    | `first-law`             |             3 | Over 400 seeds, 6 pass 5e-3 of \|Q\| + \|W\|, largest 9.3e-3                                                                                                                                                                                                                                       | **Tolerance 5e-3 → 1e-2**                                                                                                                                                                    | 4e-4   |
  | PiL    | `piston-work`           |             2 | Sampled every 20 steps, the last interval, in which the piston stops partway, was off by up to 1.5 %; every step, the sum is exact                                                                                                                                                                 | Sample the pressure every step; **tolerance 1 % → 1e-9**                                                                                                                                     | never  |
  | PiL    | `adiabatic`             |            10 | T₂/T₁ spreads by 0.058 between runs (200 seeds) and by 0.003 within one: the work at 40 m/s depends on the microstate                                                                                                                                                                              | Average six compressions, 5000 steps each after settling (bootstrap)                                                                                                                         | 2e-5   |
  | PiL    | `isothermal`            |            21 | Over 200 seeds one slow compression's work spreads by 0.047 of $Nk_BT\ln 2$, its gas temperature by 0.029, and the fast one's work by 0.10; each check failed 11–15 times                                                                                                                          | Average six slow and eight fast compressions                                                                                                                                                 | 2e-4   |
  | PiL    | `zeroth-law`            |            72 | Two gases of 40 exchange energy slowly through the partition: one run's $(T_L - T_R)/T$ over 400 000 steps spreads by 0.072 (38 of 200 seeds past 0.1), with no bias (−0.002); and the ledger wanders (median 4.4e-4 of E after 500 000 steps, largest 4.5e-3), so 0.5 % of $Q_p$ failed 31 of 200 | Average the difference over eight conducting runs (sd 0.025); **ledger check 0.5 % of $Q_p$ → 1 % of E** in each run                                                                         | 1e-4   |

  Nine limits changed, in bold. Seven widened where the measured spread showed the old one
  could not hold at a run length a test can afford: the energy and first-law tolerances (rare
  hard collisions, and a residual that wanders over long runs), the kinetic pressure, the
  equipartition allowance, and the barometric ratio (the B₂ profile's own value). One tightened
  (the piston's work), and one moved to a steadier scale (the zeroth-law ledger, now against E).
  The other changes run longer, average independent runs, or measure better, and keep their
  limits. The physics review guide asks about each widened limit.

- **Two new convergence claims.** Neither engine had one, though velocity Verlet's energy error
  should fall as $\Delta t^2$. `energy-order` runs the same start at $\Delta t$, $\Delta t/2$
  and $\Delta t/4$ for a fixed short time (100 steps at $\Delta t$: 0.25 τ in Particle Lab's
  run at 300 K, 0.13 τ in Piston Lab's; earlier versions of this plan said 0.4 τ, which is
  Particle Lab's at 120 K and below) and takes the order from the energy's r.m.s.
  fluctuation. In Particle Lab a rare hard collision throws one run's estimate off, so the
  claim takes the median of five replicas' ten estimates: within 0.05 of 2 in all of 320
  groups (1600 seeds; tolerance 0.1, rate about 3e-5). In Piston Lab many short runs see no
  hard collision and fluctuate at rounding level, so the claim pools 16 replicas' variances:
  within 0.23 of 2 in 400 groups (6400 seeds; tolerance 0.3, rate about 3e-5). With
  Lennard-Jones attraction the order is not 2 (median 1.5–1.8, widely spread), because the
  force jumps at the 2.5 d cutoff; Particle Lab's model card names this as a limitation.
- **Ledgers.** Over 40 random runs of 5000 steps per engine, Particle Lab's energy residual had
  median $9 \times 10^{-5}$ and largest $2.2 \times 10^{-3}$ of the kinetic energy, and Piston
  Lab's first-law residual median $1.5 \times 10^{-5}$ and largest $3.2 \times 10^{-4}$ of the
  gas's energy. The manifests bound them by $5 \times 10^{-3}$ and $2 \times 10^{-3}$, second
  order in the step; halving the step shrank them 3 to 7 and 3 to 4 times.
- **`@simengr/verify`: `sets` and `resets`.** Particle Lab cannot round-trip two params bit for
  bit, and the golden traces record both behaviours: changing `T` rescales the velocities, so
  changing it back restores the temperature but not their last bits; and every change in place
  restarts `msd` and `tMsd`, as `markOrigin` does. The conformance options `sets` and `resets`
  declare these, each with a reason (ADR 0013, amendment accepted on 2026-12-14).
- **`@simengr/kernel`: `nanWhen`.** Piston Lab's `TL` and `TR` are NaN while their chamber is
  empty, and `Tp` while no conducting partition stands, as thermo-explore returns and the
  golden traces record. An observable may now say when it is NaN; the suite allows NaN only
  there (ADR 0011, amendment accepted on 2026-12-14).
- **Allocation.** The conformance suite found both engines allocating 16 bytes or more per
  particle per step: V8 did not always inline the wall function into `step`, so the coordinate
  it returned was boxed. Both now write the coordinate into the state's array, with the same
  arithmetic; the golden traces are unchanged, and a step allocates nothing.
- **Second sweep, for these two engines:** both engines' claim tests, with
  `SIMENGR_SEEDS=random` at base seeds 1–200. Every claim's measurement was within its
  tolerance at every base, and every changed test passed. One check failed once: at base 84,
  `demon-sorts`'s bound on the energy ledger, thermo-explore's 3e-3 of the gas's energy, saw
  3.3e-3. It is not one of the 20, and step 0's sweep never saw it fail. Over 4000 more seeds
  the residual had median 2.0e-4 and largest 3.1e-3, and passed 3e-3 once; with the sweep's
  failure that is 2 runs in 4,200, about 1 in 2,000, within the claim's rate. The check is
  unchanged. The physics review guide lists each claim's worst case.
- **Close calls, probed further.** Four claims came within 10 % of their tolerance in the
  sweep, so each was rerun outside the suite over more seeds:

  | Engine | Claim            | Worst of 200 | Probe                                                                                        | Rate        |
  | ------ | ---------------- | -----------: | -------------------------------------------------------------------------------------------- | ----------- |
  | PL     | `first-law`      |  0.98 of tol | 4000 seeds: 12 past 5e-3 of Q, largest 8.6e-3; hard collisions, as for `energy-conservation` | **3e-3**    |
  | PiL    | `mixing`         |  0.96 of tol | 2100 seeds: 7 past 0.12, spread 0.040 (3.0 sd)                                               | **3e-3**    |
  | PiL    | `free-expansion` |  0.92 of tol | 2100 seeds: 1 past 0.08, spread 0.024 (3.4 sd)                                               | 5e-4        |
  | PiL    | `energy-order`   |  0.97 of tol | the sweep's 0.29 is beyond all 400 groups of the design probe (0.23)                         | 2e-4 (tail) |

  Two of them, both thermo-explore's tests unchanged, fail by chance about 3 times in 1,000,
  above P3-D9's 1 in 1,000, though neither failed in the two sweeps' 400 runs. P3-D10
  covers tests the sweeps found failing, so neither changed in that pull request; the owner
  decided to change both, below. `energy-order`'s design estimate, 3e-5, was optimistic; a tail fit to the
  sweep gives 2e-4, still within its rate.

- **Bibliography:** fourteen entries from thermo-explore, copied verbatim: `frenkel-smit`,
  `allen-tildesley`, `leff-rex`, `maxwell-1871`, `alder-wainwright-1959`, `verlet-1967`,
  `wca-1971`, `lennard-jones-1924`, `maxwell-1860`, `einstein-1905`, `joule-1850`,
  `szilard-1929`, `landauer-1961` and `bennett-1982`.
- **For the owner:** the two amendments (ADR 0011, `nanWhen`; ADR 0013, `sets` and `resets`),
  **accepted on 2026-12-14**, and the nine changed limits above, which the physics review
  covers. And one question:
  - **Decided (2026-12-14): the two claims that fail about 3 times in 1,000.** Should they
    change under P3-D10 although no sweep saw them fail? The recommendation was yes, in a
    follow-up pull request, flagged for the physics review, and **the owner agreed.** For `mixing`, average the share over 150 000
    steps instead of 50 000: over 800 seeds its spread falls to 0.026, so the unchanged 0.12
    is 4.7 sd (about 3e-6). For Particle Lab's `first-law`, widen 5e-3 → 1e-2 of Q, as Piston
    Lab's `first-law` was: none of the 4000 seeds passed 8.6e-3 (tail fit 2e-6). The
    alternative is to keep both tests and have each declare its measured rate, 1 in 300.

**Follow-up done (2026-12-14): the owner's decisions.** The amendments to ADR 0011 and ADR 0013
are accepted. Particle Lab's `first-law` tolerance is 1e-2 of Q, and Piston Lab's `mixing`
averages over 150 000 steps, both under P3-D10 and both flagged for the physics review. Each
still passes at its original seed (`first-law` 1.6e-3 of Q, `mixing` 0.022). A sweep of the two
changed tests at base seeds 1–200 passed every run: `first-law`'s worst was 4.9e-3 of Q, half
its tolerance, and `mixing`'s 0.076, against 0.115 before the change.

**Follow-up (2026-12-14): Particle Lab's first review comments.** JRJune's comment on PR #33
accepted these P3-D10 changes:

- the 5e-3 energy and timestep bounds;
- `first-law`'s 1e-2 of Q;
- the smoothed wall impulse;
- the 3 % kinetic pressure;
- four standard errors + 0.005 for equipartition;
- the second-virial barometric profile;
- four thermal-wall replicas;
- the longer Boyle run;
- ten-snapshot condensation averaging;
- the median-of-five `energy-order` estimator.

The 12-run diffusion average was judged insufficient alone. At the owner's request, two tests
changed, with evidence from new seed sweeps (generators `0x9f…`, apart from the tests' seeds):

- **`diffusion`** measures about the centre of mass. Over 600 seeds one run's slope ratio was
  1.075 ± 0.20 in the laboratory frame and 1.014 ± 0.21 about the centre of mass; the
  drift's share of `msd` after 61 τ averaged 10 % (largest 39 %). A 12-run average spreads
  by 0.058, so the tolerance of 0.3 is 5 sd (normal tail: about 1e-7). At its seeds it measures
  0.091 (0.17 before).
- **`msd-walls`** requires two four-run averages, at 76 τ and 152 τ, within 0.08 $L^2$ of
  $L^2/3$, in place of one run below 0.6 $L^2$. Over 400 seeds one run measured
  0.331 ± 0.034 $L^2$ and 0.334 ± 0.031 $L^2$ at the two times; four-run averages spread by
  0.019 $L^2$, so 0.08 is more than 4 sd (normal tail: below 1e-4). At its seeds it measures
  0.012. Its seeds are now `testSeed(5)` to `testSeed(8)`; `testSeed(5)` was its only one.
- **The Maxwell–Boltzmann claims** compare with the snapshots' mean temperature instead of the
  last one's, and the hot-left start is checked before relaxing.
  Over 400 seeds the KS p-values' median was 0.70 and the smallest 0.013 (0.0075 with the
  last temperature); the hot-left halves' temperature ratio was 2.98 ± 0.32, against the
  check's 1.5.

The rest is text: the ledger's order 2 restricted to WCA disks; `periodic-conservation`
recording both quantities; the manifest's energy note; `energy-order`'s duration (0.25 τ, not
0.4 τ). A sweep of 600 seeds also recorded the energy's largest excursion during the run, as
well as its start-to-end change. `energy-conservation`'s largest start-to-end error was 4.9e-3,
against 5e-3; its largest excursion, in the same run, was 5.1e-3. The claims stay start to end
and say so. The physics review guide lists every change.

**Decided (2026-12-14):** JRJune concurred that the energy claims stay start to end, and the
engine keeps its initial net momentum: no change to remove it, so `msd` stays in the
laboratory frame and the golden traces stand.

**Follow-up (2026-12-14): Piston Lab's review comments.** JRJune's comment on PR #33 asked for
six changes; the physics review guide lists them with their evidence. One changed the engine:
`removePartition` now waits until no pair across the partition is within the force cutoff, as
the demon's door already did, because switching such a pair's repulsion on could jump the
energy by hundreds of times the gas's (12 of 200 seeds in the mixing preset). The golden traces
are unchanged. The tests changed are `mixing` (both species), `zeroth-law` (the partition's
temperature) and a new test of removal with an overlapping pair; `piston-work` is reclassified
as analytic. New sweeps (generators `0x9f4…` to `0x9f8…`) back each. JRJune accepted the P3-D10
changes listed in the guide, with `energy-order`'s 1.04× headroom to be watched in the nightly
runs.

### Step 6: the nightly workflow

- `nightly.yml`, `nightly.json`, `pnpm nightly:report` and the issue on failure (P3-D8). The
  14 nights the gate needs start counting once step 5 has merged.

**Done (2026-12-14), ready for review.** As P3-D8 describes, with these details:

- **The workflow,** `.github/workflows/nightly.yml`, runs daily at 03:17 UTC and by hand, with
  base seeds given or drawn. One job draws ten base seeds; ten jobs each run all six engines'
  tests at one base (`pnpm nightly run`), Vitest's JSON report per engine; a report job puts
  the night together (`pnpm nightly collect`), keeps it as the `nightly` artifact for 90 days,
  and writes the tally over the nights kept to the run's summary; an issues job opens or
  comments on issues; and a last job turns the run red if any test failed or any engine left
  no report. Only the issues job has `issues: write`, and the report job `actions: read`, to
  download the nights kept. Issues are opened only for runs on `main`.
- **`nightly.json`** lists every test of the night: its engine, file, claim, designed rate,
  runs, failures, and each failing base with the first line of its error. An engine that left
  no report at a base is listed as a problem, and the night counts as incomplete.
- **`pnpm nightly:report`** adds up every `nightly.json` it finds, after downloading the
  artifacts GitHub keeps with `--fetch`. For each test that has failed it gives runs, failures,
  the designed rate, the failures expected and P(this many or more by chance), and a verdict:
  within its rate, more often than designed (p < 0.01, as P3-D9 sets for the sweep), or should
  never fail (a test with no designed rate). It also counts complete nights in a row, which the
  gate needs 14 of.
- **Issues.** One per claim, or per test that is not a claim, labelled `nightly`, found again by
  a key in its body; later failures go in as comments. Each gives the failing bases, the first
  line of each error, the command that reproduces it, and the tally so far.
- **The logic** is in `packages/verify/src/conformance/nightly.ts`, with 11 tests, and left out
  of the package's build; `tools/nightly.ts` runs the tests, reads and writes the files and
  calls GitHub through its CLI.
- **Tried here** at bases 84 and 1: the six engines took 3.2 minutes a base (Piston Lab 80 s,
  Particle Lab 54 s), so a night of ten parallel jobs should take about 6 minutes with the
  install. Base 84 reproduced the failure the second sweep found in `demon-sorts`'s ledger
  bound, at the same values, and the issue it would open was checked with `--dry-run`. A
  missing base showed as incomplete. The workflow itself first runs once it is on `main`, so
  the first real night is the one after this merges; the 14 nights count from then.
- **One failure on the first night reads as more often than designed.** At 1 in 1,000, one
  failure in 10 runs has p = 0.00996, just under 0.01; after two nights (20 runs) it is 0.02,
  within its rate. The verdict is right as arithmetic, but says little until runs add up.
- **GitHub turns off a scheduled workflow** after 60 days without activity in the repository.
  The gate's 14 nights fall well inside that.

### Step 7: gallery

- Pages for the four engines, built from their manifests with no page-specific code.
- The live demo on every engine page, the generic picture for grid snapshots, and the browser
  Web Worker conformance test (P3-D11).

**Part 1 (2026-12-14): the four pages.** Each is one line in `apps/gallery/src/engines.ts`; the
pages build with no page-specific code. Reading them found four things the phase 2 engines never
needed, fixed in the gallery rather than per engine:

- A pure-number param declares `unit: '1'`, which showed as a unit ("64 1"). It now shows none,
  and nor does a count quantity such as N, whose SI unit is also 1.
- An input that sets a param, such as Piston Lab's H, showed in SI (m) next to the param in its
  display unit (nm). It now uses the param's unit.
- The "Use it" snippet called every timestep seconds; Monte Carlo's is a sweep and Quanta
  Exchange's a hop attempt, as the manifests' `timeUnit` says.
- Two gallery tests assumed phase 2's engines: no designed failure rates, and a changelog.
  An engine has its changelog from its first release (step 8), so the test now asks for it
  only then.

Heat Grid's and Thermal Network's pages are unchanged, text for text. A value declared by its
dimension alone stays in base units: the gallery cannot name the unit from the dimension, since
Heat Grid's J/m has the dimension of N. So Piston Lab's `Ep`, `Qpart`, `dE` and `ledger` read
m²·kg·s⁻² rather than J, and Particle Lab's `P2wall` and `P2vir` kg·s⁻² beside `P2` in N/m.

**Answered (2026-12-14): option 2.** How should a value declared by dimension show its unit? The
engines declare a dimension where the value is not the registry's quantity: Thermal Network's
`dU` (a residual, already shown as m²·kg·s⁻² on its live page), Piston Lab's ledger, and
Particle Lab's two pressure routes. Two ways:

1. Each engine declares the registry quantity instead (`E`, `S`, `P2`). It changes no number
   and no golden trace, but blurs what the quantity id means: `dU` is not an energy of
   anything.
2. A measure may also name its display unit, as a param already does (`unit: 'J'`), and
   `checkManifest` checks it against the dimension. A kernel addition, which fits kernel 0.3.0
   before its release in step 8.

Recommendation: 2, since it keeps the quantity ids honest and the gallery then shows J for
every engine, Thermal Network's `dU` included. JRJune chose 2, and it is done (2026-12-14):
`unit` on a measure declared by dimension (ADR 0011's amendment for the gallery), checked by
`checkManifest`, read by the gallery, and named by all 31 such values in Heat Grid (W/m, J/m,
W/(m·K), J/(m·K)), Thermal Network (`dU` in J), Particle Lab and Piston Lab. No number and no
golden trace changes. Heat Grid's and Thermal Network's pages are otherwise unchanged, text for
text. Their manifests now differ from the 0.1.1 on npm, so they need a patch release in step 8.

**Part 2 (2026-12-15): the live demo and the browser test.** Every engine page has a "Live demo"
section, built from the manifest alone (`apps/gallery/src/demo/spec.ts`, pure and tested):

- Controls for the params and live inputs, with the param's display unit. A param that an input
  mirrors appears once, as the input. The presets, and a button for each action that takes no
  arguments (Heat Grid's `paint` takes five, so it has none).
- Readouts of every observable, with mean ± standard error from the runtime's `Averages` for
  those declared `se: true`; a deterministic engine's table has no such column.
- A strip chart for each of the first four `se: true` observables, or, for a deterministic
  engine, its first four readouts that are not running totals.
- A picture of each snapshot array counted by two params: Heat Grid's `T` and `codes`, Monte
  Carlo's `spins`. One blue ramp from light to dark, with its range beside it.

One Web Worker serves the site, all six engines: 100.7 KB, 33.6 KB gzipped. A page also loads
the demo script (18.1 KB gzipped) and its own engine for the main thread (3.6 to 8.2 KB
gzipped), so about 60 KB gzipped of JavaScript in all, measured from `dist/_astro` after
`pnpm build`. The runtime's `WorkerLike` now accepts a DOM `Worker` as it is: its README's own
example did not type-check with the DOM's types. No behaviour changes.

The browser test (`apps/gallery/e2e/worker.spec.ts`) runs each engine's presets through the
built worker module in Chromium 158, in a Web Worker and on the page's main thread: 40 frames of
20 steps each, with the first button action at frame 20. Every observable's IEEE 754 bits and
every snapshot's bytes must match. With a check that each page's demo starts in a Web Worker,
that is 12 tests in 6 s. `pnpm verify` and CI run them after the build.

The same runs in Node 22 are compared too, and reported without failing. Heat Grid and Monte
Carlo match Node bit for bit. The other four first differ in the last bit at frame 0 (Quanta
Exchange), frames 0 to 4 (Particle Lab), frame 6 (Thermal Network) or frames 13 to 35 (Piston
Lab), depending on the preset.
The cause is V8's `Math` functions, which differ between Chromium 158 and Node 22 (V8 12.4):
over the same 20,000 inputs, `Math.exp` gave a different last bit for 2,007, `Math.log` for
1,135, `Math.cos` for 662 and `Math.pow` for 1,884. `Math.sqrt` and `Math.hypot` never
differed. ECMAScript allows this: those functions are "implementation-approximated". Threads of
one runtime still agree, which is what P2-D11's `worker_threads` check and this test check.

**Open question: determinism across JavaScript engines.** The concept promises that "the same run
record gives bit-identical observables in Node, in a worker and on the main thread", and phase
4's gate has an outside program replay a gallery run bit for bit. A gallery run happens in a
browser, and an outside program is likely to be Node. Two ways:

1. Narrow the promise to one JavaScript engine and version. Across engines, a run agrees to the
   last bit at first and may then drift apart: in a chaotic engine such as Particle Lab, two
   runs soon differ in every digit, though every claim holds for both. This changes the concept
   and the phase 4 gate, and no code.
2. Deterministic maths in the kernel: `exp`, `log`, `sin`, `cos` and `pow` built from `+`, `−`,
   `×`, `÷` and `sqrt`, which IEEE 754 rounds exactly, used by every engine. This changes the
   numbers of every engine that calls them, so new golden traces in a minor release, a physics
   re-check, and an unmeasured cost in speed. The phase 3 gate requires step 0's traces bit for
   bit, so it could not come before phase 4.

Recommendation: 1 for phase 3, with the concept's sentence qualified now. Decide 2 at the start
of phase 4, after measuring its cost, since that phase's gate is the first to need a run to
cross JavaScript engines.

**Answered (2026-12-15): option 1 for phase 3.** JRJune chose 1 for this phase, and to decide 2
at the start of phase 4 after measuring its cost. The concept's determinism check now says
"within one JavaScript engine and version", and names the phase 4 decision.

### Step 8: release

- Changesets for kernel 0.3.0, verify 0.3.0, runtime 0.1.0 and the four engines at 0.1.0,
  added here rather than in earlier steps, so no release opens before the contract settles.
  Kernel 0.3.0's entry covers step 1 (the `se` meaning and the five additions) and the later
  additions (`nanWhen`, a ledger's `note`, a measure's `unit`); verify's covers steps 1 and 2. A simulation of `changeset version` in step 1 bumped only the kernel
  and verify, to 0.3.0. A dry run of the thermo-explore switch against packed tarballs first,
  as in phase 2.
- `@simengr/runtime` and the four engines need trusted publishing set up on npm before their
  first release, or a one-time token, since npm configures it per package. Heat Grid and
  Thermal Network need a patch release (0.1.2) for their manifests' units (step 7); their kernel
  range already admits 0.3.0, and a patch reproduces every golden trace of 0.1.1.

**Done (2026-12-15).** Released by pull request 47 (merge `ba98a48`): all nine versions
are on npm with provenance. The owner chose a short-lived token for the five new packages'
first publication (below); removing it is a follow-up.

- **Versions.** Changesets for kernel and verify (minor) and for Heat Grid and Thermal Network
  (patch), run through `pnpm version-packages` in this step's pull request, as in phase 2. That
  gives kernel 0.3.0, verify 0.3.0, Heat Grid 0.1.2 and Thermal Network 0.1.2, with their
  changelogs and model cards, and no pending changesets for the release workflow. Equations has
  not changed since 0.1.1 and is not released.
- **The new packages.** `@simengr/runtime` and the four engines lose `private` and get a
  hand-written 0.1.0 changelog, as phase 2's first releases did; a changeset would have made
  them 0.2.0 or 0.1.1. With `private` gone, the pack check, the bibliography check, the version
  sync and the gallery all cover them, and pass.
- **Kernel ranges.** Verify and the four engines use kernel 0.3.0's additions, so their peer
  range is now `>=0.3.0 <1.0.0`, raised after `changeset version` as in phase 2. The runtime,
  Heat Grid and Thermal Network keep `>=0.2.0`: the runtime uses nothing new, and kernel
  0.2.0's `checkManifest`, run from its released source, accepts both 0.1.2 manifests.
- **Dry run.** The nine tarballs were installed into a local thermo-explore branch at
  `4dedd6c`, and step 9 was done there ([write-up](spikes/phase3-dry-run.md),
  [patch](spikes/phase3-step9-dry-run.patch)):
  - thermo-explore's `pnpm verify` passes, and so do its 94 end-to-end and axe tests;
  - the installed engines reproduce all 189 golden traces bit for bit, phase 2's 60 and step
    0's 129, the latter on the observables the baseline recorded;
  - the Verified panels have the same 124 tags, every tagged test passing, with the 7 renames
    and 4 additions of step 5;
  - two JS chunks grow by 11.7–11.9 KB gzipped each, mostly the four engines' manifests.

  Nothing in the packages had to change for it. A duplicate, identical `Average` declaration in
  the runtime's estimator is gone. Step 9 needs two additions in thermo-explore: `@thermo/runtime`
  names the kernel beside `@simengr/runtime`, and the test report reads the runtime's tests.

**Open question: how do the five new packages first publish?** The release workflow now
publishes only through npm trusted publishing, with no token (ADR 0001), and npm can set up
trusted publishing only for a package that already exists. Merged as it is, this step would
publish kernel, verify, Heat Grid and Thermal Network, and fail on the runtime and the four
engines. Three ways:

1. **A token for this release, as in phase 2.** The owner creates a short-lived npm granular
   access token that can publish to the `@simengr` scope and saves it as the `NPM_TOKEN`
   repository secret, and the release step passes it. npm uses trusted publishing where it is
   set up and the token for the five new packages. After the release, the owner sets up trusted
   publishing for them and deletes the token, and a follow-up pull request stops passing it.
2. **The owner publishes the five by hand** from the packed tarballs, then sets up trusted
   publishing. Their 0.1.0 would have no provenance, unlike every other version.
3. **Placeholder versions by hand**, such as 0.0.0, to create the five packages, then trusted
   publishing and this release from CI. Five unused versions stay on npm.

Recommendation: 1, since it is how phase 2 released its engines and every 0.1.0 gets
provenance.

**Answered (2026-12-15): 1.** The release step passes `NPM_TOKEN` again, and
[ADR 0001](adr/0001-npm-scope-and-registry.md) records it in an amendment. Before this step's
pull request merges, the owner saves the token as the `NPM_TOKEN` repository secret. After
the release, the owner sets up trusted publishing for the five packages and deletes the
token, and a follow-up pull request stops passing it.

### Step 9: switch thermo-explore to the packages

- `ENGINES` imports the four engines from their packages, and the four engine files go.
- `@thermo/runtime` imports the driver, `SimHost` and `Estimator` from `@simengr/runtime` and
  re-exports them. Its worker entry serves the six engines. `Recorder` keeps its API on top of
  `Estimator`. Stores, `connect`, params and URL state stay.
- `pnpm verify`, end-to-end tests, Verified panels and page sizes against step 0.

**Done (2026-12-15)** in thermo-explore pull request 3 (merge `a75a559`), as in the
[dry run](spikes/phase3-dry-run.md), with the packages installed from npm:

- thermo-explore's `pnpm verify` passes, and so do its 94 end-to-end and axe tests.
- All 189 golden traces reproduce bit for bit with the installed engines.
- The Verified panels keep the same 124 tags (36 concepts, 88 equations), every tagged test
  passing; the report counts 1,616 tests, 1,610 passed and 6 not applicable.
- The site's JS is 1,173,580 bytes raw and 382,787 gzipped over 41 pages, up 77,892 and
  23,599 bytes from step 0, the same as the dry run.

### Step 10: gate check and write-up

- The 200-seed sweep on the released packages, and the nightly report over 14 nights.
- Physics review sign-offs (P3-D12), recorded in each model card.
- The gate checklist below, written up in `docs/spikes/phase3.md`, and ADRs for the decisions.

**Under way (2026-12-15).** ADRs 0020–0024 record P3-D2 and P3-D4 to P3-D10, and an amendment to
ADR 0014 records P3-D11; P3-D3, P3-D7 and P3-D9 already had amendments to ADRs 0011 and 0013.
The [write-up](spikes/phase3.md) checks every gate item. The 200-seed sweep of all six
engines' tests on the released code, at 200 base seeds drawn at random (not the bases 1–200
that step 5 tuned against), passes: one failure in 44,200 test runs, Particle Lab's
`equipartition` once, within its designed rate of 1 in 1,000. All other items pass except one,
which waits:

- **14 nights in a row.** The nightly workflow reached `main` on 2026-12-14 at 11:18 UTC. Its
  first scheduled night, due at 03:17 UTC on 2026-12-15, never started; a run started by hand
  that day passed, and the owner counts runs started by hand (2026-12-15). The 14th night is
  2026-12-28 at the earliest.

**Done (2026-12-28).** The nightly run of 2026-12-28 is the 14th complete night in a row. Two
nights had one failure each, both of Quanta Exchange's `reservoir-boltzmann` claim, and the
owner closed both as chance (issues 103 and 104). The [write-up](spikes/phase3.md#nightly-runs)
lists every night. The published packages, installed from npm again that day, reproduce all 189
golden traces.

The physics review sign-offs are recorded: JRJune approved all four engines at 0.1.0 with
notes, reviewed on 2026-12-14 and given on pull request 48. Each model card records them, and
patch changesets release them with no number changed (ADR 0019). The owner also accepted that
the P3-D10 changes to the moved tests meet the gate (2026-12-15).

---

## 4. Gate checklist

- [x] Every golden trace from step 0 is reproduced bit for bit by the published packages.
- [x] The test inventory matches step 0: all 71 engine tests exist and pass at their fixed
      seeds. Names differ only by `@claim:` tags, code only by `testSeed()` and claim
      recording, and tolerances only as listed under step 5 (P3-D10).
- [x] The runtime tests that moved pass in `@simengr/runtime`, and the rest pass in
      thermo-explore: 41 in all.
- [x] The conformance suite passes for the four engines in Node, in `worker_threads` and in a
      browser Web Worker.
- [x] Every statistical claim declares its designed failure rate, and none fails the 200-seed
      sweep (P3-D9).
- [x] The nightly job has run 14 nights in a row, and every failure is explained (P3-D9).
- [x] The admission checklist is ticked for the four engines, physics review included.
- [x] Gallery pages for all six engines build from their manifests, each with a live demo
      running in a Web Worker.
- [x] thermo-explore `pnpm verify` and end-to-end tests pass on the published packages.
      Verified panel counts and page sizes match step 0, or the differences are explained.
- [x] ADRs for P3-D2 to P3-D11 are written.

---

## 5. Risks

| Risk                                                                                    | Mitigation                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Many tests turn out to pass only at their fixed seeds                                   | Step 0 measures this before anything moves, so the size of the work is known when step 5 starts. Each change goes through P3-D10 and the physics review.                                                                                                                                                                                                     |
| Particle Lab and Piston Lab are chaotic, so any change in floating-point order shows up | That makes the golden traces a sharp check of the move, which is the point. Contract v2 additions must not touch `step`. Besides exact operations, the engines call `Math.log`, `exp`, `log1p`, `sin`, `cos` and `hypot`, which V8 computes in its own code rather than the platform's C library. Node stays pinned at 22.23, and CI records traces as well. |
| The nightly job reports noise and floods the issue list                                 | One issue per claim, with later failures as comments. Chance failures will happen: with about 20 statistical claims at 1 in 1,000 and ten seeds a night, about six a month in all, or one per claim every three months or so. The report shows whether a claim fails more often than its designed rate.                                                      |
| Particle Lab's error bars on wall pressure are too large                                | Known and on the safe side (P3-D4). The independent-routes claim compares wall pressure with the virial route, whose bars are not affected in the same way.                                                                                                                                                                                                  |
| Changing the meaning of `se: true` after kernel 0.2.0 is published                      | No published engine declares it. Kernel 0.3.0 says so in its changelog, and ADR 0011's amendment records why.                                                                                                                                                                                                                                                |
| The runtime move touches thermo-explore's UI                                            | `@thermo/runtime` re-exports what moved, so `packages/ui` imports are unchanged. The driver and host tests move unchanged, and thermo-explore's end-to-end tests run against the switch.                                                                                                                                                                     |
| A worker inside a package does not bundle the same way in every tool                    | The host writes the worker file (P3-D6), so the package has no worker URL to resolve.                                                                                                                                                                                                                                                                        |
| Four physics reviews in one phase                                                       | Reviewed as each engine lands (P3-D12), in two pairs, so step 10 only records the sign-offs.                                                                                                                                                                                                                                                                 |

---

## 6. Out of scope

- Batch sweeps, run records (`record()` / `replay()`), restorable state, the CLI and JSON
  protocol, and hosts outside the browser (phase 4).
- Snapshot/restore determinism, which needs restorable state (P2-D11, phase 4).
- Coupling engines (concept E9).
- Moving thermo-explore's canvas views, stores or URL state.
- Removing the inputs from params (P2-D3), and replacing `@concept:` tags in engine tests.

## 7. Owner's answers

Answered on 2026-12-12, on the pull request that proposed this plan: yes to all six.
Answered on 2026-12-13: 7, during step 1.

1. **P3-D2.** Particle Lab, Piston Lab and Quanta Exchange may depend on `@simengr/equations`
   as a peer dependency. The admission criterion in the [concept](concept.md#admission-criteria-definition-of-done-for-an-engine)
   is amended to allow it.
2. **P3-D3.** Standard errors come from the `Estimator`, not from the engine's `measure`. The
   `<key>.se` numbers of P2-D4 stay, reported by the runtime. ADR 0011 gets an amendment.
3. **P3-D8.** The nightly workflow may open and comment on issues (`issues: write`).
4. **P3-D9.** A statistical claim may fail by chance 1 in 1,000 runs by default. A 200-seed
   sweep plus 14 nights is enough for the gate.
5. **P3-D10.** A tolerance, sample count or run length may change when the seed sweep shows it
   was tuned to its seed, with the evidence and the owner's review.
6. **P3-D11.** Live demos on all six engine pages, with a simple generic picture for grid
   snapshots (the Heat Grid field, the Ising lattice).

7. **Step 1.** The five additions to contract v2 in ADR 0011's amendment are accepted as
   written: `relevantWhen` and `keyIsQuantity: false` on an observable, `timeUnit` in the
   manifest, idempotent `applyInputs`, and `snapshot` resetting only render buffers.

No open questions remain for phase 3.
