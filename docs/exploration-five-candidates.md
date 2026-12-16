# Exploration: five more candidate engines

- **Status:** exploration, not a plan. The owner answered its two questions on 2026-12-16
  (section 8), each as recommended. The scores feed
  [the ranked list](exploration-candidate-ranking.md).
- **Date:** 2026-12-16
- **Checked against:** this repository's `main` at `113c40e` (contract v2, the kernel's
  quantity registry and numerics), and the reference tools' current releases (sources at the
  end).

The owner proposed five more candidates on 2026-12-16: a linear control loop, a batch chemical
reactor, a ray optics tracer, spatial epidemic spread and a linear circuit solver. For each,
this document sketches an architecture that fits contract v2, the claims it could carry, a
reference implementation for P4-D11, and its score on the ranking's five criteria (verification
V, contract fit C, effort E, new to the catalogue N, usefulness U; each 1 to 3).

---

## 1. Summary

| Candidate (proposed id) | Scope (E1)                 | V   | C   | E   | N   | U   | Total | Nearest engine here            |
| ----------------------- | -------------------------- | --- | --- | --- | --- | --- | ----- | ------------------------------ |
| `control-loop`          | Physics, with a controller | 3   | 3   | 3   | 2   | 3   | 14    | `vibration-lab`, Thermal Netw. |
| `batch-reactor`         | Physical chemistry         | 3   | 3   | 2   | 3   | 3   | 14    | Thermal Network                |
| `circuit-lab`           | Physics (electrical)       | 3   | 2   | 2   | 3   | 3   | 13    | Thermal Network, pipe-network  |
| `ray-tracer`            | Physics (optics)           | 3   | 1   | 3   | 3   | 2   | 12    | —                              |
| `epidemic-spread`       | Beyond physics (ADR 0025)  | 3   | 3   | 3   | 2   | 2   | 13    | Heat Grid, Monte Carlo         |

Concept E1 (decided) keeps the repository to physics at first. Electrical circuits and optics
are physics in the same sense as EPANET's pipe flow, which the EPANET exploration counted in
scope. A batch reactor is physical chemistry with an energy balance, and a control loop is a
physical plant with a feedback law on one of its inputs. Epidemic spread is population biology:
its equations are a reaction–diffusion system, but its parameters are not physical quantities.
It was left unranked at first (section 8); [ADR 0025](adr/0025-scope-beyond-physics.md),
accepted later on 2026-12-16, admits it behind a gate.

## 2. `control-loop`: a plant under feedback control

**First release.** One built-in physical plant chosen by a param (a heated mass losing heat to
ambient; a mass–spring–damper) under a discrete PID controller with output saturation,
anti-windup and a fixed sample period. The setpoint and a load disturbance are live inputs.
Optional sensor noise is seeded.

- **State and step.** Plant states (two at most) and the controller's integral and previous
  error. The engine's `timestep` is the controller's sample period; the plant is advanced over
  each period by its exact zero-order-hold discretisation, which for one or two states has a
  closed form, so the kernel needs no matrix exponential.
- **Observables.** Plant output, error, controller output, the integral term, and whether the
  actuator is saturated.
- **Ledger.** The plant's energy: stored energy change = actuator work − losses. The controller
  itself conserves nothing, which the model card names.
- **Claims.** Exact: closed-loop step response of a first-order plant under PI control, in
  closed form. Exact: integral action removes steady-state error under a constant disturbance
  (final value theorem). Exact: the discretised plant matches the continuous solution at
  sample instants. Analytic limit: the gain at which a proportional loop around the
  second-order plant with a sample delay goes unstable. Independent route: python-control
  0.10.2 (`step_response` on the same discretised loop), through recorded traces.
- **Two shapes.** A standalone engine with built-in plants (above) fits contract v2 as it is. A
  controller in `@simengr/runtime` that closes a loop around any engine's live input and
  observable would be more general, but it is coupling, which concept E9 leaves open until
  phase 5 (section 8).
- **Score.** V 3, C 3, E 3, N 2 (feedback is new; the plants are not), U 3 (controller tuning
  and control teaching, live inputs). Total 14.

## 3. `batch-reactor`: a well-mixed reactor with heat release

**First release.** A constant-volume, well-mixed liquid-phase reactor with a built-in reaction
scheme chosen by a param: first-order A → B; reversible A ⇌ B; consecutive A → B → C; and one
exothermic first-order reaction with a cooling jacket. Mass-action rates with Arrhenius rate
constants; constant heat capacity and heat of reaction. The jacket temperature is a live
input.

- **State and step.** Concentrations and temperature: a handful of variables. Exothermic
  schemes are stiff near runaway, so the step needs an implicit or Rosenbrock method with a
  small dense linear solve. The kernel's numerics have RK4 and RK45 only, so this needs a
  kernel addition (section 7).
- **Ledgers.** Atoms (or moles of each element) conserved, to rounding. Energy: sensible heat
  change = reaction heat released + jacket heat, exact for constant properties.
- **Claims.** Exact: first-order decay and the consecutive-reaction (Bateman) solution.
  Exact: the adiabatic temperature rise equals `ΔH·ΔX / cp` for any path. Independent routes:
  the equilibrium of A ⇌ B against `K = exp(−ΔG°/RT)`, from the kernel's Gibbs energy
  quantities. Analytic limit: the Semenov criterion for thermal runaway, as a boundary in the
  jacket-temperature parameter. Reference: Cantera 3.2 on a matched constant-volume case,
  through recorded traces (Cantera's reactors are gas-phase by default, so the matched case is
  chosen to be equivalent).
- **Quantities.** Concentration (mol/m³), rate constant and activation energy are new to the
  kernel's quantity registry.
- **Later.** A reaction scheme a host supplies is a structured model input, the same addition
  EPANET needs. Gas-phase mixtures with NASA polynomials would follow, if at all, after it.
- **Score.** V 3, C 3 (built-in schemes), E 2 (the stiff solver), N 3 (no kinetics here), U 3
  (batch time and runaway screening in process tools). Total 14.

## 4. `circuit-lab`: linear circuits by modified nodal analysis

**First release.** Resistors, capacitors, inductors, independent voltage and current sources,
and an ideal op-amp, in transient analysis. Built-in circuits chosen by a param (RC charging,
series RLC, a first-order filter, an op-amp integrator); a source's amplitude or a switch is a
live input.

- **Method.** Modified nodal analysis with companion models: each capacitor and inductor
  becomes a conductance and a source for the step. The trapezoidal rule is second order and
  conserves the energy of a lossless LC loop exactly, which is itself a claim. The matrix is
  assembled once in `init` (fixed step, linear elements) and LU-factorised once; each step is
  one forward and back substitution, so the step is allocation-free.
- **Ledgers.** Kirchhoff's current law at every node, to rounding. Energy: source work =
  resistor dissipation + ½CV² + ½LI² change.
- **Claims.** Exact: RC charging and series RLC ringing at the analytic frequency and decay.
  Exact: the trapezoidal LC loop keeps its energy. Independent routes: Tellegen's theorem
  (Σ vᵢiᵢ = 0 over all branches) checked against the solve; AC steady state against phasor
  analysis. Convergence: second order in dt. Reference: ngspice 47, through recorded traces
  (no supported npm or WebAssembly build was found).
- **Contract fit.** Built-in circuits need no change. A circuit a host describes is a netlist:
  the structured model input again, with per-element results (node voltages, branch currents),
  the two additions the EPANET exploration names. It would be the third test case for that
  design, after `pipe-network` and `mechanism-lab`.
- **Quantities.** Voltage, current, resistance, capacitance and inductance are new to the
  registry. The ids `V` and `C` are taken by volume and heat capacity, so the new ids differ.
- **Kinship.** Thermal Network is an RC circuit in thermal units, and Kirchhoff's current law
  is `pipe-network`'s junction balance. The three could share the network input design.
- **Score.** V 3, C 2 (the uses scored under U need circuits a host describes), E 2 (MNA and a
  small LU), N 3, U 3 (filter and component choice in teaching and design tools). Total 13.

## 5. `ray-tracer`: geometric optics in 2D

**First release.** Rays through a 2D scene of spherical refracting surfaces, flat and curved
mirrors and stops, with Snell's law, total internal reflection and Fresnel reflectance.
Built-in scenes (a thin lens, a thick lens, a parabolic mirror, a prism).

- **The difficulty.** The useful results (focal length, image position, spot size,
  aberrations) come from one trace, not from time-stepping. Two shapes are possible: a `solve`
  or results computed in `init`, as Beam's statics need (C = 1); or a bundle of rays advanced
  at speed c/n each step, which fits contract v2 and makes a good gallery page but gives the
  host little it can use. The score assumes the first.
- **Ledger.** Power: incident = transmitted + reflected + absorbed at stops, exact with
  Fresnel coefficients.
- **Claims.** Exact: Snell's law and the critical angle. Exact: a parabolic mirror focuses
  paraxial and marginal rays to one point (equal optical path, by Fermat). Analytic limit: the
  thin-lens and lensmaker's equations in the paraxial limit; third-order spherical aberration
  against Seidel theory. Reference: rayoptics 0.9.10 (BSD-3-Clause) on the same surfaces.
- **Score.** V 3, C 1, E 3, N 3 (no optics here), U 2 (teaching and the gallery; optical
  design tools need 3D and far more). Total 12.

## 6. `epidemic-spread`: SIR on a grid

**First release.** Susceptible, infected and recovered fractions on a 2D grid, with local
SIR reactions and diffusion of movement, and a seeded stochastic lattice variant later.

- **Method.** Heat Grid's finite-volume diffusion operator, with the SIR reaction added
  explicitly (or split, IMEX). The snapshot is three fields on the grid.
- **Ledger.** Population: S + I + R is conserved in every cell plus the flux between cells.
- **Claims.** Exact (well mixed): the Kermack–McKendrick final-size relation. Analytic limit:
  the invasion front's speed tends to `2√(D(βS₀ − γ))` (Fisher–KPP). Exact: no spread when
  R₀ < 1. Statistical (stochastic variant): early extinction with probability 1/R₀ from one
  infected individual. Reference: a matched FiPy solve, as `tracer-channel` would use.
- **Caution.** Like the cold-chain idea, its outputs are easily mistaken for forecasts; any
  real use needs calibrated data, and the model card would say so.
- **Score.** V 3, C 3, E 3 (reuses Heat Grid), N 2, U 2 (teaching only). Total 13; ranked 6= since
  ADR 0025, behind its gate.

## 7. What they share with earlier candidates

- **Linear algebra in the kernel.** `circuit-lab` (dense LU), `batch-reactor` (a small dense
  solve inside an implicit step), `pipe-network` (sparse Cholesky), `beam` (a symmetric
  eigensolver) and `mechanism-lab` (a constrained solve) all need it. A small dense LU, sized
  in `init` and reused, serves the first two; designing it once with the sparse case in view
  avoids five private copies.
- **Structured model input.** A netlist and a reaction scheme join EPANET's network and a
  host-described mechanism as cases for the one design proposed for before kernel 1.0.
- **New quantities.** Electrical quantities and chemical kinetics extend the kernel's registry,
  which is a kernel minor release.
- **Reference implementations.** All four in scope have one with a Python interface
  (python-control, Cantera, ngspice through its shared library, rayoptics), so the recorded
  trace pattern proposed for PyChrono covers them.

## 8. Answered questions

Answered by the owner on 2026-12-16, each as recommended.

1. **Should epidemic spread stay out while E1 keeps to physics? Yes.** It is listed with its
   score, unranked; reopening E1 is a decision of its own.
   [ADR 0025](adr/0025-scope-beyond-physics.md), accepted later the same day, widens E1 to
   mechanistic models behind a gate, so it is now ranked but waits for that gate.
2. **Should `control-loop` be its own engine with built-in plants, or a controller in the
   runtime that wraps any engine? Its own engine first.** The runtime controller is coupling,
   which belongs with the E9 decision in phase 5.

The ranking already says where the four in scope go; the decisions of 2026-12-16
(`vibration-lab` first, `pipe-network` alongside, `driveline` a separate package) stand.

## Sources

- [python-control 0.10.2](https://pypi.org/project/control/) (2025-07-05, the current release)
  and its [`step_response`](https://python-control.readthedocs.io/en/0.10.1/generated/control.step_response.html).
- [Cantera releases](https://github.com/Cantera/cantera/releases): 3.2.0 is the latest; its
  [ideal gas reactor](https://cantera.org/science/reactors/idealgasreactor.html).
- [ngspice news](https://ngspice.sourceforge.io/news.html): ngspice 47, 2026-08-11.
- [rayoptics on PyPI](https://pypi.org/project/rayoptics/): 0.9.10, 2026-09-05, BSD-3-Clause;
  [source](https://github.com/mjhoptics/ray-optics).
- [Fisher–KPP models: tools and analysis](https://arxiv.org/pdf/2403.01667) and
  [spatial SIR models](https://arxiv.org/pdf/2005.06781): front speed and spatial SIR results.
