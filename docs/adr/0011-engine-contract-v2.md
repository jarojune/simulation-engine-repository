# ADR 0011: Engine contract v2 extends v1 with a manifest of plain data

- **Status:** accepted by the owner on 2026-12-11 (P2-D2 and P2-D4). Amended in phase 3, step 1
  (2026-12-13): the owner accepted the change to standard errors with the phase 3 plan, and
  the five additions on 2026-12-13 (see the phase 3, step 1 amendment). The owner accepted
  the amendment for step 5's second part (`nanWhen`) on 2026-12-14, the ledger `note`
  on 2026-12-14 (see the amendment after the physics review), and a measure's `unit` on
  2026-12-14 (see the amendment for the gallery). Amended by
  [ADR 0027](0027-model-input-and-results.md) (structured model input, per-element results) and
  [ADR 0028](0028-solver-ledger-class.md) (the `solver` ledger class), both accepted on
  2026-12-18, and by [ADR 0029](0029-steps-of-varying-length.md) (`maxStep`, and any shorter `dt`)
  and [ADR 0031](0031-steady-engines.md) (`steady`), both accepted on 2026-12-22,
  and by [ADR 0034](0034-restorable-state.md) (`save` and `restore`), accepted on 2026-12-17.
- **Date:** 2026-12-11
- **Implements:** [phase 2 plan](../phase-2-plan.md), step 1

## Context

thermo-explore's engines implement contract v1 (`Engine<P, S, O>`): pure functions to
initialise, step, observe and snapshot, which the site's driver, worker and views run.
Pluggable engines also need declarations a host can rely on without reading the code: what
each observable measures, which numbers can change between steps, what is conserved and how
closely, how the snapshot buffer is laid out, where the claims were verified, what a step
costs and where the physics comes from ([concept](../concept.md#engine-contract-v2)).

## Decision

- `EngineV2<P, I, S, O>` **extends** v1's `Engine<P, S, O>`, and the kernel keeps the v1 type
  unchanged (P2-D2). A v2 engine is a valid v1 engine, so hosts written for v1 run it as
  they are, and an engine moves to v2 by additions only: a `manifest`, `applyInputs` and
  `diagnostics`.
- The **manifest** is plain data: strings, numbers, arrays and objects, no functions. It can be
  written to JSON, rendered by the gallery, and read by hosts in other languages. It holds
  `id`, `version`, `contract: '2'`, `model`, `observables`, `inputs`, `ledgers`, `snapshot`
  ([ADR 0012](0012-snapshot-layouts.md)), `envelope`, `cost` and `references`.
- Every observable, input and quantity-like snapshot field says what it **measures**: a
  quantity id from the registry, or a dimension for an engine-specific number (`{}` for
  counts and modes). Observables keep their v1 kinds: `instant`, `interval` (from `measure`)
  and `cumulative`, which must agree with v1's `Engine.cumulative`.
- **Standard errors** are paired numbers (P2-D4, concept E8): an observable declared with
  `se: true` comes with `<key>.se` in the same output and unit, so `measure` stays
  allocation-free.
- `applyInputs(state, inputs, params)` gets the run's params as well as the inputs, because an
  input can change derived state that also depends on params (Heat Grid rebuilds its
  conductances from `hconv` and the geometry). Where an input has the same key as a param
  (P2-D3), the input wins. An input that mirrors a param says so with `param`, so the
  conformance suite knows which pairs to compare.
- A **ledger** names the observable holding its residual (total now − total at the start −
  tallied flows), the cumulative flows, and a tolerance: `rounding`, or `order` (shrinks as
  dtᵒʳᵈᵉʳ), with a bound at the engine's own timestep, absolute or relative to a `scale`
  observable. Engines already report residuals (`balance`, `entropyBalance`, `dU`), so this
  needs no new observables, and so no change to their golden traces.
- The **envelope** gives ranges or values per param and input, plus notes for conditions that
  are not ranges. `envelopeDiagnostics` turns a run outside it into `out-of-envelope` warnings.
- `checkManifest(engine)` checks a manifest against itself and against the engine's v1
  members without running it. The conformance suite (step 2) runs it first, then checks the
  declarations against behaviour.

## Consequences

- Moving Heat Grid and Thermal Network (step 4) adds fields and functions and changes no
  existing line, so the golden traces from step 0 still apply.
- The kernel's public API grows by the v2 types, `isEngineV2`, `defaultInputs`,
  `clampInputs`, `envelopeDiagnostics`, `checkManifest` and the snapshot decoder. None of it
  changes v1 behaviour.
- The types are not published until step 6 (kernel 0.2.0). Steps 2 and 4 use them on the
  conformance suite and on real engines first, and may still adjust them.
- The concept's sketch of `EngineV2` had `applyInputs(state, inputs)`; the params argument is
  the one deliberate difference.

## Amendment: step 4 (2026-12-11)

Moving the two engines onto v2 changed three things above. The owner accepted them as they
are on the step 4 pull request, on 2026-12-11.

- **Presets in the manifest.** The manifest gains an optional `presets` field: named param
  overrides, each with an id, a label and a description. The phase 2 gate asks for gallery
  pages built from the manifest "with at least two presets", so the presets belong in the
  data the gallery reads, rather than in a separate `presets/` folder as the plan first
  said. `checkManifest` rejects:
  - duplicate ids, and ids that are not lower-case words joined by hyphens;
  - empty labels;
  - unknown params;
  - values a param would clamp or round.

  The conformance suite runs each preset by default.

- **Some existing lines changed.** The prediction under Consequences did not hold for two
  changes. Both leave every golden trace from step 0 bit-identical, which the conformance
  suite checks.
  - **Thermal Network's `step` allocated about 1.25 KB per call**, which contract v1 already
    forbids. Its RK4 stage views are now made once in `init`. Its `[i, j]` contact pairs are
    read by index, because destructuring an array allocates an iterator.
  - **Heat Grid's state records the convection coefficient in effect** (`hconv`). The edge
    conductances are built from it, and `reconfigure` sets it. Without it, painting after
    an `hconv` input would rebuild the grid from the param and silently drop the input.
- **Some ledger bounds are absolute.** Heat Grid's and Thermal Network's energy ledgers have
  an absolute bound (J/m and J), measured over the envelope. They have no observable for the
  total energy to scale by, and adding one would change the golden traces, which hash every
  observable. The tight relative figures are stated by claims instead.

## Amendment: phase 3, step 1 (2026-12-13)

Checking the contract against the four stochastic engines
([review](../spikes/phase3-contract-review.md)) changed one meaning and added five things, in
kernel 0.3.0. The change of meaning is P3-D3, which the owner accepted with the
[phase 3 plan](../phase-3-plan.md) on 2026-12-12. The owner accepted the five additions as
they are on 2026-12-13. They are optional, so Heat Grid and Thermal Network need no change.

- **Standard errors come from the host** (P3-D3, replacing the bullet on standard errors
  above). An observable declared `se: true` has averages that carry a block-averaged
  standard error, `<key>.se`, as a separate number in the same unit. The host's estimator
  (`Estimator` in `@simengr/runtime`) computes it from the time series. `observe` and
  `measure` return values only, because one observation or one interval has no standard
  error. `checkManifest` rejects `se` on a cumulative observable, and the conformance suite
  flags a `.se` key returned by the engine.
- **`relevantWhen` on an observable**: the observable exists only while a param has one of
  the listed values. Particle Lab's wall pressure needs walls.
- **`keyIsQuantity: false` on an observable**: the key only shares an id with a registry
  quantity (Monte Carlo's `m` is magnetisation per spin, not the particle mass), so hosts do
  not match it to equations by key and `checkManifest` does not require that quantity's
  dimension.
- **`timeUnit` in the manifest**: what the timestep and `t` count when that is not seconds,
  such as a Monte Carlo sweep or a hop attempt.
- **`applyInputs` is idempotent**: applying the values already in effect changes nothing, bit
  for bit, so a host may call it before every step.
- **`snapshot` may reset render-only buffers**, such as the wall hits since the last snapshot,
  but must not change anything `step`, `observe` or `measure` computes.

## Amendment: phase 3, step 5 (2026-12-13)

Monte Carlo and Quanta Exchange are on contract v2 as the step 1 review planned: Monte Carlo
with the inputs `kT` and `h`, `timeUnit: 'sweep'` and `keyIsQuantity: false` on `t` and `m`;
Quanta Exchange with the inputs `contact` and `eps`, `timeUnit: 'hop attempt'`, and a snapshot
of two consecutive arrays. The conformance suite confirmed each input against `reconfigure`.
Two things differ from the review:

- **Monte Carlo recounts its energy only when J or h changes.** A change of temperature leaves
  the energy as it is, so changing `kT` and back is bit-for-bit neutral, and re-applying the
  inputs in effect costs nothing. A change of `h` or `model` still recounts, and the suite
  allows that to undo only up to rounding ([ADR 0013](0013-conformance-suite.md), phase 3
  step 5).
- **Quanta Exchange has no `diagnostics`:** it has no envelope ranges, no ledger and no
  substeps, so it has nothing to report. The member is optional.

## Amendment: phase 3, step 5, second part (2026-12-13)

**Accepted by the owner on 2026-12-14.** Particle Lab and Piston Lab are on contract v2.
Particle Lab has no inputs, as the step 1 review found: its timestep depends on every param it
applies in place. Piston Lab has the inputs `H`, `u` and `Td`, and its `diagnostics` reads
the inputs in effect back from the state, so a target height set through `applyInputs` is
checked against the envelope too. One addition to the manifest, in kernel 0.3.0:

- **`nanWhen` on an observable:** a sentence saying when the observable is undefined, and so
  NaN. Piston Lab's chamber temperatures `TL` and `TR` have no value while their chamber is
  empty, and the partition's temperature `Tp` none while no conducting partition stands.
  thermo-explore returned NaN for them, and the golden traces record it, so returning 0 or
  dropping the key would break the traces and mislead a host. The conformance suite allows
  NaN only for an observable that declares `nanWhen` (never Infinity), and `checkManifest`
  rejects an empty one. `relevantWhen` does not fit: these depend on the state, not on a
  param.

## Amendment: a note on a ledger, after the physics review (2026-12-14)

**Accepted by the owner on 2026-12-14** (comment on PR #39). One addition to the manifest, in
kernel 0.3.0:

- **`note` on a ledger:** a sentence qualifying the ledger's tolerance, which a host should
  show with it. The physics review of Particle Lab found that its energy ledger is second
  order only with the purely repulsive WCA disks: with Lennard-Jones attraction the force jumps
  at the cutoff, and only the bound holds. The tolerance has no per-mode order, and the
  qualification sat in `envelope.notes`, where nothing tied it to the ledger. The note keeps
  it with the ledger in the manifest itself, and the gallery shows it in the ledger's row.
  `checkManifest` rejects an empty one. The tolerance keeps one class and order, the strictest
  claim that holds somewhere in the envelope; the note says where it does not.

## Amendment: a unit for a number declared by dimension, for the gallery (2026-12-14)

**Accepted by the owner on 2026-12-14** (in chat, choosing option 2 of the open question in
the phase 3 plan, step 7). One addition to the manifest, in kernel 0.3.0:

- **`unit` on a measure declared by dimension:** the name of its SI unit, such as `'J'`,
  `'W/m'` or `'N·s'`. A dimension alone cannot name its unit: Heat Grid's heat per metre of
  depth, J/m, has the dimension of a force, N. So the gallery showed such numbers in base
  units (m²·kg·s⁻² for Thermal Network's `dU`). The value stays SI; the unit only names it.
  `checkManifest` requires a unit the kernel can parse, of the declared dimension, with no
  scale or offset (J, not kJ). A measure tied to a registry quantity takes the quantity's unit
  and may not declare one. The alternative, declaring a registry quantity such as `E` instead,
  would have blurred what a quantity id means: an energy residual is not an energy of anything.
