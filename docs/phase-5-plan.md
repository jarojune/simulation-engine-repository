# Phase 5 plan: new engines

**Status: accepted (2026-12-17); steps 0 (2026-12-17), 2, 3 and 4 (2026-12-18) and 7 (2026-12-22)
done; steps 1, 5 and 6 built, with their physics reviews approved (2026-12-18, 2026-12-19 and
2026-12-21), and in the kernel 0.4.0 release, prepared on 2026-12-28; step 8 is left.**
JRJune accepted the plan by
merging pull request 69, after answering its six questions on 2026-12-17 (section 7): P5-D2 as
kernel 1.0 waiting for more engines, and the other five as recommended. Step 0, the
[contract gap register](spikes/phase5-contract-gaps.md), is done; it corrected three names in
P5-D5 and P5-D6 to match the contract, and JRJune decided its one question the same day: the
explorations with the register meet ADR 0015's criterion 5. The owner's earlier decisions the
plan builds on are listed under "Already decided" below.

**Goal.** Admit the first engines that did not come from thermo-explore, and use them to finish
the engine contract. `vibration-lab` goes through every admission criterion first, as the pilot.
`pipe-network`, the first stage of the EPANET port, runs alongside it and brings the contract
additions that a network needs. `driveline` follows the pilot and reuses its claims. The phase
also designs the two contract gaps that no engine of this phase builds (steps of varying length
and coupling), so that [ADR 0015](adr/0015-kernel-1-0-criteria.md)'s criteria move forward. It
does not release kernel 1.0 (P5-D2).

**Gate** (from the [roadmap](concept.md#migration-plan-from-thermo-explore): "admission
checklist ticked and physics review signed, per engine"). In practice:

- `vibration-lab`, `pipe-network` (stage 1) and `driveline` are each published, with every
  admission box ticked and a physics review signed in the model card. Each carries the
  independent-routes claim P4-D11 asks for, against PyChrono traces or OWA-EPANET.
- The contract additions the new engines need are ADRs the owner has accepted, are released in
  the kernel as optional members, and leave the six existing engines' golden traces unchanged.
- Steps of varying length and coupling have design ADRs, and a register records every contract
  gap found so far, with how it closed or why it can close later by addition.
- As in every phase, thermo-explore keeps working: it moves to the new kernel, and its
  `pnpm verify` and end-to-end tests pass.

**Why now.** Phase 4 has built everything a new engine needs that thermo-explore's engines did
not: the [engine authoring guide](engine-authoring.md), `pnpm new-engine` and the other step 7b
tools, run records, the protocol and a Python client to replay a new engine's runs. The owner
has chosen the first engines (2026-12-16) and how engines outside the owner's field are checked
(P4-D11, 2026-12-15 and 2026-12-17). What phase 4 cannot settle is whether the contract fits
engines it was not written for; only building them shows that, and kernel 1.0 waits on it.
Phase 5's three engines are a start: the gaps they leave (steps of varying length, results that
do not come from time-stepping) are the ones most likely to break the contract, so 1.0 waits
for engines that build them (P5-D2).

Baseline: this repository at `61b487e` (phase 4 steps 0, 2 to 7 and 7b merged), with
`@simengr/kernel` 0.3.0 published and 0.4.0 to come from phase 4's step 8.

### Already decided

These come from earlier decisions; the plan does not reopen them.

- **The first engines** (owner, 2026-12-16, [ranking](exploration-candidate-ranking.md),
  section 6): `vibration-lab` is the admission pilot; `pipe-network` starts alongside it;
  `vibration-lab` and `driveline` are two packages; the ranking's equal weights stand.
- **EPANET** (owner, 2026-12-12, [EPANET exploration](exploration-epanet.md), section 8): a
  TypeScript port, stage by stage, checked against the WebAssembly build as a dev-only
  reference. Stage 1 is steady-state hydraulics, published on its own, needing only the
  network input and per-element results. Networks are JSON in a shape of the engines' own,
  with a schema; an `.inp` reader is a separate package.
- **Reviews outside the owner's field** (P4-D11, amendment to
  [ADR 0019](adr/0019-physics-review.md)): a named outside specialist where one is available,
  and always an independent-routes claim in CI against an established reference: OWA-EPANET for
  networks, PyChrono traces recorded once and checked in for mechanical engines.
- **Scope** ([ADR 0025](adr/0025-scope-beyond-physics.md)): physics first. The first engine
  outside physics may enter only once `vibration-lab` is admitted and its domain has its own
  contract exploration. No such engine is in this plan.
- **Kernel 1.0** ([ADR 0015](adr/0015-kernel-1-0-criteria.md)): six criteria, and a release
  ADR the owner accepts. Not in this phase (P5-D2, 2026-12-17).
- **Phase 4 is not finished.** Exact maths (phase 4, step 1) was built on 2026-12-28, once phase
  3's gate passed; phase 4's release, thermo-explore and gate steps are left. This plan overlaps them (P5-D3).

---

## 1. What gets built

| Piece                           | Where                                           | What it does                                                                                                                                                                       |
| ------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vibration-lab`, the pilot      | `engines/vibration-lab`, 0.1.0                  | One translational mass–spring–damper driven by a sinusoidal force and a live force input. Free decay and driven resonance presets. Energy ledger: stored = work in − damping loss. |
| `pipe-network`, EPANET stage 1  | `engines/pipe-network`, 0.1.0                   | Steady-state hydraulics of full pipes, junctions and fixed-head reservoirs, from a JSON network. Each step is a fresh equilibrium for the current inputs (P5-D7).                  |
| `driveline`                     | `engines/driveline`, 0.1.0                      | Shafts with inertia joined by gears, torsion springs and dampers, and a clutch, as built-in scenes chosen by a param. Live throttle, clutch and load inputs.                       |
| Mechanical quantities           | `@simengr/kernel`, a minor                      | Stiffness, damping coefficient, angular frequency, torque, moment of inertia, angle, angular velocity and torsional stiffness in the quantity registry (P5-D4).                    |
| Structured model input          | kernel, verify, runtime, protocol: minors       | An optional `model` passed to `init`, declared in the manifest with a JSON Schema, and carried by run records, `SavedRun` and the protocol's `open` (P5-D5).                       |
| Per-element results             | kernel, verify, runtime, protocol: minors       | An optional `results(state)` returning float64 arrays keyed by element id, beside the scalar observables (P5-D5).                                                                  |
| A solver-tolerance ledger class | kernel and verify, minors                       | `tolerance: { kind: 'solver' }`, bounded by the convergence tolerance the engine declares, beside `rounding` and `order` (P5-D6).                                                  |
| A sparse symmetric solver       | `@simengr/kernel`, `numerics/linalg`            | Sparse Cholesky with a fill-reducing order computed in `init`, and a dense Cholesky as its test oracle. Allocation-free once sized (P5-D8).                                        |
| Head-loss laws                  | `@simengr/equations`, a minor                   | Hazen–Williams, Darcy–Weisbach (with EPANET's friction factor) and Chezy–Manning, and minor losses, as plain functions with their own claims.                                      |
| Reference traces                | `tools/references/`, each engine's `reference/` | A script per reference (PyChrono, epanet-js) that records traces, checked in with the reference's version; CI compares the engine with them (P5-D9).                               |
| Benchmark networks as JSON      | `engines/pipe-network/networks/`                | Hand-built cases and stage-1 versions of public networks, converted from `.inp` by a dev-only script in `tools/`. The published `.inp` reader waits (P5-D10).                      |
| Design ADRs toward kernel 1.0   | `docs/adr/`                                     | Steps of varying length (ADR 0015, criterion 4) and engine coupling (concept E9), designed on paper and shown to close by additions only (P5-D11, P5-D12).                         |
| The contract gap register       | `docs/spikes/phase5-contract-gaps.md`           | Every gap any exploration found, with how it closed or why it can close later by addition (ADR 0015, criteria 5 and 6).                                                            |

### Package dependencies after phase 5

Unchanged in shape from phase 4. The three engines depend on the kernel and, for
`pipe-network`, the equations package; `@simengr/protocol` adds them to the engines it loads by
id (P4-D5). epanet-js and PyChrono are never runtime dependencies: epanet-js is a dev
dependency of `pipe-network`'s tests and of the reference tool, and PyChrono runs only in the
recording script.

---

## 2. Decisions to record as ADRs

| #      | Decision                                        | Recommendation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Input       |
| ------ | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| P5-D1  | Which engines phase 5 admits                    | **Three: `vibration-lab`, `pipe-network` stage 1 and `driveline`.** This answers the Chrono exploration's first question: Driveline enters phase 5; Granular Lab and Mechanism Lab wait for a later phase, Mechanism Lab until structured model input has been used once (it needs a host-described mechanism). The rest of the ranking (`control-loop`, `batch-reactor`, `heat-exchanger` and down) waits too. Three engines exercise the network input, per-element results and live inputs, and a phase with a fixed list can close.                                                                                                                                                                                                                               | **decided** |
| P5-D2  | Kernel 1.0 is not part of phase 5               | **Decided (JRJune, 2026-12-17): kernel 1.0 waits for more engines.** The three engines leave two kinds of gap proven only on paper and in spikes: steps of varying length (EPANET stage 2) and results that do not come from time-stepping (Beam's modes, the ray tracer). Those are the gaps most likely to force a breaking change after 1.0, and staying on 0.x costs little while thermo-explore is the main user. Phase 5 moves ADR 0015's criteria forward (criterion 3 with `pipe-network`, 4 and 6 with step 7's designs, 5 with step 0's register); when 1.0 comes is decided later.                                                                                                                                                                         | **decided** |
| P5-D3  | Starting before phase 4 finishes                | `vibration-lab` and the design steps may start now. Engines stay `"private": true` until released, and a private engine changes no published number. Every new engine uses the kernel's exact functions from phase 4's step 1 once they land, under the same lint rule: `vibration-lab`'s drive force calls `sin` every step, so without them it would not replay bit for bit from Chromium in Node (P4-D8). No engine of this phase is released before kernel 0.4.0.                                                                                                                                                                                                                                                                                                 | **decided** |
| P5-D4  | Quantities for mechanical engines               | Register the quantities the engines' params and main observables need, in one kernel minor before `vibration-lab`'s release: stiffness (N/m), damping coefficient (N·s/m), angular frequency (rad/s), and for `driveline` torque (N·m), moment of inertia (kg·m²), angle (rad), angular velocity (rad/s), torsional stiffness (N·m/rad) and torsional damping (N·m·s/rad). The template engine uses bare dimensions, which the gallery shows without a name; a registered quantity gives the label, symbol and description once for every engine that uses it. Engine-specific keys keep bare dimensions.                                                                                                                                                             | **decided** |
| P5-D5  | Structured model input and per-element results  | Two optional additions to contract v2, in one ADR. **Model:** a new manifest field (not `model`, which already holds the model's description; [step 0](spikes/phase5-contract-gaps.md)) declares the JSON Schema as data and named example models that presets may name; `init(params, rng, model)` receives a value the driver has checked against the schema. Run records gain a `model` field (an addition to `simengr-run/1`), and so do `SavedRun` and the protocol's `open`. **Results:** `results(state): Record<string, Float64Array>`, keyed by element kind (`heads`, `flows`), with the element ids in the order the model gave them; the manifest declares each array's quantity. Snapshots stay float32 for display. Neither changes an existing engine. | **decided** |
| P5-D6  | A ledger class for iterative solvers            | `tolerance: { class: 'solver', bound, scale? }`: the ledger closes to a bound set by the engine's declared convergence tolerance, which is neither rounding nor a power of dt. `pipe-network`'s junction flow balance and loop head balance use it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | **decided** |
| P5-D7  | What a step of `pipe-network` means             | As the utility exploration proposed: each step solves the equilibrium for the current inputs (a global demand multiplier and reservoir heads, both live inputs), starting from the last solution, and time advances by a fixed nominal dt that only labels the step. This keeps the driver, run records and the protocol unchanged. Per-element inputs, demand patterns and steps of varying length wait for stage 2 (owner, 2026-12-12). If the steady solve cannot meet the conformance suite inside this shape, the go/no-go test in step 5 fails and `acoustic-line` takes its place, as the ranking says.                                                                                                                                                        | **decided** |
| P5-D8  | Linear algebra in the kernel                    | A sparse Cholesky solver in `@simengr/kernel/numerics`, not private to `pipe-network`: EPANET's own solver is a sparse Cholesky with a minimum-degree order, and `circuit-lab`, `batch-reactor`, `beam` and `mechanism-lab` need the same family later. Only what `pipe-network` uses is built now (symmetric positive definite, sparse, with a dense Cholesky as the test oracle); dense LU waits for the first engine that needs it.                                                                                                                                                                                                                                                                                                                                | **decided** |
| P5-D9  | References in CI                                | Traces checked in, as P4-D11 chose for PyChrono, for both references. A script per reference in `tools/references/` records them with the reference's version and the case list; CI compares the engine against the checked-in traces, and a separate job (manual, or when the script changes) re-records them and fails if they move. For `pipe-network`, epanet-js is an npm dev dependency, so CI can also run it directly; recording traces still keeps the claim fast and pins the version. `vibration-lab`'s reference is PyChrono (a spring–damper link), as for every mechanical engine. The licence of `@epanet-js/epanet-engine` (its npm metadata names none; epanet-js itself is MIT) is checked before it is added.                                      | **decided** |
| P5-D10 | Benchmark networks without the `.inp` reader    | A dev-only script in `tools/` converts `.inp` files into the JSON network shape for the tests, with the converted networks checked in. The published `.inp` reader package waits until a host asks for it: phase 5 needs the shape, not the reader. Stage 1 cannot run the EPANET examples as they are (Net1 has a pump and a tank), so stage 1 compares on hand-built cases and on versions of public networks with their pumps, tanks and valves replaced by fixed-head reservoirs, each change listed with the network.                                                                                                                                                                                                                                            | **decided** |
| P5-D11 | Steps of varying length (ADR 0015, criterion 4) | Designed now, built with EPANET stage 2. Recommendation for the ADR: an optional engine member `maxStep(state, params): number`, which the driver calls before each step and uses to shorten `dt` (to the next tank filling, control firing or pattern change). `step`'s signature does not change, fixed-step engines do not implement it, and run records already count steps, so they record a shortened step like any other. The ADR also states what a shortened step means for golden traces and `advance(seconds)`.                                                                                                                                                                                                                                            | **decided** |
| P5-D12 | Coupling (concept E9)                           | **Decided (JRJune, 2026-12-17): coupling is a host's work, outside the contract.** A coupler in `@simengr/runtime` drives two or more engines at a shared timestep and passes observables of one to inputs of another, and its own ledger test checks that nothing is lost at the seam, as the concept already sketches. The contract needs nothing new, so coupling closes by addition and need not hold up kernel 1.0 (criterion 6). The ADR is written in phase 5; the coupler is built when two admitted engines need it (EPANET water quality on `pipe-network`'s flows, or `control-loop` around `vibration-lab`), not in this phase.                                                                                                                           | **decided** |
| P5-D13 | Tyre and soil laws in `@simengr/equations`      | **Not yet**, as the Chrono exploration recommended (its question 3): component laws enter the equations package with the first engine that uses them, as the head-loss laws do here.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | **decided** |
| P5-D14 | Releases                                        | Each engine is released when its admission is complete, through Changesets as usual, at 0.1.0. The kernel's additions go out as minors (0.5.0 for P5-D4 to P5-D6 and P5-D8, if phase 4's step 8 has made it 0.4.0) before the engine that needs them. There is no single phase-wide release step. Changesets go with each pull request that should release, unlike phases 3 and 4, where they waited for the release step.                                                                                                                                                                                                                                                                                                                                            | **decided** |

---

## 3. Work breakdown

One step, or part of one, per pull request, as before. Steps 1 to 5 may run in parallel; step 6
waits for step 1's admission; step 8 comes last.

### Step 0: the contract gap register (ADR 0015, criteria 5 and 6)

- `docs/spikes/phase5-contract-gaps.md`: every gap found by the [EPANET](exploration-epanet.md),
  [Chrono](exploration-chrono.md), [utility](exploration-utility-candidates.md) and
  [five-candidate](exploration-five-candidates.md) explorations, merged as the
  [ranking](exploration-candidate-ranking.md)'s section 4 began. For each: which engine needs
  it, whether this plan closes it (and in which step), or why it can close later by addition
  only. The C = 1 candidates (`water-quality`, `beam`, `ray-tracer`, EPANET stages 2 and 3)
  each get a paragraph, since their gaps are the ones most likely to break something.
- Decide whether the four explorations together meet criterion 5 ("a written exploration
  surveys the kinds of engines … and checks each against the contract on paper"), and name any
  kind of engine still unchecked. Recommendation: they do, with the register as the summary.

**Done (2026-12-17).** [`docs/spikes/phase5-contract-gaps.md`](spikes/phase5-contract-gaps.md)
lists eighteen gaps. None needs a breaking change on paper: ten close by additions in phase 5 or
already have a home in the contract, five are kernel or tooling additions, and three are only
argued (steps of varying length, results that do not come from time-stepping, and coupling that
passes per-element arrays), which is why kernel 1.0 waits (P5-D2). It also found two things the
plan had not: a model's envelope and random models for the conformance suite (G5, G6, for step
2), and that per-element inputs can start as actions with args, which the contract already has
(G10). It corrected P5-D5 and P5-D6 to the contract's names. JRJune decided (2026-12-17) that the
explorations with the register meet criterion 5.

### Step 1: `vibration-lab`, the admission pilot

Follows the [engine authoring guide](engine-authoring.md) from its first section to the end,
and records every place where the guide or the tools fell short.

- `pnpm new-engine vibration-lab --title "Vibration Lab"`. The template is already a damped
  oscillator with the implicit midpoint rule, so the work is what it lacks: a sinusoidal drive
  (amplitude and frequency params), a live force input, the quantities of P5-D4, and the
  ledger extended with the work the drive and the input do.
- Presets, at least: free decay (underdamped), critically damped, and driven resonance near the
  undamped natural frequency.
- Claims, one per class that applies: exact free decay (under-, critically and over-damped);
  steady-state amplitude and phase against the analytic frequency response, over a sweep of
  drive frequencies (a sweep from `@simengr/runtime`); the energy ledger (stored energy = work
  in − damping loss, to rounding, as the template's midpoint rule allows); second-order
  convergence; independent routes against PyChrono traces of the same cases (P5-D9). No
  statistical claim applies (the engine is deterministic), and the model card says so.
- Cost (`pnpm cost:engine`), golden traces (`pnpm golden:record`), gallery page, model card,
  two bibliography entries (marked `needsChecking` until checked).
- A run of the driven preset replayed in Python with `clients/python/replay.py`, as the utility
  exploration's first recommendation asks.
- Physics review by the owner, or an outside reviewer if the owner prefers; recorded in the
  model card. Then the release (P5-D14), after kernel 0.4.0 (P5-D3).
- Close-out: the guide's status leaves "draft" once a generated engine has been through every
  step, and section 14 lists what this engine found. ADR 0025's gate (the first condition) is
  then met; the plan records that, without starting an engine outside physics.

**Progress (2026-12-18).** The engine, its claims and its reference are built, private, in
`engines/vibration-lab` ([build notes](spikes/vibration-lab.md)). Six claims pass: exact free decay
in all three regimes, the steady amplitude and phase at seven drive frequencies, the static
deflection under the input force, second order, the energy ledger, and agreement with PyChrono
traces of every preset (recorded in a cloud session with `pychrono` 11.0.0.dev20363 and checked in,
P5-D9). The kernel's registry gains `kspring`, `cdamp` and `omega` (the three quantities of P5-D4
this engine needs; `driveline`'s come with it or with step 2). Cost and the model card are done, two
bibliography entries are added (`needsChecking`), and a run of the driven preset replays bit for bit
in Python. The tools fell short in seven places, listed in the build notes and in the
[guide](engine-authoring.md)'s section 14; `pnpm new-engine`'s placeholder bug is fixed. Golden
traces are recorded from the engine (P4-D12); they were recorded again when the kernel's exact `sin`
replaced `Math.sin` (P5-D3; 2026-12-28, 3 of 21 moved). A second pull request adds the gallery page
and the [reviewer's guide](vibration-lab-physics-review.md); CI now records every preset in the
browser and replays it in Python, leniently until exact `sin` came (a driven run differed in the
last bit between Chromium and Node). JRJune chose on 2026-12-18 to review the physics himself, with
the Chrono claim as P4-D11's independent check. His review (issue #76, 2026-12-18) asked for
changes: the envelope now starts at 200 steps a period, two claims are added (`step-response`,
`resonance-accuracy`), the ledger is tested at 10⁶ steps, the Chrono claim covers velocity, and
`diagnostics` reports resonance detuning (the guide's last section). He approved the physics review
once they were made (pull request 78). Left for step 1: the release, with kernel 0.4.0 (owner,
2026-12-28; phase 4 plan, step 8). The frequency-response claim runs the engine directly rather than
through a runtime sweep, which reports averages and so cannot give a phase (build notes, section 6).

### Step 2: contract additions (P5-D4 to P5-D6)

- ADRs for structured model input and per-element results (P5-D5) and the solver ledger class
  (P5-D6), proposed for the owner. They extend [ADR 0011](adr/0011-engine-contract-v2.md) and
  [ADR 0012](adr/0012-snapshot-layouts.md) by amendment.
- Kernel: the manifest fields, `init`'s optional third argument, `results`, the ledger class,
  the quantities, and `checkManifest`'s rules. A small JSON Schema checker in the kernel, for
  the subset of JSON Schema the manifests use, since the packages may not import one.
- Verify: conformance checks for a model (an engine with `model` is run at each example model;
  a model that fails the schema is refused) and for results (the arrays' lengths match the
  model's elements; results are float64 and allocation-free after `init`).
- Runtime and protocol: the model in `EngineDriver`, `SavedRun`, run records and `open`; the
  protocol specification updated; the Python client passes a model through.
- The six engines and the template are unchanged; their golden traces prove it.

**Progress (2026-12-18).** Done in a first pull request (75): the two ADRs, which JRJune
accepted as written the same day ([0027](adr/0027-model-input-and-results.md), which names the manifest field `modelInput`, and
[0028](adr/0028-solver-ledger-class.md), which ties a solver ledger's bound to a tolerance
param); in the kernel, the manifest fields, `init`'s and `restore`'s optional model, `results`,
the `solver` class and the `not-converged` diagnostic, `checkManifest`'s rules, the JSON Schema
checker with JSON pointers (`prepareModel` checks, copies and freezes a model), and P5-D4's six
rotation quantities for `driveline`; in verify, the model and results checks, models in random
runs (from the examples, or a generator the engine supplies), results in golden traces, and a
test engine (`fixtures/line.ts`) that uses all three additions; the gallery's wording for the
new class. No changeset, so that nothing opens a kernel release before phase 4's step 8
(P5-D14). Done in a second pull request: the runtime (`EngineDriver` and `createDriver` take a
model, `driver.results()`, `SavedRun.model`, run records' optional `model` with the schema,
replay, `SimHost` and its worker, and sweeps over one model), the protocol (`open` takes
`model` or `example`, a new `results` operation, models in `save`, `restore` and sweep files;
[specification](protocol.md) updated) and the Python client (`open(model=, example=)`,
`results`, and `replay.py` passing a record's model through). Step 2 is done.

### Step 3: the sparse solver (P5-D8)

- `numerics/linalg`: sparse symmetric storage, a minimum-degree order and symbolic
  factorisation in `init`, numeric factorisation and solve with no allocation. Tests against a
  dense Cholesky over random symmetric positive-definite matrices (seeded through `testSeed`)
  and against EPANET's own ordering on the benchmark networks' matrices.

Done (2026-12-18), with one part moved to step 5 ([build notes](spikes/sparse-solver.md)):
`createSparseCholesky` (minimum-degree order and symbolic factorisation at set-up, then
`factor` and `solve` with no allocation), `minimumDegreeOrder`, and `denseCholesky` as the
oracle, in `@simengr/kernel`'s numerics. 200 random network-shaped and 200 mixed-sign matrices
agree with the dense oracle; the fill matches elimination by hand. Two departures: the random
cases are drawn by fast-check, not `testSeed`, because the kernel's tests may not import
`@simengr/verify`; and the comparison with EPANET's own order waits for step 5, which brings
the benchmark networks, and for a way to read EPANET's order. JRJune decided that way on
2026-12-18: a dev-only script in `tools/references/` builds OWA-EPANET from a pinned commit,
opens each benchmark network and records its fill, checked in like the PyChrono traces (P5-D9);
the test then holds the sparse solver's fill to EPANET's within a stated margin.

### Step 4: head-loss laws in `@simengr/equations`

- Hazen–Williams, Darcy–Weisbach (Swamee–Jain and the laminar and transitional forms EPANET
  uses) and Chezy–Manning, and minor losses, as registry entries with their units, citing
  EPANET's manual and the original sources. Claims against tabulated values.

**Progress (2026-12-18).** Built in one pull request, unreleased (no changeset, P5-D14): nine
registry entries in their textbook SI forms (`reynolds-pipe`, `darcy-weisbach`,
`laminar-friction-factor`, `hagen-poiseuille`, `colebrook-white`, `swamee-jain`,
`hazen-williams`, `chezy-manning`, `minor-loss`), as toolkit equations (unit 0); EPANET's own
forms as plain functions in `@simengr/equations/models/head-loss` (resistances, head losses
and their gradients, EPANET's friction factor with Dunlop's transition), which apply EPANET
2.2's coefficients through its unit conversions so that `pipe-network` can agree with
OWA-EPANET to rounding; ten quantities and the constant `k_HW` in the kernel. Ten claims
pass, in three classes: independent routes (EPANET's forms against the textbook ones, which
they miss by up to 0.7 % for Chezy–Manning; Swamee–Jain within 3.1 % of Colebrook–White for
4000 ≤ Re ≤ 10⁸ and ε/D ≤ 0.01; a line-by-line port of EPANET's `frictionFactor`; gradients
against finite differences), exact limits (64/Re; Dunlop's cubic meeting its neighbours in
value and slope) and reference data (the coefficients printed in the EPANET 2.2 manual's
Table 3.1 and §13.2, from the copy JRJune supplied on 2026-12-18, each within half its last
printed digit). The manual and EPANET's code disagree on Chezy–Manning (4.66 printed, 1.486;
4.634 in the code, 1.49); the functions follow the code, as JRJune decided on 2026-12-18,
with the nine entries kept in the main registry as toolkit equations (unit 0), the same day. See the package's
[README](../packages/equations/README.md#head-loss-laws). Sources are cited in each entry as
text, not in `bibliography/`, whose check accepts only entries an engine cites;
`pipe-network` adds them there. Step 4 is done.

### Step 5: `pipe-network`, EPANET stage 1

- The JSON network shape and its schema (P5-D5), with hand-built cases: one pipe between two
  reservoirs, pipes in series and in parallel, a loop, a near-zero flow and a flow reversal.
  The benchmark networks converted by the tools script (P5-D10), and, moved here from step 3,
  the sparse solver's fill on their matrices compared with EPANET's own order, read by a
  dev-only script that builds OWA-EPANET (owner, 2026-12-18).
- The solver: EPANET's global gradient algorithm (Todini and Pilati), with the sparse solver of
  step 3 and the laws of step 4. Steps as P5-D7.
- Claims: the closed-form flow for a single pipe under each head-loss law; series and parallel
  equivalents; the flow balance at every junction and the head balance round every loop, in
  the solver class (P5-D6); convergence of the solve to its tolerance; independent routes
  against OWA-EPANET through epanet-js on every hand-built and benchmark network, heads and
  flows within a stated tolerance (P5-D9). No statistical claim applies.
- **Go/no-go**, before the gallery and the review: analytic agreement, the EPANET comparison,
  a bounded solve cost measured with `pnpm cost:engine`, and a clear diagnostic when the solve
  does not converge. If it fails, the plan records why and `acoustic-line` takes the slot
  (owner's decision on 2026-12-16, ranking section 5).
- Gallery page with a network drawn from the snapshot (heads and flows per element), model card,
  review by a named outside specialist in water distribution if the owner finds one (P4-D11),
  release.

**Progress (2026-12-18): go.** `pipe-network` is built, private and unreleased (no changeset),
with seven claims passing, golden traces and the model card
([build notes](spikes/pipe-network.md)). The go/no-go passes on all four counts: analytic
agreement within 2.8×10⁻¹¹ of the head range; every head and flow of 11 cases within its stated
allowance of OWA-EPANET 2.2 (heads within 3×10⁻¹³ m on seven cases, 1.4×10⁻⁷ m worst, on Net3);
56–94 ns per pipe for a step, and 65 µs for a re-solve of Net3 after an input change; and a
`not-converged` diagnostic after 200 iterations or a singular system. The fill of the kernel's
order is within 10 % of EPANET's (Net2 +9 %, Net3 +4.7 %), which closes the part moved here from
step 3. Three departures from the plan, all accepted by JRJune on 2026-12-18 (pull request 81):

1. **The flow balance is a rounding ledger**, not a solver one as P5-D6 says: the gradient
   method keeps it exact at every iteration, and a pipe with no flow under a power law
   ($1/h' \approx 10^6$ m²/s on EPANET's `RQTOL` line) keeps its residual at rounding of the
   head-driven flows, whatever the tolerance. Bound 10⁻¹³ of
   $\sum|Q| + 2\max|H|\sum 1/h'$; the head balance stays in the solver class.
2. **EPANET is compiled, not run through epanet-js**: the build the owner agreed to for the
   fill also gives the heads and flows, at a pinned commit, with EPANET's last corrections.
   It must be compiled with `_USE_MATH_DEFINES`, or Microsoft's compiler gives EPANET a π
   rounded to 3.141592654 and moves its Darcy–Weisbach and Chezy–Manning heads by 2.6×10⁻¹⁰.
3. **The solve stops on residuals** (head balance within `tol` of the head range), not on
   EPANET's relative flow change, which a pipe with no flow cannot meet.

At release, the peer ranges in `engines/pipe-network/package.json` (`@simengr/kernel` from 0.3.0,
`@simengr/equations` from 0.1.1) must be raised to the versions that carry the contract
additions, the sparse solver and the head-loss laws (accepted with the departures).

**The gallery page and the [reviewer's guide](pipe-network-physics-review.md) are done
(2026-12-18).** The engine has a snapshot (each node's place, head and pressure head, each
pipe's flow), and the live demo draws the network from it, as it will any snapshot that holds
one ([authoring guide](engine-authoring.md), section 11). The example networks now place every
node, so the golden traces were recorded again; every observable and result in them is
unchanged, bit for bit. CI replayed the engine's browser runs leniently until the kernel's exact
maths (2026-12-28), as for step 1: its laws used `Math.pow`, whose last bit differs between
Chromium and Node.

**The solve works from a datum (2026-12-18).** The sweep for the guide found the `convergence`
claim failing at 35 of 200 random seed bases: when almost no water flows, rounding in heads of
about 80 m exceeds 10 `tol` of the tiny head range. At JRJune's request the solve now works with
heads measured from the first reservoir. The claim is unchanged; of 150,000 random networks, 86
broke it before and none does now ([build notes](spikes/pipe-network.md), section 11). The
golden traces were recorded again. Open for the owner:

1. **Two claims' tests changed with it.** `head-balance` measures heads from the datum, with the
   same tolerance. `epanet` allows each flow the network's largest rounding term, not its own
   pipe's, which loosens the flows on the bridge and Net3 to about 10⁻⁷ m³/s. Merging the pull
   request accepts both.
2. **`convergence` still fails at 1 of 200 seed bases**, for another reason: networks that lose
   tens of metres to kilometres of head through small pipes can exceed the factor 10 (13 of
   1.2 million). Recommended: leave it to the physics review (the guide's first point).

JRJune accepted the first by merging pull request 85 (2026-12-19).

**The first physics review is answered (2026-12-19).** JRJune's review (issue 86) has twelve
points and makes the release conditional on the twelfth: much wider validation of Darcy–Weisbach
and Chezy–Manning. Twelve new claims, 34 new EPANET cases, junction imbalances, a service
pressure and roughness warnings answer them; the [guide](pipe-network-physics-review.md) goes
point by point, and the [build notes](spikes/pipe-network.md), section 12, have the measurements.
The solve and its numbers did not change. `convergence` keeps its test and tolerance and now
declares the rate at which it fails, 1 run in 300, which settles the second point above if JRJune
accepts it.

**The physics review is approved (JRJune, 2026-12-19)**, with the twelve points answered and the
guide's five further questions considered resolved. That accepts the declared failure rate of
`convergence`. The [model card](../engines/pipe-network/MODEL.md) records it.

**An input checker and a continuity correction estimate (2026-12-21)**, from the [rattle
exploration](exploration-rattle.md), section 5.3 ([notes](spikes/pipe-network-input-checker.md)).
The rare `convergence` failures come from the continuity residual, mostly rounding in a nearly
still pipe's flow carried through a stiff pipe, not from the stopping rule. The engine now
estimates the head correction that residual calls for after each solve, warns
(`continuity-correction`) when it exceeds 10 `tol` of the head range, and `convergence`, an
empirical claim, now allows for both solves' estimates, with no declared failure rate (JRJune,
2026-12-21). `checkNetwork` lists the structural problems it can assess before a run. No head,
flow or golden trace changed. JRJune's review of pull request 95 asked for seven changes,
answered in the notes, with a comparison against 60-digit solutions; JRJune then approved the
restated claim and the warning (2026-12-21).

**The full verification ran again on the release candidate (2026-12-28)**, as the review asks: every
claim passes, and the package's 150 tests pass at 200 random seeds each
([release checks](spikes/phase4-release.md)). The peer ranges are raised. Left: the release, with
kernel 0.4.0 (owner, 2026-12-28; phase 4 plan, step 8).

### Step 6: `driveline`

- After step 1's admission, from `pnpm new-engine`, reusing `vibration-lab`'s claims in
  rotation. Scenes chosen by a param: a two-inertia torsional rig, an engine–clutch–gearbox–
  wheel line, and a gear pair under constant torque.
- Claims from the [Chrono exploration](exploration-chrono.md), section 2.1: the gear pair's
  `α₁ = T / (J₁ + J₂r²)`; the natural frequencies of the two- and three-inertia systems; the
  clutch lock-up time under constant torque; the energy ledger with clutch and damper
  dissipation; angular momentum where no external torque acts; convergence; PyChrono traces of
  each scene.
- Gallery, model card, review, release.

**Progress (2026-12-19).** Started at the owner's request before step 1's release: Vibration
Lab's physics review is approved and only its release waits, and this step reuses its method,
not its package. The engine, its claims and its reference are built, private, in
`engines/driveline` ([build notes](spikes/driveline.md)). Five scenes, two more than the list
above: a three-inertia rig for the three-inertia frequencies, and a clutch between two bare
shafts for the lock-up time, which has no closed form once a driveshaft spring sits behind the
clutch, as in the engine line. Gears are eliminated into rigid groups; the clutch's torque is
chosen each step at the velocity level (Stewart and Trinkle). Eight claims pass: the gear pair's
acceleration, exact; the natural frequencies of the two- and three-inertia rigs and the locked
engine line; the damped free decay of a twisted rig (Vibration Lab's free-decay claim in
rotation); the lock-up time, speeds and heat; the energy ledger; angular momentum, referred to
shaft 1 through the gears, as a second ledger; second order where the motion is smooth; and
agreement with PyChrono traces of every preset, built from Chrono's own shaft elements. A run
replays bit for bit in Python. The engine calls no `Math` function that differs between
JavaScript engines, so it should not need the leniency the other two engines have until exact
maths. Golden traces, cost, the model card and a bibliography entry (`stewart-trinkle`) are
done; JRJune checked its DOI, and `tasora-chrono`'s, against Crossref on 2026-12-20. JRJune
merged it (pull request 88), accepting the two extra scenes and the early start. A second
pull request adds the gallery page and the [reviewer's guide](driveline-physics-review.md), and
the protocol serves the engine by id. Every preset's browser run replays bit for bit in Python,
so Driveline is strict in CI's replay, the first phase 5 engine to be. JRJune chose on
2026-12-20 to review it himself, and kept the load's fixed sense. His review (issue 91,
2026-12-20) asked for changes before release: the clutch could make negative heat in a step
that reversed its slip. A third pull request answers it: the step is split where the slip
reaches zero, two claims are added (`slip-events`, `clutch-passivity`, ten in all), the
Chrono traces are recorded at the default resolution too, with the clutch's slip, torque, heat
and lock-up time, and the other nine points' notes are taken up (the guide's "Changes after the
first review"; [build notes](spikes/driveline.md), section 7). JRJune agreed (2026-12-20) to
lock-ups resolved within the step and to PSOR for Chrono's clutch scenes. He approved the physics
review on 2026-12-21, all its issues resolved. Left: the release, with
kernel 0.4.0 (owner, 2026-12-28; phase 4 plan, step 8).

### Step 7: design ADRs toward kernel 1.0 (P5-D11, P5-D12)

- Steps of varying length: the ADR with the `maxStep` design (or the owner's choice), a
  throwaway spike in `docs/spikes/` that runs a fixed-step engine and a toy event-driven engine
  through the driver, run records and the protocol, and the statement that fixed-step engines
  and hosts are unchanged.
- Coupling: the ADR deciding E9, with a sketch of the runtime's coupler and the seam ledger. If
  the owner wants proof beyond paper, a spike couples two existing engines through inputs and
  observables, without changing either.

**Done (2026-12-22).** JRJune accepted both ADRs, as revised: [ADR
0029](adr/0029-steps-of-varying-length.md) and [ADR
0030](adr/0030-coupling-engines-in-the-runtime.md). The [spike](spikes/phase5-step7.md) ran a toy
tank with a pump, a level switch and a demand pattern through the driver, run records and the
protocol, and all nine engines unchanged beside it. It also coupled Driveline and Vibration Lab
through the inputs and observables they already have. ADR 0029 keeps P5-D11's `maxStep` and follows
phase 6's four constraints (phase 6 plan, step 5). It adds `cover`, which ends a run exactly on a
time the host names. ADR 0030 keeps P5-D12 and refines one phrase: engines share an exchange
interval, not a timestep. Both were revised the same day after a review by the agent working on the
simulation framework that will use the engines: ADR 0029 now defines the time reached, and a named
stepping policy in records; ADR 0030 asks each coupling for its own evidence. Building either is
phase 6's work or later.

### Step 8: gate check and write-up

- The gate checklist below, written up in `docs/spikes/phase5.md`, with the ADRs for the
  decisions in section 2, and a note on how far ADR 0015's criteria have come and which engines
  would test the gaps still open, for the owner's decision on when to release kernel 1.0.

---

## 4. Gate checklist

- [ ] `vibration-lab` is admitted: every box of the admission criteria ticked, physics review
      signed, published with provenance.
- [ ] `pipe-network` (EPANET stage 1) is admitted, agreeing with OWA-EPANET on every named
      network in CI.
- [ ] `driveline` is admitted, agreeing with its PyChrono traces in CI.
- [ ] Structured model input, per-element results and the solver ledger class are accepted
      ADRs, released in the kernel as optional additions; the six earlier engines' golden
      traces did not move.
- [ ] Every new engine's runs replay bit for bit from Chromium in Node and in Python.
- [ ] The contract gap register lists every gap found, each closed or shown closable by
      addition; steps of varying length and coupling have accepted design ADRs.
- [ ] thermo-explore's `pnpm verify` and end-to-end tests pass on the new kernel minors.
- [ ] The engine authoring guide is out of draft, with what the three engines found.
- [ ] The README's status and package table, and the concept's migration table, contract,
      admission criteria and open decisions (E9), say what phase 5 delivered and decided.

---

## 5. Risks

| Risk                                                                   | Mitigation                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The pilot is so close to the template that it proves little            | Its value is the first full run of the admission process, not new physics: new quantities, a live input, a PyChrono reference, a gallery page, a physics review and a release. Step 1 records every gap it finds in the guide. |
| The EPANET port is larger than its stage-1 scope suggests              | Stage 1 has no tanks, pumps, valves or patterns, and the go/no-go test in step 5 decides early. `acoustic-line` is the named fallback.                                                                                         |
| A contract addition turns out to break an existing engine or host      | Every addition is optional; the six engines' golden traces and the conformance suite must pass unchanged; the run record and protocol gain fields, never change one.                                                           |
| No outside specialist is available for water distribution              | P4-D11 allows that: the independent-routes claim against OWA-EPANET carries the evidence, and the model card says no specialist reviewed it.                                                                                   |
| PyChrono is hard to install where traces are recorded                  | Traces are recorded once per Chrono version, on any machine with conda, and checked in with the script and version (P4-D11). CI never installs Chrono.                                                                         |
| New engines differ between JavaScript engines before exact maths lands | No new engine is released before kernel 0.4.0 (P5-D3); the lint rule from phase 4's step 1 covers them from then on.                                                                                                           |
| Work overlaps phase 4's last steps and phase 3's nightly runs          | Nothing in this plan changes a published engine's number. The kernel additions wait for phase 4's release, so phase 4's step 8 publishes 0.4.0 first.                                                                          |

---

## 6. Out of scope

- Every candidate in the ranking beyond P5-D1's three, including `control-loop`,
  `batch-reactor`, `heat-exchanger`, Granular Lab and Mechanism Lab.
- Engines outside physics (ADR 0025's gate opens after step 1, but no such engine is planned).
- EPANET stages 2 to 5 (extended period, valves, water quality, rules) and the published `.inp`
  reader.
- Building the coupler or steps of varying length; phase 5 decides their design only.
- Component laws no engine of this phase uses (tyres, soft soil, Hertz contact).
- Dense LU and eigensolvers in the kernel.
- Kernel 1.0 (P5-D2): it waits for engines that build the gaps this phase only designs.

---

## 7. Questions for the owner (all answered, 2026-12-17)

1. **P5-D1, which engines.** Is phase 5 `vibration-lab`, `pipe-network` stage 1 and `driveline`,
   with Granular Lab, Mechanism Lab and the rest of the ranking left for later? This also
   answers the Chrono exploration's question 1. Recommendation: yes. **Answered (2026-12-17):
   yes.**
2. **P5-D2, kernel 1.0.** Should kernel 1.0 wait for more engines than phase 5's three?
   **Answered (2026-12-17): yes.** JRJune chose to take 1.0 out of phase 5 and decide it later,
   after engines that build steps of varying length and results that do not come from
   time-stepping.
3. **P5-D3, overlap with phase 4.** May `vibration-lab` and the design work start now, with no
   new engine released before kernel 0.4.0 and every new engine on exact maths once it lands?
   Recommendation: yes. **Answered (2026-12-17): yes.**
4. **P5-D10, benchmark networks.** Are hand-built cases and public networks with their pumps
   and tanks replaced by reservoirs enough for stage 1's EPANET comparison, with the `.inp`
   reader package left for later? Recommendation: yes. **Answered (2026-12-17): yes.**
5. **P5-D12, coupling (concept E9).** Should E9 be decided now as host-side coupling in the
   runtime, through inputs and observables, with no contract change, built when two admitted
   engines need it? Recommendation: yes. **Answered (2026-12-17): yes.** E9 is decided in the
   concept; step 7 writes the ADR.
6. **P5-D13, tyre and soil laws.** Should they stay out of `@simengr/equations` until an engine
   uses them (the Chrono exploration's question 3)? Recommendation: yes. **Answered
   (2026-12-17): yes.**

The other decisions (P5-D4 to P5-D9, P5-D11, P5-D14) follow from these and are the plan's
proposal; the owner accepts or changes them with the plan.
