# Contract v2 against the stochastic engines (phase 3, step 1)

Before kernel 0.3.0, every part of contract v2 was checked against Particle Lab, Piston Lab,
Quanta Exchange and Monte Carlo as they are in thermo-explore at `4dedd6c`
([phase 3 plan](../phase-3-plan.md), step 1). This is the review the phase 2 risks table
promised. It was done by reading each engine's `observe`, `measure`, `snapshot`, `timestep`,
`reconfigure` and actions, and by checking every observable key against the kernel's quantity
registry. No engine was changed.

The result: five additions to the contract, all optional, and one change of meaning that
the owner accepted with the plan (P3-D3). Six findings are for later steps.

## What changes in kernel 0.3.0

| Change                                    | Why                                                                                                                                                                                                                                                                                                                                                                |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `se: true` means the host's estimator     | P3-D3. One `observe` or `measure` has no standard error: Particle Lab's `measure` sees one interval of wall impulse. The estimator computes `<key>.se` from the time series. `checkManifest` now rejects `se` on a cumulative observable, which is never averaged. The conformance suite flags a `.se` key from the engine, saying why.                            |
| `ObservableSpec.relevantWhen`             | Particle Lab's `measure` returns the wall pressure `P2wall` only when there are walls. With periodic boundaries it is absent, and the conformance suite would report it missing. Same shape as `ParamSpec.relevantWhen`: a param and its values. `checkManifest` checks that the param exists and the values are in its range.                                     |
| `ObservableSpec.keyIsQuantity: false`     | Monte Carlo's `m` is magnetisation per spin, and the registry's `m` is the particle mass. `checkManifest` requires a key that names a quantity to have its dimension, so the manifest could not be written truthfully. Renaming the key would change the golden traces and thermo-explore's views. Also for `t` below.                                             |
| `EngineManifest.timeUnit`                 | Monte Carlo's timestep is one sweep, and Quanta Exchange's one hop attempt, both returned as 1. Their `t` counts those, not seconds. A host's `advance(n)` means n of them, and the gallery must not label them seconds.                                                                                                                                           |
| `applyInputs` must be idempotent (doc)    | A host may call it before every step. Monte Carlo's `setConditions` recomputes the energy from scratch: called again with the same values after 200 sweeps in a field, it changed the energy's last bits in 15 of 15 runs. So applying the values already in effect must change nothing, as Heat Grid's `applyInputs` already ensures by comparing with the state. |
| `snapshot` may reset render buffers (doc) | Both gases hand over the wall hits since the last snapshot and then forget them (`hitCount = 0`). The buffer is used only for drawing, so this is harmless, but v1 never said a snapshot may change state. Now it says what may change: buffers kept only for rendering, never anything `step`, `observe` or `measure` computes.                                   |

## Engine by engine

### Observables

All four engines return the same set of keys from `observe` in every golden trace, so only
`measure` needs `relevantWhen`.

| Engine          | Keys | Keys that name a registry quantity                       | Needs                                                                                             |
| --------------- | ---: | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Particle Lab    |   25 | t, N, T, A, m, d, Ek, E, v2, vx2, Q, msd; P2 (`measure`) | All mean those quantities, in SI. `P2wall` needs `relevantWhen`.                                  |
| Piston Lab      |   24 | t, N, T, A, E, Q, W, bits; P2 (`measure`)                | All mean those quantities, in SI.                                                                 |
| Quanta Exchange |   15 | t, S                                                     | `t` counts hop attempts: `keyIsQuantity: false` and `timeUnit`.                                   |
| Monte Carlo     |    8 | t, m                                                     | `m` is magnetisation per spin, `t` counts sweeps: `keyIsQuantity: false` on both, and `timeUnit`. |

Several observables echo a setting (`walls`, `attraction`, `partition`, `mode`) or count
something (`passes`, `NL`); they declare `dimension: {}`, as Heat Grid's do.

### Snapshots

Every buffer fits ADR 0012's layouts as they are:

- **Particle Lab.** 10 header fields (box size, particle count, mean kinetic energy, walls,
  diameter, mass, hit count, wall temperature, gravity, attraction), then `particles` with
  count `n` and fields x, y, vx, vy, then `hits` with count `hits` and three fields.
- **Piston Lab.** 12 header fields, then `particles` (count `n`, fields x, y, two scaled
  velocities and the species), then `hits` as above.
- **Quanta Exchange.** 8 header fields, then the quanta on each oscillator. The count is
  NA + NB, which is not a product of header fields, but the buffer is two consecutive
  arrays, `nA` (count `NA`) and `nB` (count `NB`). In urn mode `NA` holds the balls and `NB`
  is 0, so `nB` is empty. A kernel test now decodes exactly this case.
- **Monte Carlo.** 8 header fields, then the spins with count `L × L`: a grid, so the gallery's
  generic picture (P3-D11) can draw it as it draws Heat Grid's field.

The gases' snapshots are in **reduced units**: lengths in particle diameters σ, and Piston
Lab's velocities scaled by √m so colour shows energy. The layout declares no quantity for
those fields, which ADR 0012 allows, and says so in each field's description.
thermo-explore's decoders, which its views use, stay as thin wrappers, as in phase 2.

### Inputs

P2-D3's rule makes an input of a param that `reconfigure` applies in place and that leaves the
timestep unchanged.

| Engine          | Applied in place                  | Timestep depends on                         | Inputs                                  |
| --------------- | --------------------------------- | ------------------------------------------- | --------------------------------------- |
| Particle Lab    | walls, Tw, attraction, g, m, L, T | T, Tw (thermal walls), g, m, L, d, walls    | none, like Thermal Network              |
| Piston Lab      | H, u, walls, Tw, Td               | T, T2, Tw (thermal walls), m, mB, partition | H (piston height), u (piston speed), Td |
| Quanta Exchange | contact, eps                      | nothing (1)                                 | contact, eps                            |
| Monte Carlo     | model, kT, h                      | nothing (1)                                 | kT, h; model is discrete and changes J  |

Particle Lab's T and L are not inputs even where the timestep would allow it: changing them
rescales the velocities or positions once, so applying them before every step would be a
thermostat, not the same run. Step 5 confirms each choice with the conformance suite's
`applyInputs` ≡ `reconfigure` check.

### Ledgers

| Engine          | Conserved total                                           | Residual observable today                                 | Ledger                                                                   |
| --------------- | --------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------ |
| Piston Lab      | E_gas + E_partition, changed by Q + W                     | `ledger` = ΔE − Q − W                                     | Energy, class `order` (velocity Verlet), flows Q and W                   |
| Particle Lab    | E, changed by the heat Q from thermal walls               | none                                                      | Needs a residual observable, which changes the golden traces (finding 1) |
| Quanta Exchange | the quanta, q_A + q_B = q                                 | `qB` is computed as q − q_A, so it closes by construction | No ledger: a claim checks that the oscillators' quanta add up to q       |
| Monte Carlo     | none: the canonical ensemble exchanges energy with a bath | —                                                         | No ledger: a claim checks the running energy against a fresh count       |

Piston Lab's demon ("the gas loses entropy, but less than the records cost to erase") is an
inequality, not a balance, so it is a claim, as Heat Grid's entropy production is.

### Everything else

Envelopes, cost (per particle × step, per hop attempt, per spin × sweep), references, presets
and diagnostics need nothing new. The envelope will matter for the gases' tolerances, which
the seed sweep showed are tight.

## Findings for later steps

1. **New observables and golden traces.** Golden traces hash every observable, so adding one,
   such as a ledger residual for Particle Lab, changes every trace. Heat Grid and Thermal
   Network never needed one. Step 2 should let `compareGolden` check the observables recorded
   at the baseline (the keys of each trace's `final`), so a moved engine may add observables
   while every recorded one stays bit-identical. Otherwise Particle Lab has no energy ledger
   in its manifest, and its first-law test stays a claim.
2. **`measure` across a param change.** Particle Lab's `measure` drops `P2wall` when the walls
   changed between the two observations. The driver already marks such frames as not
   comparable (`paramsVersion`), so the conformance suite should not call `measure` across a
   param change. Step 2.
3. **`relevantWhen` in the conformance suite.** A declared observable must be present when its
   param has one of the values, and absent otherwise. Step 2.
4. **Idempotent `applyInputs`.** The conformance suite should check that applying the inputs in
   effect before every step gives the same trace as not applying them. Step 2.
5. **Snapshots do not change the run.** The conformance suite should check that taking a
   snapshot between steps leaves every observable bit-identical. Step 2.
6. **Labels for `timeUnit`.** The gallery's datasheet and live demo should show sweeps and hop
   attempts, not seconds. Step 7.
