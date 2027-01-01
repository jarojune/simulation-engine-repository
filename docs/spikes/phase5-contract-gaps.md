# Contract gap register (phase 5, step 0)

**Status: written 2026-12-17.** The owner answered its one question the same day (section 5):
the explorations with this register meet ADR 0015's criterion 5.

Every gap between contract v2 and a candidate engine that the explorations found, in one list,
with how it closes. This is the evidence for criteria 5 and 6 of
[ADR 0015](../adr/0015-kernel-1-0-criteria.md), and the starting point for step 2 of the
[phase 5 plan](../phase-5-plan.md). It was done by reading the four explorations
([EPANET](../exploration-epanet.md), [Chrono](../exploration-chrono.md),
[utility](../exploration-utility-candidates.md), [five more](../exploration-five-candidates.md)),
the [ranking](../exploration-candidate-ranking.md)'s section 4, and the contract as it is in
`packages/kernel/src/engines` at `856e0bc`. No code was changed.

The result: eighteen gaps. None needs a breaking change, on paper. Ten close by additions in
phase 5 or already have a home in the contract. Five are kernel or tooling additions, not
contract changes. Three are only argued: steps of varying length, results that do not come from
time-stepping, and coupling that passes per-element arrays. Those three are why kernel 1.0 waits
for engines that build them (P5-D2).

---

## 1. Corrections to the phase 5 plan

Reading the contract against the plan found three slips in it. Step 2's ADRs should use the
contract's real names; this pull request corrects the plan.

| Plan said                                         | The contract has                                                                                                                                                             | So                                                                                                                                          |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `init(params, seed, model)` (P5-D5)               | `init(params: P, rng: Rng): S` (`engine.ts`). The driver seeds the generator; the engine never sees a seed.                                                                  | The addition is an optional third argument: `init(params, rng, model?)`.                                                                    |
| A manifest field `model: { schema, examples }`    | `EngineManifest.model` is already taken: a required string describing the model ("A damped harmonic oscillator, m x″ = −k x − c x′ …"). Every engine and the gallery use it. | The new field needs another name. Step 2's ADR chooses it; `structure` is one candidate. Reusing `model` would break every manifest.        |
| `tolerance: { kind: 'solver', relative }` (P5-D6) | `LedgerTolerance` is a union on `class`: `{ class: 'rounding', bound, scale? }` and `{ class: 'order', order, bound, scale? }`.                                              | The addition is a third member, `{ class: 'solver', bound, scale? }`, with `bound` relative to the engine's declared convergence tolerance. |

---

## 2. The register

**Status** is one of: **phase 5** (closed by an addition in a named step of the plan);
**exists** (the contract already has what is needed); **kernel** (an addition to the kernel's
numerics or quantity registry, not to the contract); **argued** (shown closable by addition on
paper only; an engine would prove it).

| #   | Gap                                            | Found by                            | Needed by                                                                                                                                       | How it closes                                                                                                                                                                                                                                                                                 | Status                                                 |
| --- | ---------------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| G1  | A structured model passed to `init`            | EPANET §4                           | `pipe-network`; later `mechanism-lab`, `circuit-lab`, `batch-reactor`, `detention-basin`'s curve                                                | `init(params, rng, model?)`, a new manifest field with the JSON Schema and named example models, and `restore(data, params, model?)`. Engines without it ignore the argument. Section 3.                                                                                                      | phase 5, step 2                                        |
| G2  | Per-element results in float64                 | EPANET §4                           | `pipe-network`; later `circuit-lab`, `mechanism-lab`, `beam`, `ray-tracer`                                                                      | Optional `results(state)` returning `Float64Array`s keyed by element kind, ids in the model's order (P5-D5). Snapshots stay float32 for display.                                                                                                                                              | phase 5, step 2                                        |
| G3  | A ledger bounded by a solver tolerance         | EPANET §4                           | `pipe-network`; later `mechanism-lab` (constraint drift), an implicit `batch-reactor`                                                           | A third `LedgerTolerance` member, `class: 'solver'` (P5-D6, as corrected in section 1).                                                                                                                                                                                                       | phase 5, step 2                                        |
| G4  | Quantities the registry lacks                  | Ranking §4; five more §7            | `vibration-lab`, `driveline`; later electrical and kinetics engines                                                                             | Register them in kernel minors (P5-D4). The ids `V` and `C` are volume and heat capacity, so voltage and capacitance need other ids; `keyIsQuantity: false` already lets a key differ from a quantity's id.                                                                                   | kernel, phase 5 (mechanical)                           |
| G5  | An envelope over a model, not params           | This register                       | `pipe-network` and every engine with G1                                                                                                         | `Envelope` holds ranges for params and inputs, and free-text `notes`. A model's verified range (pipe diameters, roughness, network size) needs either an optional `model` entry with ranges per schema property, or notes alone. Section 3.                                                   | phase 5, step 2                                        |
| G6  | Random models for the conformance suite        | This register                       | Every engine with G1                                                                                                                            | The suite's random runs draw params and inputs inside the envelope (`sample.ts`). With a model, it needs valid random models: from the example models only, or from a generator the engine provides in a dev-only file, as `src/cases.ts` is (P4-D12). Section 3.                             | phase 5, step 2                                        |
| G7  | A model in run records, saves and the protocol | This register                       | Every engine with G1                                                                                                                            | A `model` field in `simengr-run/1` (additions are allowed by the phase 4 plan's rule), in `SavedRun`, and in the protocol's `open` and `restore`. A large network makes large records; the gallery's link limit (100,000 characters) already sends long records to a download.                | phase 5, step 2                                        |
| G8  | A step that is an equilibrium solve            | Utility §3; P5-D7                   | `pipe-network` stage 1                                                                                                                          | No change: each step solves for the current inputs and time advances by a nominal dt. `timeUnit` (kernel 0.3.0) can label it. `pipe-network` proves the pattern.                                                                                                                              | phase 5, step 5                                        |
| G9  | Steps of varying length                        | EPANET §4; ADR 0015 criterion 4     | EPANET stages 2 and 3 (tanks, controls, patterns); event-driven engines                                                                         | An optional `maxStep(state, params)` the driver calls before each step to shorten `dt` (P5-D11). `step` keeps its signature. Step 7 writes the ADR and a spike with a toy event-driven engine; EPANET stage 2 would prove it.                                                                 | argued; ADR 0029 accepted; to build                    |
| G10 | Per-element inputs                             | EPANET §4                           | EPANET stage 2 (pump speeds, valve settings, demand multipliers); `circuit-lab` switches                                                        | Two routes, neither breaking. Actions already take numeric args (`action(state, params, rng, args)`) and run records log them, so `setValve [index, setting]` works today. Or inputs that are arrays sized by the model, an optional addition to `InputSpec`. Section 3.                      | exists (actions); arrays argued                        |
| G11 | Results that do not come from time-stepping    | Chrono §2.4; five more §5           | `beam` (statics, modes), `ray-tracer` (focal length, spot size)                                                                                 | Compute them in `init`, or in `reconfigure` when a param changes, and report them through G2's results and scalar observables; `step` either advances dynamics or does nothing. No `solve` entry point is needed if this holds. Section 3.                                                    | closed in phase 6: `beam`, `torsional-modes`           |
| G12 | Coupling engines                               | Concept E9; EPANET §3; five more §2 | EPANET water quality on `pipe-network`'s flows; `control-loop` around any engine                                                                | Decided host-side (P5-D12): a coupler in `@simengr/runtime` passes observables to inputs at a shared timestep. Scalars need nothing new. Water quality needs per-element arrays from one engine's results into another's inputs, so it depends on G2 and G10's arrays. Step 7 writes the ADR. | argued; ADR 0030 accepted (scalars; arrays in phase 6) |
| G13 | Discontinuities inside a step                  | Chrono §2.1 (clutch lock-up)        | `driveline`; later `mechanism-lab` contact, `granular-lab`                                                                                      | Inside `step`, as Particle Lab handles collisions: the engine finds the event and splits its own step. Diagnostics already have `heavy-substepping`. If an event must be visible to the host, G9 covers it.                                                                                   | exists                                                 |
| G14 | Exact elementary functions every step          | P4-D1; this register                | `vibration-lab` (`sin` of the drive), `batch-reactor` (`exp` in Arrhenius), `driveline` motor curves                                            | Phase 4's step 1: the kernel's fdlibm port, and the lint rule against `Math.sin` and its kin in engine sources.                                                                                                                                                                               | kernel (phase 4, step 1)                               |
| G15 | Sparse and dense linear algebra                | Ranking §4; five more §7            | `pipe-network` (sparse Cholesky); later `circuit-lab` and `batch-reactor` (dense LU), `beam` (eigensolver), `mechanism-lab` (constrained solve) | Kernel numerics, sized in `init`, allocation-free afterwards. Phase 5 builds the sparse Cholesky only (P5-D8).                                                                                                                                                                                | kernel, phase 5 step 3 (sparse)                        |
| G16 | A stiff integrator                             | Five more §3                        | `batch-reactor` near runaway                                                                                                                    | A Rosenbrock or implicit method in kernel numerics, which has RK4 and RK45 today. Engine-internal, so not a contract change.                                                                                                                                                                  | kernel, later                                          |
| G17 | Component laws as plain functions              | EPANET §3; Chrono §2.6              | `pipe-network` (head loss); later tyres, soil, Hertz contact, pump curves                                                                       | Entries in `@simengr/equations`, added with the first engine that uses them (P5-D13).                                                                                                                                                                                                         | phase 5, step 4 (head loss)                            |
| G18 | Domains outside physics                        | ADR 0025                            | `epidemic-spread` and others                                                                                                                    | Dimension `{}` for fractions and counts, rates per second, a domain exploration first. The contract needs nothing new; ADR 0025's gate decides when.                                                                                                                                          | exists                                                 |

Not gaps, checked: a cost that grows with model size (`CostModel.per` is free text: "per pipe
per iteration" works); drawing a network (node coordinates belong to the model, and snapshot
layouts sized by header fields, [ADR 0012](../adr/0012-snapshot-layouts.md), carry heads and
flows for display); statistical claims for new engines (ADR 0022 applies unchanged).

---

## 3. The gaps that need a design

### G1, G5, G6 and G7: a model

The model is the largest addition, and four gaps follow from it. Step 2's ADR should settle
them together:

- **Where it lives.** A run is now params, inputs, seed and, optionally, a model. Params stay
  numbers, so `clampParams`, presets and sweeps are unchanged. The model is plain JSON that the
  driver checks against the schema before `init` and never changes during a run; changing it
  means a new run, as the protocol's `open` does now.
- **Presets.** A preset names an example model by id and overrides params, as now. A sweep
  varies params over a fixed model.
- **The envelope (G5).** The simplest addition is `envelope.model`: ranges per numeric schema
  property, by JSON pointer (`/pipes/*/diameter`), plus notes for what ranges cannot say
  (network size, no zero-length pipes). `diagnostics` reports a model outside them, as it does
  for params.
- **Random models (G6).** Recommendation: the suite's random runs use the example models, with
  params and inputs random inside the envelope; an engine may add a generator of random valid
  models in a dev-only file, which the suite uses if present. Writing a generic generator from
  a JSON Schema is far more work and would still produce networks no one would build.
- **Saves and records (G7).** `save` writes state, not the model: a restore needs the same
  model, so `SavedRun` and the run record carry it, and `restore` refuses a state whose layout
  does not match the model's size, as `expectSize` does for params now.

### G9: steps of varying length

`maxStep` (P5-D11) leaves `step` and every existing engine alone. Two points the ADR must still
answer. (Step 7 answers both in [ADR 0029](../adr/0029-steps-of-varying-length.md),
2026-12-22: `advance` counts elapsed time, and a shortened step is one step.) First,
`advance(seconds)` in the driver must count the shortened steps so that time
adds up exactly; it now counts whole steps of one fixed dt and carries the remainder. Second,
golden traces and run records count steps, so a shortened step is one step. Until EPANET stage
2 builds it, this is argued.

### G10: per-element inputs

Actions with args already work, and run records log them, so stage 2 can start there. Their
cost: an action is not a declared input, so the gallery cannot draw a slider for it and a sweep
cannot vary it. If stage 2 needs either, the addition is an `InputSpec` whose value is an array
sized by the model. That touches `applyInputs`, run records and the protocol, all by addition.

### G11: results that do not come from time-stepping

The plan's pattern for `pipe-network` (G8) is the first half of the answer: an engine whose
step solves an equilibrium. Beam's statics are the same shape (a solve for the current load);
its mode shapes and frequencies are fixed by the params, so `init` or `reconfigure` computes
them once and `results` reports them. The ray tracer is the same again. What is unproven is
whether a host and the gallery can present such an engine sensibly when time means nothing,
which is why this stays argued.

---

## 4. Kinds of engine checked against the contract (ADR 0015, criterion 5)

| Kind                               | Engines here or explored                                                                                        | Checked in                          |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Continuum PDE on a grid            | Heat Grid; `tracer-channel`, `acoustic-line`, `shallow-channel`, `phase-change-slab`, `epidemic-spread`         | Phase 2; utility; five more         |
| Lumped ODE                         | Thermal Network; `vibration-lab`, `driveline`, `control-loop`, `batch-reactor`, `heat-exchanger`, `circuit-lab` | Phase 2; utility; Chrono; five more |
| Particles                          | Particle Lab, Piston Lab; `granular-lab`, `orbit-lab`, `brownian-trap`, SPH, peridynamics                       | Phase 3; utility; Chrono            |
| Monte Carlo and lattice            | Monte Carlo, Quanta Exchange                                                                                    | Phase 3                             |
| Networks with a global solve       | `pipe-network`, `circuit-lab`, water quality                                                                    | EPANET; five more                   |
| Constrained multibody              | `mechanism-lab`                                                                                                 | Chrono                              |
| Structural statics and modes       | `beam`                                                                                                          | Chrono                              |
| Geometric optics                   | `ray-tracer`                                                                                                    | Five more                           |
| Mechanistic models outside physics | `epidemic-spread`                                                                                               | Five more; ADR 0025                 |

**Not yet checked:** anything in 3D (every candidate is 0D, 1D or 2D); electromagnetic waves
(FDTD), though `acoustic-line` is the same numerics in one dimension; quantum wavefunctions
(complex state, a norm ledger); 2D continuum elasticity by finite elements, of which Beam is the
1D case; and agent-based models, which ADR 0025 would send through a domain exploration anyway.
None of these is on the ranking, and none suggests a gap beyond G1 to G12: 3D raises snapshot
size and cost, not the contract's shape.

---

## 5. Answered question

1. **Do the four explorations, with this register, meet ADR 0015's criterion 5?** The
   criterion asks for "a written exploration" surveying the kinds of engines worth
   incorporating, each checked against the contract on paper. Recommendation: yes, for the
   kinds in section 4, with the unchecked kinds named there. If the owner wants one of them
   checked before 1.0 (3D is the likeliest to matter), it can be a short exploration of its own
   later in phase 5; nothing in phase 5's engines waits on it. **Answered (JRJune,
   2026-12-17): yes.** The four explorations, with this register, are the survey criterion 5
   asks for.

Criterion 6 cannot be ticked yet, and P5-D2 already says so: G9, G11 and G12's array coupling
are argued, not proven.

---

## 6. Findings from phase 6

Added 2026-12-22, from step 0 of the [phase 6 plan](../phase-6-plan.md). No new gap; two of the
argued ones have more to them than section 3 says.

- **G9, steps of varying length: two places count steps, not time.** A sweep that runs for a `time`
  turns it into a number of fixed steps (`packages/runtime/src/sweep.ts`), and the driver's `advance`
  counts whole steps the same way. With shortened steps both would end early.
  [ADR 0029](../adr/0029-steps-of-varying-length.md), accepted the same day, makes both count elapsed
  time; phase 6's step 5 builds it.
- **G9, event times against EPANET.** EPANET moves a tank event to the nearest second, or up to 1 s
  early, and can miss the moment a fast tank empties ([references](phase6-references.md), section 3).
  An engine that puts events at their exact time needs that allowance in its comparison, not a
  change to the contract.
- **G11, results not in time.** The eigensolver that `beam` and `torsional-modes` need is built
  ([build notes](eigensolver.md)) and fits `init` and `reconfigure`: about 1 ms for a beam of 16
  elements. An engine can now declare that time means nothing to it (`steady`,
  [ADR 0031](../adr/0031-steady-engines.md), accepted), and the gallery then shows it without a play
  button. The gap stays argued until an engine reports modes through `results`.
- **G11, built (2026-12-24).** `beam` does: a host reads its static deflection, frequencies and mode
  shapes through the driver, a worker, a replayed run record and the protocol, in double precision and
  with no special case ([build notes](beam.md), section 5). Reading them from a worker took one
  addition to the runtime, `SimHost.results()`, and none to the contract. The gap closes when `torsional-modes` shows an engine without any
  motion.
- **G11, closed (2027-01-01).** `torsional-modes` has no motion at all and declares itself `steady`. The
  same four hosts read its modes, critical speeds and response, in double precision and with no special
  case, and nothing was added to the contract or the runtime ([build notes](torsional-modes.md),
  section 5).
