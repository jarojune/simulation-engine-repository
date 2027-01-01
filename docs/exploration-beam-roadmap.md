# Exploration: Beam after its first release

- **Status:** exploration, not a plan. JRJune accepted, at the close of Beam's first physics review,
  that bending moments, shear forces and support reactions come first and come together. He answered
  this document's two questions on 2026-12-29 (section 5): that work starts after Beam 0.1.0 is
  released, and the later steps wait for a named need. **1a, the static forces, is built (2027-01-01)**
  and waits for the owner's sign-off on the changes its review asked for.
- **Date:** 2026-12-29
- **Source:** the owner's "Beam future development priorities", written with the findings of the 0.1.0
  physics review (not checked in). Checked against this repository's `main` at `0a6c3ff`.

None of this is a condition for releasing Beam 0.1.0, which went out with phase 5's
engines and kernel 0.4.0 on 2027-01-01.

Unlike the [Driveline roadmap](exploration-driveline-roadmap.md), this one proposes no new engine.
Every item extends `beam` or is work that every engine shares, so nothing is added to
[the ranked list](exploration-candidate-ranking.md).

---

## 1. Summary

| Order | What                                                                               | Contract                                                                                            | Waits for                   |
| ----- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------- |
| 1a    | Static moments, shears and reactions                                               | More `results`; an addition                                                                         | Beam 0.1.0's release        |
| 1b    | The same in motion                                                                 | The same                                                                                            | 1a, and the finding below   |
| 2     | Several loads, couples, partial loads, mixed and elastic supports                  | Model input ([ADR 0027](adr/0027-model-input-and-results.md)) once params no longer describe it     | 1a, whose checks it reuses  |
| 3     | Section geometry and bending stress                                                | Params, or model input for user-defined ones                                                        | 1a: a stress needs a moment |
| 4     | Timoshenko, axial load and buckling, large deflection, steps and more spans        | Params and model input; large deflection needs iterations, reported by the solver ledger (ADR 0028) | A host that needs one       |
| 5     | Numerical damping, modal and Rayleigh damping, frequency response, base excitation | Params and inputs; frequency response is a result that is not in time                               | 1b makes the first urgent   |
| Any   | Comparison with measurements; a self-weight preset; host integration               | None                                                                                                | Data, for the first         |

## 2. Why forces come first

A deflection does not say how hard a beam is working. In the three presets the order is the reverse:
the strip that bends least carries the largest moment.

| Static case                       | Largest deflection | Largest moment | Bending stress |
| --------------------------------- | ------------------ | -------------- | -------------- |
| Cantilever, 20 N at its tip       | 7.62 mm            | 20.0 N·m       | 24 MPa         |
| Simple supports, 100 N at midspan | 2.38 mm            | 25.0 N·m       | 30 MPa         |
| Fixed ends, 500 N/m               | 1.49 mm            | 41.7 N·m       | 50 MPa         |

These are PL, PL/4 and qL²/12 for the 1 m × 50 mm × 10 mm steel strip bending about its weak axis, with a
section modulus of 833 mm³. They were worked out again here and agree with the source. The engine
did not report moments when this was written; since 1a it does. It does not report stresses.

## 3. The next release: moments, shears and reactions

**1a, static.** Start from the element's end forces, k u less the loads carried by that element, and get
the forces inside it by equilibrium with those loads. Beam's nodes are already exact in statics, so this
route is exact too, up to rounding. Taking EI w″ from the cubic field is not: under a uniform load it is
wrong by qℓ²/12 at an element's ends.

- **Results:** reactions (force and couple at each support), and the moment and shear at the two ends of
  each element, so that a jump at a node has a left and a right value. A point load inside an element
  makes a jump there too, so its position needs a pair of values as well. Extremes and their positions.
- **Conventions** to fix first, in the model card: the positive direction of each force, and which side of
  a cut it acts on.
- **Claims:** the three cases above; loads away from nodes; reactions that sum to the loads, in force and
  in moment; a shear that jumps by exactly the point load; a moment that is continuous there.

**Built (2027-01-01)**, as ten results with four claims; the signs are in the
[model card](../engines/beam/MODEL.md#equations) and the choices in the
[build notes](spikes/beam.md#9-static-moments-shears-and-reactions-2027-01-01).

**1b, in motion.** Inertia and damping join the equilibrium, and the elastic and damping parts are
reported apart.

**A finding from the review's changes bears on this.** After a sudden point load, mode k's share of the
deflection falls as 1/k⁴. Its share of the velocity and of the moment falls as 1/k², and of the shear
only as 1/k. At the default settings and with no damping, the velocity is already wrong by up to 19 % of
its peak, against 1.6 % for the deflection. Moments should behave about as badly, and an undamped shear
history may have no peak that settles as the mesh and step are refined. So 1b needs convergence evidence
of its own for each peak and its position, probably with damping, and may need the first item of order 5
(numerical damping of the highest modes, such as generalised-α) before it can be offered. The second physics review (2027-01-01) adds: before any coupling through
them, check the dynamic reactions, the elastic and damping moments, the balance with inertia, and the
convergence of the peaks.

## 4. Later steps

**Practical load cases (2).** Several forces, applied couples, partial and varying loads, mixed supports
and elastic restraints; and a start in static equilibrium under any combination, so that dead load does
not set the beam moving. Checks: superposition, equivalent nodal loads, reactions, and limits (a very
stiff spring becomes a fixed support). This is where a fixed list of params stops being enough.

**Sections and stress (3).** Rectangular, circular, hollow and user-defined sections, with the bending
axis, area, second moment of area and the distances to both extreme fibres. EI stays available as a
direct input, and stress is reported only when the section is given. Check σ = My/I with unequal
distances. Shear stress only for sections whose model supports it. Design-code checks stay with the host.

**Wider physics (4).** Each needs its own evidence before it is adopted:

| Extension                    | What to check it against                                                                                   |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Timoshenko beams             | Analytic frequencies with shear deformation and rotary inertia; the slender limit, which is today's engine |
| Axial load and buckling      | Stiffening in tension, softening in compression, critical loads for known supports                         |
| Large deflection             | Needs axial stiffness and an explicit axial support; nonlinear benchmarks with ends free and held          |
| Stepped sections, more spans | Independent solutions for the join between sections and for the reactions at supports in between           |

**Dynamics (5).** Generalised-α, with the energy it removes kept apart from physical damping in the
ledger, compared with the present method for phase, force peaks and decay at the same resolution. Then
modal and Rayleigh damping, frequency response, base excitation, modal participation, and the modal
assurance criterion beside the present shape errors.

**At any time.** Comparison with measurements, when suitable data exist: dimensions, material, how
compliant the fixture is, gravity, sensor positions and uncertainty, with the data used to calibrate kept
apart from the data used to judge. A self-weight preset can show the 5.50 mm that the default strip sags
at a cantilever's tip. The engine keeps the mechanics and diagnostics; the framework above it keeps load
cases, evidence and pictures.

## 5. Answered questions

Answered by the owner on 2026-12-29, each as recommended.

1. **When should 1a start?** Recommendation: after Beam 0.1.0 is released, as Beam 0.2.0, and before the
   other extensions. It is small, changes no number the engine gives now, and every later step uses it.
   **Answered: yes.**
2. **Should orders 2 to 5 wait for a named need, as Driveline's stage 2 does?** Recommendation: yes. The
   one exception is generalised-α, if 1b shows that force histories need it. **Answered: yes.**
