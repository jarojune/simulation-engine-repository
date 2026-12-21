# Exploration: one ranked list of candidate engines

- **Status:** exploration, not a plan. The owner answered its three questions on 2026-12-16
  (section 6): equal weights stand, `vibration-lab` and `driveline` are two packages, and
  `pipe-network` starts alongside the pilot. Five more candidates were added the same day from
  [their own exploration](exploration-five-candidates.md); those decisions stand. Epidemic
  spread is ranked since ADR 0025 (accepted 2026-12-16) widened the scope.
- **Date:** 2026-12-16; four rows added on 2026-12-21 from the
  [Driveline roadmap](exploration-driveline-roadmap.md), whose two questions the owner answered
  the same day, as recommended.
- **Combines:** [utility candidates](exploration-utility-candidates.md) (PR #58, merged
  2026-12-16), [Project Chrono](exploration-chrono.md) (2026-12-15, added with this document)
  [EPANET](exploration-epanet.md) (2026-12-12, owner's answers in its section 8) and
  [five more candidates](exploration-five-candidates.md) (2026-12-16).

The explorations each rank engines by their own measures, and several of them name the same
engine. This document puts every candidate on one scale, merges the duplicates and says where
the explorations agree. It adds no research of its own: every claim and reference below comes
from one of the four, which hold the detail and the sources.

**Recommendation:** start phase 5 with `vibration-lab` as the admission pilot and `driveline`
straight after it. Run `pipe-network` (EPANET stage 1) alongside them, because the owner has
already chosen to port EPANET and its structured network input should be designed before the
kernel reaches 1.0. Pair `heat-exchanger` with an outside application once the pilot is through.

---

## 1. Ranking criteria

Each candidate's first release is scored from 1 to 3 on five criteria, from what the source
exploration says about it. The criteria are the union of the three explorations' own: the
utility write-up's catalogue, verification, usefulness and effort; Chrono's methodology fit and
contract change; EPANET's contract gaps.

| Criterion                  | 3                                                                                        | 2                                                                                   | 1                                                                                |
| -------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **V** Verification         | Two or more exact or analytic claims, a ledger and an independent reference              | A ledger and a reference, but few exact claims, or claims close to restating inputs | Mainly convergence or reference data; accuracy claims are weak                   |
| **C** Contract fit         | Contract v2 as it is                                                                     | An optional addition already proposed: structured model input, per-element results  | A change to how `step` works (steps of varying length), a new entry point, or E9 |
| **E** Effort (3 = least)   | Small state, explicit step, close to an engine here                                      | A new solver of moderate size                                                       | A large solver (sparse, constrained, Riemann) or several stages                  |
| **N** New to the catalogue | A class of physics no engine here has (waves, contact and friction, networks, joints)    | New physics with a close neighbour here                                             | Mostly covered by existing engines                                               |
| **U** Usefulness           | Supports a named decision in end-use software, or live inputs in games and control loops | Teaching, the gallery and notebooks                                                 | Mainly exercises the repository's own machinery                                  |

The total is the plain sum, out of 15. Equal ties are broken by V, then E, then U; candidates
still level share a rank. The scores are judgements, not measurements: no candidate has a
measured cost, an agreed tolerance or a confirmed reviewer yet.

**Sensitivity.** Doubling the weight of V and U leaves the top four unchanged. `heat-exchanger`,
`detention-basin` and `circuit-lab` then come next, and `pipe-network` rises to tie with
`tracer-channel` and four others just below them; `water-quality` rises to tie with tier 3.

## 2. The composite ranking

Sources: **U** utility candidates, **Ch** Chrono, **Ep** EPANET, **F** five more candidates,
**D** [the Driveline roadmap](exploration-driveline-roadmap.md).
Tiers group equal totals.

| Rank | Candidate (first release)                                       | Sources | V   | C   | E   | N   | U   | Total | Nearest engine here |
| ---- | --------------------------------------------------------------- | ------- | --- | --- | --- | --- | --- | ----- | ------------------- |
|      | **Tier 1**                                                      |         |     |     |     |     |     |       |                     |
| 1=   | `vibration-lab`: one driven mass–spring–damper, live force      | U       | 3   | 3   | 3   | 2   | 3   | 14    | —                   |
| 1=   | `control-loop`: a physical plant under discrete PID control     | F       | 3   | 3   | 3   | 2   | 3   | 14    | `vibration-lab`     |
| 3=   | `driveline`: shafts, gears, torsion springs, clutch             | Ch      | 3   | 3   | 2   | 3   | 3   | 14    | Thermal Network     |
| 3=   | `batch-reactor`: well-mixed reactor, Arrhenius kinetics, heat   | F       | 3   | 3   | 2   | 3   | 3   | 14    | Thermal Network     |
|      | **Tier 2**                                                      |         |     |     |     |     |     |       |                     |
| 5    | `detention-basin`: one basin, stage–storage curve, outlet       | U       | 3   | 2   | 3   | 2   | 3   | 13    | —                   |
| 6=   | `tracer-channel`: 1D advection–diffusion at set velocity        | U       | 3   | 3   | 3   | 2   | 2   | 13    | Heat Grid           |
| 6=   | `epidemic-spread`: SIR reaction–diffusion on a grid             | F       | 3   | 3   | 3   | 2   | 2   | 13    | Heat Grid           |
| 8=   | `heat-exchanger`: two counterflow streams with wall storage     | U       | 3   | 3   | 2   | 2   | 3   | 13    | Thermal Network     |
| 8=   | `circuit-lab`: linear R, L, C, sources, ideal op-amp (MNA)      | F       | 3   | 2   | 2   | 3   | 3   | 13    | Thermal Network     |
| 10=  | `acoustic-line`: 1D linear pressure waves in a duct             | U       | 3   | 3   | 2   | 3   | 2   | 13    | —                   |
| 10=  | `granular-lab`: 2D soft-sphere DEM with friction                | Ch      | 3   | 3   | 2   | 3   | 2   | 13    | Particle Lab        |
| 12   | `drive-cycle-energy`: road load over set speed and grade        | U       | 2   | 3   | 3   | 2   | 3   | 13    | —                   |
|      | **Tier 3**                                                      |         |     |     |     |     |     |       |                     |
| 13   | `ray-tracer`: 2D geometric optics, lenses and mirrors           | F       | 3   | 1   | 3   | 3   | 2   | 12    | —                   |
| 14=  | `phase-change-slab`: 1D melting and freezing by conduction      | U       | 3   | 3   | 2   | 2   | 2   | 12    | Heat Grid           |
| 14=  | `orbit-lab`: planar two-body gravity                            | U       | 3   | 3   | 2   | 2   | 2   | 12    | Particle Lab        |
| 16   | `pipe-network`: steady hydraulics, pipes, junctions, reservoirs | U, Ep   | 3   | 2   | 1   | 3   | 3   | 12    | —                   |
| 17=  | `mechanism-lab`: planar bodies, revolute and prismatic joints   | Ch      | 3   | 3   | 1   | 3   | 2   | 12    | —                   |
| 17=  | `shallow-channel`: flat-bed, wet 1D shallow water               | U       | 3   | 3   | 1   | 3   | 2   | 12    | —                   |
| 19=  | `moist-air-zone`: one well-mixed zone, heat and moisture        | U       | 2   | 3   | 2   | 2   | 3   | 12    | Thermal Network     |
| 19=  | `hot-water-storage`: stratified tank with draws and heater      | U       | 2   | 3   | 2   | 2   | 3   | 12    | Thermal Network     |
| 19=  | `vehicle-launch`: driveline, tyre slip, vehicle mass, brake     | D       | 2   | 3   | 2   | 2   | 3   | 12    | `driveline`         |
|      | **Tier 4**                                                      |         |     |     |     |     |     |       |                     |
| 22=  | `water-quality`: age, trace, one species, on given flows        | Ep      | 3   | 1   | 2   | 2   | 3   | 11    | —                   |
| 22=  | `torsional-modes`: shaft-line modes and resonance screening     | D       | 3   | 1   | 2   | 2   | 3   | 11    | `driveline`         |
| 24   | `beam`: Euler–Bernoulli beam, dynamics, statics and modes       | Ch      | 3   | 1   | 2   | 3   | 2   | 11    | Heat Grid (1D)      |
| 25   | Peridynamics fracture (2D, bond-based)                          | Ch      | 2   | 3   | 1   | 3   | 2   | 11    | Particle Lab        |
| 26   | `brownian-trap`: overdamped particles, free or trapped          | U       | 3   | 3   | 2   | 1   | 1   | 10    | Monte Carlo         |
| 27=  | `pipe-network` extended period: tanks, pumps, valves, controls  | U, Ep   | 3   | 1   | 1   | 2   | 3   | 10    | `pipe-network`      |
| 27=  | `driveline` stage 2: brake, maps, topology, clutches, shifts    | D       | 3   | 2   | 1   | 1   | 3   | 10    | `driveline`         |
| 29   | `e-powertrain`: motor map, battery, heat, regeneration          | D       | 2   | 2   | 1   | 2   | 3   | 10    | `driveline`         |
| 30   | SPH fluid (2D, weakly compressible)                             | Ch      | 1   | 3   | 1   | 3   | 2   | 10    | —                   |

Why some scores are what they are:

- **`pipe-network` ranks 16th** on effort (a sparse global solve) and on the network input it
  needs. Its rank does not undo the owner's decision of 2026-12-12 to port EPANET; it says the
  port costs more than the small engines above it, and that it is the right test case for the
  contract additions in [EPANET section 4](exploration-epanet.md).
- **`detention-basin` scores C = 2** for its stage–storage curve. A first release with a
  prismatic basin set by params would need no contract change and score 14.
- **`drive-cycle-energy` scores V = 2** because its constant-speed and elevation claims are
  close to restating the road-load equation; the FASTSim comparison carries most of the
  evidence.
- **`water-quality` and `beam` score C = 1.** Water quality needs flows over time from another
  engine or a file, which is coupling (concept E9, open until phase 5). Beam's statics and modes
  are not time-stepping results and need a `solve` or modes computed in `init`, and the kernel
  would need a small symmetric eigensolver.
- **SPH scores V = 1** because SPH converges slowly, so its accuracy claims are weak.
- **`control-loop` ties with `vibration-lab`** on every criterion. It closes a loop around a
  plant like the pilot's, so it follows it; the pilot decision stands.
- **`circuit-lab` scores C = 2** because the uses scored under U need circuits a host
  describes. **`ray-tracer` scores C = 1** for the same reason as Beam: its useful results come
  from one trace, not from time-stepping.
- **The Driveline roadmap's rows** (source D) are scored in
  [their own exploration](exploration-driveline-roadmap.md). `driveline` stage 2 is a minor
  release of the existing engine, ranked like `pipe-network`'s extended period. `e-powertrain`
  is ranked for comparison; that exploration recommends host-side coupling of smaller engines
  instead of one engine.
- **`epidemic-spread` is ranked but gated.** It is the first candidate outside physics.
  [ADR 0025](adr/0025-scope-beyond-physics.md), accepted on 2026-12-16, admits mechanistic
  models beyond physics, but only once `vibration-lab` has been admitted and the domain has its
  own contract exploration.

## 3. Duplicates and overlaps

| Candidates                                                 | Relation                                                                                                                                                                                                                                                                                    | In the ranking                           |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `pipe-network` (U #2) and EPANET stage 1                   | The same engine. The two scopes agree: steady-state, full pipes, reservoirs, no pumps, tanks or valves. EPANET adds the owner's choices (a TypeScript port, a JSON network shape, the WebAssembly build as a dev-only reference); utility adds one head-loss law first and a go/no-go test. | One row, rank 11                         |
| U's pump and storage extension and EPANET stages 2 and 3   | The same work: extended-period hydraulics with tanks, pumps and controls, then valves. Needs steps of varying length.                                                                                                                                                                       | One row, rank 20                         |
| `vibration-lab` and `driveline`                            | The same physics in translation and in rotation: a two-inertia torsional rig is a two-mass spring–damper. Claims and code shape carry over. They differ in quantities (N and kg against N·m and kg·m²), which manifests tie keys to, and `driveline` adds gears and a clutch.               | Two rows; question 2                     |
| `tracer-channel` and EPANET water quality                  | Both carry a tracer, by different methods: Eulerian with diffusion in one channel, against Lagrangian segments with no diffusion across a network.                                                                                                                                          | Two rows                                 |
| `shallow-channel` and SPH                                  | Both can run a dam break. The shallow-water Riemann solution gives `shallow-channel` far stronger claims.                                                                                                                                                                                   | Two rows                                 |
| `granular-lab`, `orbit-lab`, peridynamics, `brownian-trap` | All build on Particle Lab's infrastructure (neighbour lists, snapshot layout, seeded ensembles).                                                                                                                                                                                            | Separate rows; effort reflects the reuse |
| Cold-chain holdover (U, end-use #6)                        | An application of Thermal Network first, an engine only if phase-change coolant changes the decision.                                                                                                                                                                                       | Not ranked                               |
| `control-loop` (F) and `vibration-lab`, Thermal Network    | The plants a controller acts on. A controller in the runtime that wraps any engine is coupling (E9); the five-candidate exploration recommends a standalone engine first.                                                                                                                   | Separate rows                            |
| `circuit-lab` (F), Thermal Network and `pipe-network`      | Thermal Network is an RC circuit in thermal units; Kirchhoff's current law is the junction flow balance. They could share the network input design.                                                                                                                                         | Separate rows                            |
| `epidemic-spread` (F), Heat Grid and `tracer-channel`      | The same reaction–diffusion numerics in another domain.                                                                                                                                                                                                                                     | Separate rows; ADR 0025's gate           |
| `battery-equivalent-circuit` (U watchlist)                 | Needs a scope decision and measured cell data before any claim about real hardware.                                                                                                                                                                                                         | Not ranked                               |

## 4. What several candidates share

- **Structured model input.** `pipe-network`, `water-quality`, a host-described
  `mechanism-lab`, `detention-basin`'s stage–storage curve, `circuit-lab`'s netlist and a
  host-supplied reaction scheme for `batch-reactor` all need a model passed to `init`
  as JSON with a schema. Designing it once, with EPANET as the test case and Mechanism Lab as the
  second, before kernel 1.0 ([ADR 0015](adr/0015-kernel-1-0-criteria.md)) lets it arrive as an
  addition rather than a breaking change.
- **Reference implementations (P4-D11).** Each candidate outside the owner's field needs an
  independent-routes claim against an established reference, in CI. The explorations name one
  for every ranked candidate: OWA-EPANET through epanet-js; PyChrono traces recorded and checked
  in (Chrono's question 2, decided by the owner on 2026-12-17); and Modelica, Clawpack, FiPy, REBOUND, OpenMM, EnergyPlus,
  EPA SWMM and FASTSim in the utility write-up; python-control, Cantera, ngspice and rayoptics
  in the five-candidate exploration.
- **Linear algebra in the kernel.** `circuit-lab` and `batch-reactor` need a small dense LU,
  `pipe-network` a sparse Cholesky, `beam` a symmetric eigensolver and `mechanism-lab` a
  constrained solve. The kernel's numerics have none yet; designing them once avoids private
  copies in each engine.
- **New quantities.** Electrical quantities (`circuit-lab`) and kinetics (`batch-reactor`) extend
  the kernel's quantity registry, a kernel minor release.
- **Component laws for `@simengr/equations`.** Not engines: EPANET's head-loss, pump, valve and
  leakage laws; Chrono's tyre laws (Fiala, TMeasy, Pacejka) and soft-soil laws; Hertz contact.
  Both explorations recommend adding them only when an engine uses them.
- **Tooling.** EPANET's `.inp` reader is a separate package that translates files into the JSON
  network shape; it is not ranked.

## 5. Suggested order

Ranking and order differ where the owner's decisions or a dependency say so. Two of the
explorations argue for building the smallest admissible engine first, so that the step 7b tools
and the admission checklist get their first real use on a candidate where little else can go
wrong, and the owner chose that on 2026-12-16.

1. **`vibration-lab`**, the admission pilot (utility recommendation 1). Free decay and driven
   resonance presets, an energy ledger, a Python notebook replay.
2. **`driveline`**, reusing the pilot's claims and shape (Chrono's first choice).
3. **`pipe-network`**, in parallel from the start, because the contract additions it needs take
   design time and the owner has already committed to it. The utility write-up's go/no-go test
   applies; if the steady solve does not fit the driver, `acoustic-line` takes its place.
4. **`control-loop` and `batch-reactor`**, the two tier 1 newcomers. `control-loop` reuses the
   pilot's plant; `batch-reactor` waits on the kernel's small dense solver.
5. **`heat-exchanger`**, paired with an outside coil-selection or controls tool (utility
   recommendation 3).
6. Then down the ranking: `detention-basin`, `tracer-channel`, `circuit-lab`, `acoustic-line`,
   `granular-lab`. `epidemic-spread` takes its place among them once ADR 0025's gate is met.

## 6. Answered questions

Answered by the owner on 2026-12-16, each as recommended.

1. **Are these criteria and equal weights right for phase 5? Yes.** The sensitivity check in
   section 1 shows the top of the list does not depend on the weights.
2. **Should `vibration-lab` and `driveline` be one package or two? Two.** Their quantities
   differ, and a separate small pilot keeps the first admission simple; the second engine
   reuses its claims.
3. **Should `pipe-network` start alongside the pilot rather than at its rank? Yes,** for the
   reason in section 5.

The source explorations keep their own questions. Of Chrono's three, PyChrono as the
mechanical reference was decided on 2026-12-17 (yes, as traces recorded and checked in); which
engines enter phase 5 and tyre laws in the equations package are open. EPANET's three were answered on 2026-12-12, and the five-candidate
exploration's two on 2026-12-16 (epidemic spread stays out while E1 keeps to physics;
`control-loop` is its own engine first). The owner then accepted
[ADR 0025](adr/0025-scope-beyond-physics.md) the same day, which widens E1 with a gate.
