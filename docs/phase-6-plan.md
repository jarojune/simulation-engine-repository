# Phase 6 plan: close the contract's open gaps

**Status: accepted (2026-12-22); steps 0 and 2 done** (`steady` is built, and
[ADR 0031](adr/0031-steady-engines.md) is accepted)**; step 3 under way** (`beam` is built and passed
its go/no-go, with a gallery page; its physics review is approved with notes, and it is
released at 0.1.0 with kernel 0.4.0, 2027-01-01)**; step 4 under way** (the `torsional-modes`
engine is built, private, passed G11's go/no-go and has a gallery page; its physics review is open). JRJune answered the plan's six questions on
2026-12-22, each as recommended (section 7), and accepts its other decisions by merging pull
request 96.

**Goal.** Build the engines that the contract has only been checked against on paper, then let the
owner decide on kernel 1.0 with evidence. `beam` and `torsional-modes` give results that do not
come from time-stepping. `pipe-network` stage 2 (tanks, pumps and patterns over a day) needs steps
of varying length. A spike carries per-element arrays from one engine to another. These are the
three gaps the [register](spikes/phase5-contract-gaps.md) marks "argued" (G9, G11 and G12), and
the reason the owner took kernel 1.0 out of phase 5 (P5-D2).

**Gate.**

- `beam`, `torsional-modes` and `pipe-network` stage 2 are published, each with every admission
  box ticked and a physics review signed in its model card.
- Gaps G9, G11 and G12 are each closed by something built, or shown by the spike to close by
  addition. Every engine published before this phase reproduces its golden traces.
- A kernel 1.0 release ADR checks [ADR 0015](adr/0015-kernel-1-0-criteria.md)'s six criteria
  against the evidence, and the owner has answered it, yes or no.
- thermo-explore's `pnpm verify` and end-to-end tests pass on the new versions.

**Why now.** Phase 5 built the tools this needs: structured models, per-element results, the
solver ledger, the sparse solver and the pattern of recorded reference traces. Every engine added
before the gaps close is one more package a breaking change would touch. The alternative, more
engines that fit the contract as it is, widens the catalogue but leaves 1.0 where it is.

Baseline: this repository at `9f12569`, with phase 5's three engines built and their physics
reviews approved, none released.

### What must finish first

| Still open                                                                                                   | What it holds up here                                                                          |
| ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Phase 3's gate: the 14th nightly run (passed 2026-12-28)                                                     | Phase 4's step 1; the Heat Grid spike (step 1)                                                 |
| Phase 4's steps 1, 8, 9 and 10: exact maths, kernel 0.4.0, thermo-explore (done; the gate passed 2027-01-01) | Every release in this phase                                                                    |
| Phase 5's releases of `vibration-lab`, `pipe-network` 0.1.0 and `driveline` (done 2027-01-01)                | `pipe-network` stage 2 (step 6): it changes the package whose 0.1.0 is still to be re-verified |
| Phase 5's step 7: design ADRs for steps of varying length and coupling                                       | Steps 5, 6 and 7                                                                               |

Steps 0, 2, 3 and 4 wait for none of these (P6-D2).

### Already decided

The plan does not reopen these.

- **`torsional-modes` is designed alongside `beam`**, and `driveline` stage 2 waits for a product
  that needs it, except the passive brake (owner, 2026-12-21,
  [Driveline roadmap](exploration-driveline-roadmap.md), section 5).
- **EPANET stage 2** is extended-period hydraulics: tanks, pumps, demand patterns and simple
  controls ([exploration](exploration-epanet.md), section 6; the owner accepted a port in stages
  on 2026-12-12).
- **Coupling is a host's work**, in the runtime, with no contract change (concept E9, P5-D12).
- **Flawed-engine tests** get a test-only spike on Heat Grid after phase 3's gate (owner,
  2026-12-20, [Rattle exploration](exploration-rattle.md), section 7).
- **References and reviews** follow P4-D11 and P5-D9: traces recorded once, checked in, and
  compared in CI.
- **Kernel 1.0** needs ADR 0015's six criteria and a release ADR the owner accepts.

---

## 1. What gets built

| Piece                             | Where                             | What it does                                                                                                                                   |
| --------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `beam`                            | `engines/beam`, 0.1.0             | One straight Euler–Bernoulli beam: vibration under live loads, static deflection for the load in effect, natural frequencies and mode shapes.  |
| `torsional-modes`                 | `engines/torsional-modes`, 0.1.0  | Natural frequencies and mode shapes of a shaft line the host describes, its forced response, and the critical speeds of each excitation order. |
| `pipe-network`, EPANET stage 2    | `engines/pipe-network`, 0.2.0     | Tanks, pumps, patterns, link status and simple controls over hours or days.                                                                    |
| A symmetric eigensolver           | `@simengr/kernel`, `numerics`     | All eigenvalues and vectors of K φ = ω² M φ for small dense symmetric K and positive-definite M. Run in `init`.                                |
| Steady engines                    | kernel, verify, gallery           | An optional manifest field saying that time means nothing to the engine (P6-D3).                                                               |
| Steps of varying length           | kernel, verify, runtime, protocol | `maxStep`, as phase 5's step 7 designs it, with the constraints of P6-D4.                                                                      |
| Array coupling spike              | `docs/spikes/`                    | A throwaway tracer carried on `pipe-network`'s flows, to test G12. No published coupler.                                                       |
| Flawed-engine spike               | `docs/spikes/`                    | Planted faults in Heat Grid, and which claims catch each.                                                                                      |
| Kernel 1.0 review and release ADR | `docs/spikes/`, `docs/adr/`       | Every public name of the kernel reviewed once before it is frozen, and ADR 0015's criteria checked.                                            |

Package dependencies keep their shape. Both new engines depend on the kernel only.

---

## 2. Decisions to record as ADRs

"Decided" marks the owner's answers in section 7. The others are the plan's proposal, accepted
with it.

| #      | Decision                           | Recommendation                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Input       |
| ------ | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| P6-D1  | What phase 6 is for                | **Decided (JRJune, 2026-12-22): close the contract's gaps** with `beam`, `torsional-modes` and `pipe-network` stage 2, then decide on 1.0. They rank 24, 22 and 27 of 30 in the [ranking](exploration-candidate-ranking.md), mostly because it marks an engine down for needing a contract change. Here that is the reason to build them.                                                                                                                                                | **decided** |
| P6-D2  | Starting before phase 5 closes     | Steps 0, 2, 3 and 4 may start once the plan is accepted. New engines stay `"private": true`. `pipe-network` stage 2 waits until 0.1.0 is on npm, so that the release candidate the owner asked to have re-verified stays still. Nothing is released before phase 5's engines.                                                                                                                                                                                                            | **decided** |
| P6-D3  | Results that are not in time (G11) | Follow P5-D7: a step evaluates the engine for the current inputs. Frequencies and mode shapes are computed in `init` or `reconfigure` and reported through `results`. Add one optional manifest field, `steady: true`: repeating a step with unchanged inputs changes nothing but `t`. The conformance suite checks that, and the gallery shows such an engine without a play button. No `solve` entry point.                                                                            | proposal    |
| P6-D4  | Steps of varying length (G9)       | Phase 5's step 7 writes the ADR. This plan adds four constraints (section 3, step 5), the main one being that `step(dt)` always covers `dt`, splitting itself at events if it must, as `driveline`'s clutch does. `maxStep` then only lets a host land on the events. A host that ignores it still gets a correct run, which makes it a true addition.                                                                                                                                   | proposal    |
| P6-D5  | `beam`'s first release             | One uniform beam, set by params: flexural rigidity, mass per length, length, element count, supports (cantilever, simply supported, fixed at both ends) and light damping. Live inputs: a point load and a uniform load. Cubic Hermite elements; average-acceleration Newmark in time, which keeps the energy ledger at rounding for a linear beam. No shear deformation, axial load, large deflection or host-described frames.                                                         | proposal    |
| P6-D6  | `torsional-modes`' first release   | The shaft line is structured model input (ADR 0027): inertias, torsional springs, gear ratios and excitation orders. Live input: running speed. Damping is one modal ratio. Straight lines and gear pairs only; no branches, planetary sets or measured maps.                                                                                                                                                                                                                            | proposal    |
| P6-D7  | `pipe-network` stage 2's scope     | Cylindrical tanks; pumps with a head curve and a speed; patterns for demand, reservoir head and pump speed; open, closed and check-valve pipes; and simple controls on tank level or time. That is enough to run EPANET's Net1, Net2 and Net3 with their hydraulics unmodified. Valves, rules, emitters, pressure-driven demand, energy pricing, tank volume curves and water quality wait. Per-element changes during a run are actions with args, which run records already log (G10). | **decided** |
| P6-D8  | Event times against EPANET         | The engine puts an event at the time its equations give. EPANET keeps time in whole seconds (step 0 confirms how it rounds). The claim allows for that difference with a stated bound per tank, rather than copying the rounding.                                                                                                                                                                                                                                                        | proposal    |
| P6-D9  | References                         | `torsional-modes`: ROSS (Apache-2.0). `beam`: PyChrono's finite elements for deflection and motion. PyChrono's packages have no Python module for modal analysis, so frequencies come from the exact roots and, if step 0 finds a way, from Chrono's matrices. `pipe-network`: OWA-EPANET 2.2 at the pinned commit.                                                                                                                                                                      | proposal    |
| P6-D10 | Array coupling (G12)               | A spike, not an engine: a throwaway tracer on `pipe-network`'s flows, handed over by the host at each step. `water-quality` is a candidate for the next phase, and 1.0 does not wait for it if the spike needs only additions.                                                                                                                                                                                                                                                           | proposal    |
| P6-D11 | When kernel 1.0 is decided         | At this phase's gate, on a release ADR. The plan commits to the evidence, not to the answer. A yes means a release of every package, since each one's kernel range ends below 1.0.0 (ADR 0010).                                                                                                                                                                                                                                                                                          | **decided** |
| P6-D12 | Engines after this phase           | `control-loop` and `batch-reactor`, the two left in the ranking's tier 1, are the first candidates for phase 7, with `water-quality` (EPANET stage 4) and `pipe-network` stage 3 (valves, and anything stage 2's go/no-go defers). Stage 3 is planned once stage 2 has passed its physics review; it comes sooner if a host needs valves.                                                                                                                                                | **decided** |
| P6-D13 | Releases                           | As P5-D14: each engine when its admission is complete, kernel additions as minors before the engine that needs them.                                                                                                                                                                                                                                                                                                                                                                     | proposal    |

---

## 3. Work breakdown

One step, or part of one, per pull request. Order: 0, then 2, 3 and 4; step 1 after phase 3's
gate; 5, 6 and 7 after phase 5's step 7 and releases; 8 and 9 last.

### Step 0: references and baseline

**Done (2026-12-22):** [what was confirmed](spikes/phase6-references.md). The two open points below
are answered there, and the findings are in the gap register (section 6). In short: ROSS's gear pair
is a mesh spring, and imposing the ratio on its matrices gives the rigid-teeth frequencies to 10⁻¹²;
`pychrono.fea` has the Euler–Bernoulli elements and gives their matrices, exact in stiffness but with
lumped mass; ROSS's shaft element is the consistent-mass beam, so it is the reference for `beam`'s
frequencies; and EPANET rounds event times to the nearest second, with two exceptions.

- Confirm each reference before an engine relies on it. Checked while writing this plan
  (2026-12-22):
  - **ROSS 3.2.0** installs from PyPI under Apache-2.0. For two disks (1 and 2 kg·m²) on a 1 m
    steel shaft 50 mm across, it gives a torsional frequency of 273.378 rad/s; the closed form,
    √(k(1/J₁ + 1/J₂)), gives the same six digits. Still open: how it represents a gear pair.
  - **PyChrono** (`11.0.0.dev20461`, Linux) ships `pychrono.fea` but no modal module; the
    package's file list was read, nothing was run. Still open: whether `pychrono.fea` exposes the
    Euler–Bernoulli elements and their matrices. If not, name another finite element code.
  - **EPANET's clock.** Read in the pinned source how it rounds the time a tank fills or a control
    fires, and record it for P6-D8.
- Add this phase's findings to the gap register. Two are already known. A sweep that runs for a
  `time` turns it into a count of fixed steps (`packages/runtime/src/sweep.ts`), so shortened
  steps would end it early; and `advance` counts whole steps the same way.

### Step 1: flawed-engine spike on Heat Grid

- Test-only, after phase 3's gate. Plant a handful of faults (a dropped source term, a flipped
  flux sign, a biased timestep, a skipped boundary) and tabulate which claims catch each.
- Write up in `docs/spikes/`. A fault that no claim catches becomes a question for the owner; new
  claims, or the tool for every engine, would be a later step.

### Step 2: kernel additions for modes (P6-D3)

- **Built (2026-12-22):** `generalizedEigen` and `symmetricEigen` in the kernel's numerics
  ([build notes](spikes/eigensolver.md)). They carry a stated `resolution`, which on a fine beam limits
  the low modes: keep `beam` to about 32 elements. Also `steady`
  ([ADR 0031](adr/0031-steady-engines.md), accepted) in the manifest, `checkManifest`, the
  conformance suite and the gallery, and the quantities `EI` and `rhoA`. Step 2 is done. No
  engine is marked steady yet; `torsional-modes` will be the first.
- The eigensolver: reduce K φ = ω² M φ with the kernel's dense Cholesky, then cyclic Jacobi,
  which `driveline`'s envelope test already uses as test code. Tests: matrices with known
  eigenvalues, repeated eigenvalues, a singular K (a free shaft line turns as a whole at ω = 0),
  residuals and M-orthogonality over random matrices.
- Mode signs and the order of equal eigenvalues are fixed by a stated rule, or golden traces and
  replays would depend on rounding.
- The ADR and code for `steady`: manifest, `checkManifest`, conformance check, gallery.
- Quantities: flexural rigidity and mass per length, if the registry lacks them.

### Step 3: `beam`

- `pnpm new-engine beam --title "Beam"`, then the [authoring guide](engine-authoring.md).
- Claims:
  - **Exact:** static deflection at the nodes under a point load at a node and under a uniform
    load, for each support (a cantilever's tip: PL³/3EI, from cubic Hermite elements).
  - **Analytic limit:** natural frequencies (βₙL)² √(EI/ρAL⁴) for each support, with
    β₁L = 1.8751 for a cantilever and nπ for simple supports.
  - **Convergence:** the frequencies with element count (fourth order expected for cubic elements)
    and the motion with the timestep (second order).
  - **Conservation:** energy stored = work of the loads − damping loss, at rounding.
  - **Independent routes:** a released beam rings at the frequency the eigensolver gives; and
    deflections and motion against the reference of step 0.
- **Go/no-go for G11**, before the gallery: a host reads deflection and modes from the driver, a
  worker, a run record and the protocol without a special case. If not, record what is missing
  and take the design back to P6-D3.
- Gallery page (the beam drawn from the snapshot, with a mode picker), model card, physics review,
  release.

**First part built (2026-12-24):** the engine, private, with twelve claims, golden traces, a model card
and recorded traces from PyChrono and ROSS ([build notes](spikes/beam.md)). The go/no-go is a go: the
driver, a run record and the protocol give deflection and modes with no special case. A worker gave
them only through the snapshot, in float32, so `SimHost.results()` was added to the runtime (pull
request 101, merged 2026-12-24).

**Second part built (2026-12-24):** the gallery page, which draws the beam from the snapshot (its
motion, static deflection, supports and loads, or one of its six mode shapes, picked by frequency), and
the [reviewer's guide](beam-physics-review.md). The drawing serves any engine whose snapshot has the
same fields ([authoring guide](engine-authoring.md), section 11).

**First physics review (JRJune, 2026-12-29): changes needed before release.** He accepted all 12
recommendations. The changes are made: a slope warning, the bound between nodes, seven more claims (19
in all) and clearer documents, with no change to a computed number
([each point answered](beam-physics-review.md#changes-after-the-first-review-2026-12-29)). He approved the
revised version with notes the same day; the
[model card](../engines/beam/MODEL.md#physics-review) records them. Released at 0.1.0 on 2027-01-01.

**After the first release (2027-01-01):** static moments, shears and reactions, step 1a of the
[roadmap](exploration-beam-roadmap.md), are built for 0.2.0. JRJune's
review asked for changes, which were
[made](beam-physics-review.md#changes-after-the-second-review-2027-01-01), and he approved them the same
day. Left: the release.

### Step 4: `torsional-modes`

- The purest test of G11: it has no motion at all.
- Claims: closed-form frequencies for two and three inertias; Holzer's method as an independent
  route; modes orthogonal in the mass matrix; the forced response far below resonance against the
  static twist; agreement with `driveline`'s time-stepped ringing of the same line, through
  recorded traces, since engines may not import each other; and ROSS on named shaft lines.
- No ledger applies to frequencies; the model card says so. For the forced response, power in
  against damping loss over a cycle is a check to try.
- Gallery page: a Campbell diagram (natural frequencies and order lines against speed, critical
  speeds marked), which is new for the gallery. Model card, physics review, release.

**First part built (2027-01-01):** the engine, private, with eleven claims, golden traces, a model card
and recorded results from ROSS and Driveline ([build notes](spikes/torsional-modes.md)). It is the
first engine marked `steady`. Power in against damping loss holds to rounding, so the forced response
has a ledger. The driver, a run record, the protocol and a worker all give its results with no special
case, which closes G11.

**Second part built (2027-01-02):** the gallery page, which draws the Campbell diagram from the
snapshot (natural frequencies, order lines, the operating range and each critical speed) or one of
the mode shapes, and the [reviewer's guide](torsional-modes-physics-review.md). The drawing serves any
engine whose snapshot has the same fields ([authoring guide](engine-authoring.md), section 11). Left:
the physics review, then the release, which also adds the engine to the protocol's built-in list.

### Step 5: steps of varying length, built (P6-D4)

Phase 5's step 7 decides the design. These constraints go to it:

1. **`step(dt)` covers `dt`, always.** The engine splits at events inside the step. The
   conformance suite, sweeps and older hosts call `step` with the engine's own timestep and must
   stay right.
2. **`maxStep` comes after the inputs.** When a tank fills depends on the flows, which depend on
   the inputs just applied. So the driver applies inputs, asks `maxStep`, then steps; and
   `maxStep` may bring the solve up to date, but must not change any result.
3. **Time adds up.** `advance` and a sweep's `time` count elapsed time, not steps. A sweep's
   averages are already weighted by the time between frames, so they hold.
4. **Nothing moves for fixed-step engines**: golden traces, run records and frames are identical.

[ADR 0029](adr/0029-steps-of-varying-length.md) (accepted 2026-12-22) answers them, and lists the
tests the build must bring.

Build it in the kernel, verify (a toy event engine as fixture, run with and without `maxStep`),
the runtime, the protocol and the Python client.

### Step 6: `pipe-network` stage 2 (P6-D7, P6-D8)

- Order: tanks and patterns, then link status and check valves, then pumps, then controls. Each
  part is its own pull request with its claims.
- The converter learns tanks, pumps, patterns and controls, so Net1, Net2 and Net3 run with the
  hydraulics EPANET ships. The stage 1 networks stay as cases, and their golden traces must not
  move.
- Claims:
  - **Exact:** a tank draining through one pipe, where the head loss law gives a closed form; a
    pump's operating point on a single pipe.
  - **Conservation:** each tank's volume change equals its net inflow over the run, at rounding.
  - **Convergence:** tank levels against the hydraulic timestep, at the order of the method.
  - **Event times:** a tank fills, and a control fires, when the closed form says, with and
    without `maxStep`.
  - **Independent routes:** heads, flows, tank levels and link status against OWA-EPANET for
    Net1, Net2 and Net3 at every reporting time.
- **Go/no-go**, after tanks and patterns: the EPANET comparison of a tank network over 24 h, the
  cost of a day of Net3, and convergence at every step. If pumps or status changes then prove
  unreliable, stage 2 ships with tanks and patterns alone, which is enough to prove G9, and the
  rest becomes stage 3.
- Physics review, then 0.2.0.

### Step 7: array coupling spike (P6-D10)

- A throwaway tracer engine in `docs/spikes/` or a test fixture, fed by a host loop with
  `pipe-network`'s `results` at each step. Try both routes: an action with args, which works
  today, and an input that is an array sized by the model.
- Measure what each costs in time and in the size of a run record, and whether the tracer's mass
  closes across the seam. State whether anything but an addition is needed.

### Step 8: ready for 1.0?

- Review every public name in the kernel once: unused, badly named or redundant ones change now,
  while a minor may break them. Findings go to the owner before any change.
- Clear the bibliography's `needsChecking` marks, or say why one stays. Six entries carry one on
  2026-12-22; several are books that need a copy to check against.
- The release ADR: ADR 0015's six criteria, each with a link to its evidence. Status "proposed".
- If the owner accepts: kernel 1.0.0, a release of every package with the new range, and
  thermo-explore moved to it.

### Step 9: gate check and write-up

- The checklist below, written up in `docs/spikes/phase6.md`, with the ADRs for section 2.

---

## 4. Gate checklist

- [ ] `beam` is admitted: claims, gallery page, physics review signed, published with provenance.
- [ ] `torsional-modes` is admitted, agreeing with ROSS on every named shaft line in CI.
- [ ] `pipe-network` 0.2.0 is published, agreeing with OWA-EPANET on Net1, Net2 and Net3 over a
      full run in CI (or on the reduced scope the go/no-go allows).
- [ ] Every engine published before phase 6 reproduces its golden traces.
- [ ] The gap register shows G9 and G11 closed by an engine, and G12 closed or shown closable by
      addition, with the spike's measurements.
- [ ] Every new engine's runs replay bit for bit from Chromium in Node and in Python.
- [ ] The Heat Grid spike is written up, and any gap in its claims is with the owner.
- [ ] The kernel 1.0 release ADR is written and answered by the owner.
- [ ] thermo-explore's `pnpm verify` and end-to-end tests pass on the new versions.
- [ ] The README's status and package table, and the concept's migration table, contract and open
      decisions, say what phase 6 delivered and decided.

---

## 5. Risks

| Risk                                                                                   | Mitigation                                                                                                                                                         |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Pumps, check valves and controls make the solve switch back and forth without settling | Built last within stage 2, behind its go/no-go; tanks and patterns alone still prove G9. The `not-converged` diagnostic already exists.                            |
| Agreement with EPANET over a day drifts, because one late event moves every later one  | Compare event by event first, then at reporting times. The allowance for whole seconds is worked out before measuring, not fitted to the result.                   |
| Mode shapes flip sign or swap order between versions                                   | The rule in step 2 fixes sign and order; claims compare subspaces where frequencies repeat.                                                                        |
| No reference gives beam frequencies                                                    | The exact roots and the time-stepped ringing are two independent routes already; P4-D11 still asks for a reference, which the deflection and motion comparison is. |
| Phases 3 to 5 close later than hoped                                                   | Steps 0 and 2 to 4 do not depend on them. Only releases and the `pipe-network` work wait.                                                                          |
| Three physics reviews fall on one person                                               | The engines finish one after another, not together, and each brings a reviewer's guide, as phase 5's did.                                                          |
| The contract changes again after 1.0 for a kind of engine nobody tried                 | The register names the kinds not checked (3D, electromagnetic waves, wavefunctions, agent models). The release ADR lists them for the owner.                       |

---

## 6. Out of scope

- Every other candidate in the ranking, including `control-loop`, `batch-reactor`,
  `heat-exchanger`, `detention-basin` and `tracer-channel` (P6-D12).
- EPANET stages 3 to 5 (valves, water quality, rules) and the published `.inp` reader. Stages 3
  and 4 are phase 7 candidates (P6-D12).
- `driveline` stage 2, and its passive brake, which waits for `vehicle-launch` or a host.
- A published coupler, and the `water-quality` engine.
- Frames, trusses, plates and 2D finite elements.
- Engines outside physics. ADR 0025's gate opens when `vibration-lab` is released.

---

## 7. Questions for the owner (all answered, 2026-12-22)

1. **P6-D1, what is phase 6 for?** Recommendation: close the contract's gaps, then decide on 1.0.
   The alternatives:
   - _More engines from the ranked list_: `control-loop`, `batch-reactor` and `heat-exchanger`.
     Little contract work and quicker admissions; the kernel needs only a small dense solver. The
     three gaps and kernel 1.0 move to a later phase.
   - _A mix_: `beam` and `pipe-network` stage 2, with `control-loop` and `batch-reactor`.
     `torsional-modes` would wait, leaving `beam` alone to test G11. One more engine and review
     than the recommendation.

   **Answered (2026-12-22): close the contract's gaps, then decide on 1.0.**

2. **P6-D2, overlap.** May steps 0, 2, 3 and 4 start before phase 5's releases, with nothing
   released ahead of them? Recommendation: yes. **Answered (2026-12-22): yes.**
3. **P6-D7, stage 2's scope.** Are tanks, pumps, patterns, link status and simple controls the
   right cut, with valves and rules later? Recommendation: yes. It is the smallest set that runs
   Net1, Net2 and Net3 with their hydraulics unmodified. **Answered (2026-12-22): yes.**
4. **P6-D11, kernel 1.0.** Should the decision come at this phase's gate? Recommendation: yes, on
   the release ADR, with either answer open. **Answered (2026-12-22): yes.**
5. **P6-D12, what follows.** Are `control-loop`, `batch-reactor` and `water-quality` the first
   candidates for phase 7? Recommendation: yes; nothing depends on it now. **Answered
   (2026-12-22): yes, with `pipe-network` stage 3 added.**
6. **Reviewers.** Will the owner review `beam` and `torsional-modes` personally, as for phase 5's
   engines? Recommendation: decide per engine when its reviewer's guide is ready. **Answered
   (2026-12-22): decide per engine.** For `beam`, JRJune chose (2026-12-24) to review it himself.

The other decisions are the plan's proposal; the owner accepts them with the plan.

## Sources

Checked on 2026-12-22, beyond this repository's own documents:

- [ROSS on PyPI](https://pypi.org/project/ross-rotordynamics): version, licence, and the
  frequency run described in step 0.
- [PyChrono's conda channel](https://conda.anaconda.org/projectchrono/label/main/linux-64/): the
  file list of `pychrono-11.0.0.dev20461`. In August 2024 a Chrono developer
  [said](https://groups.google.com/d/msgid/projectchrono/CAO%2Bfy0Q5iU9wYhoxtvgMDnjhAk0sf56TR3nwbvCAOL5yYp0mFA%40mail.gmail.com)
  there were no plans to wrap the modal module.
