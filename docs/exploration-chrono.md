# Exploration: engine ideas from Project Chrono

- **Status:** exploration, not a plan. The owner answered question 2 on 2026-12-17: PyChrono
  traces are the reference for mechanical engines (section 6). Questions 1 and 3 are open.
- **Date:** 2026-12-15
- **Checked against:** Project Chrono `main` at `b9c7456` (2026-12-14, version 11.0.0 in
  development; latest release 10.0.0, 2026-03-27), and this repository's contract v2 and
  admission criteria ([concept](concept.md)).

Project Chrono is an open-source multiphysics library in C++ (BSD-3-Clause), developed mainly
at the University of Wisconsin–Madison and the University of Parma. It covers rigid multibody
dynamics, finite elements, granular dynamics, fluid–solid interaction with SPH, peridynamics,
vehicles and terramechanics. It is far larger than anything here, so the useful question is
which of its _physics_ could become small, pure, verified engines of our own.

The licence would allow a port, but ideas below are for our own implementations in TypeScript,
written from the published methods. Chrono is more useful to us as a **reference to check
against** (section 4) than as code to translate.

---

## 1. Chrono today, by module

Line counts are `.cpp`, `.h` and CUDA files at `b9c7456`.

| Module                                     | Physics                                                                           | Lines   | Fit here                           |
| ------------------------------------------ | --------------------------------------------------------------------------------- | ------- | ---------------------------------- |
| Core `physics/` (shafts, links, motors)    | Rigid bodies, joints, springs, 1D shaft drivelines, hydraulic actuators           | 50,055  | Good, in small pieces              |
| Core `timestepper/`, `solver/`             | Euler implicit, HHT, explicit; direct, iterative and complementarity (VI) solvers | 18,579  | Methods only                       |
| Core `collision/`                          | Broad and narrow phase, meshes, convex shapes                                     | 94,977  | No (2D disks and walls are enough) |
| Core `fea/`                                | Euler, Timoshenko, IGA and ANCF beams; shells; bricks; thermal; electrostatics    | 78,958  | Beams only                         |
| `chrono_dem` (was Chrono::Gpu)             | Soft-sphere granular dynamics on the GPU                                          | 12,188  | Good, as a CPU 2D engine           |
| `chrono_peridynamics`                      | Bond-based and state-based peridynamics, fracture                                 | 3,372   | Later                              |
| `chrono_fsi` (SPH)                         | Weakly compressible SPH, granular SPH (CRM), fluid–solid coupling                 | 28,433  | Later; costly                      |
| `chrono_modal`                             | Modal reduction and analysis                                                      | 4,535   | Methods only                       |
| `chrono_vehicle`                           | Vehicles, tyres (Fiala, TMeasy, Pacejka 89/02, FEA), terrains (SCM, CRM)          | 113,363 | Component laws only                |
| Sensor, ROS, FMI, preCICE, SynChrono, VSG… | Simulation infrastructure, rendering, co-simulation                               | —       | No                                 |

Chrono's tests (`src/tests/unit_tests`) are a good catalogue of verification cases. Several
compare against closed forms; the joint tests compare against MSC ADAMS traces stored in
`data/testing/joints/` (pendulums on revolute, prismatic, spherical, universal and cylindrical
joints, with positions, velocities, accelerations and reaction forces).

## 2. Engine ideas, ranked

Ranked by fit with the methodology (deterministic or cleanly seeded, small state, claims with
exact answers) and by how little of contract v2 they need to change.

### 2.1 Driveline (1D rotational dynamics) — best first candidate

From Chrono's `ChShaft` family: shafts with inertia joined by gears, torsion springs and
dampers, clutches, a freewheel, a planetary gear, a torque converter and motor curves.

- **Shape.** Lumped bodies joined by elements, exactly the shape of Thermal Network, with
  scenes chosen by a param (engine–clutch–gearbox–wheel, a two-mass torsional rig, a
  planetary split). No contract gap.
- **Inputs.** Throttle torque, clutch engagement and load torque are live inputs, which is the
  game and control-loop use the contract was built for.
- **Ledgers.** Energy: kinetic + spring energy = work in − clutch and damper dissipation.
  Angular momentum where no external torque acts.
- **Claims.** Exact: a gear pair under a constant torque has `α₁ = T / (J₁ + J₂r²)` (Chrono's
  own `utest_CH_shafts` checks this). Exact: natural frequencies of a two- or three-inertia
  torsional system. Analytic limit: clutch lock-up time under constant torque. Convergence:
  integrator order. Reference data: Chrono's shaft tests and PyChrono traces.
- **Size.** Small: tens of state variables. Constraints (gears, planetaries) can be eliminated
  into a reduced inertia matrix, so the step stays explicit or a small implicit solve.

### 2.2 Granular Lab (2D soft-sphere DEM)

From Chrono's SMC contact and `chrono_dem`: disks with Hooke or Hertz normal contact, a
viscous damping term, Coulomb friction with tangential history, and rolling resistance.

- **Shape.** Close to Particle Lab: disks, walls, gravity, neighbour lists. Much of its
  infrastructure (cell lists, snapshot layout) carries over. No contract gap.
- **Ledgers.** Energy: kinetic + gravitational + contact spring energy + dissipated (damping
  and friction) = initial + work by walls.
- **Claims.** Exact: for linear spring–dashpot contact the measured coefficient of
  restitution equals the input one, and the contact time is `π / ω_d` (Chrono's
  `utest_SMC_cor_normal`). Exact: a block sliding on an incline travels the analytic
  distance (`utest_SMC_sliding_gravity`). Exact: a static column's floor force equals its
  weight (`utest_DEM_mini`). Statistical: angle of repose over random packings, with a
  designed failure rate (P3-D9). Reference data: published repose angles and Hertz contact
  times.
- **Why it matters.** It exercises the statistical machinery of phase 3 on a mechanical
  engine, and brings friction and dissipation, which no engine here has yet.

### 2.3 Mechanism Lab (planar multibody with joints)

From Chrono's MBS demos: pendulum, double pendulum, slider–crank, four-bar linkage, cam.

- **Shape.** Rigid bodies in 2D, revolute and prismatic joints, springs, motors. The state is
  small; the solver is a constrained (DAE) integrator, for example HHT or a projected
  Euler–implicit step, as Chrono uses.
- **Contract gap.** Built-in scenes need none. A mechanism a host describes needs the same
  structured model input that EPANET needs (exploration-epanet section 4), so it would be a
  second test case for that design before kernel 1.0.
- **Ledgers.** Energy, with the constraint drift reported as a diagnostic.
- **Claims.** Analytic limit: small-angle pendulum period, and the exact large-amplitude
  period via the complete elliptic integral. Independent routes: joint reaction from the
  Lagrange multiplier against Newton's law on the body. Convergence: integrator order.
  Reference data: Chrono's ADAMS pendulum traces (planar cases).
- **Note.** Double pendulum chaos makes long traces sensitive to the last bit, which the
  fdlibm port (P4-D1) helps with.

### 2.4 Beam (elastic beam dynamics and modes)

From Chrono's Euler–Bernoulli beam element and modal analysis.

- **Claims.** Exact: cubic Hermite elements give the exact cantilever tip deflection
  `PL³/3EI` under a point load. Analytic: natural frequencies `(βₙL)² √(EI/ρAL⁴)` with
  `β₁L = 1.875`. Convergence: frequency error falls with element count at a known order.
  Energy ledger for free vibration with Newmark.
- **Contract gap.** Static deflection and mode shapes are not time-stepping results. Dynamics
  fit; statics and modes would want a `solve` alongside `step`, or modes as observables
  computed in `init`. The kernel would need a small symmetric eigensolver.

### 2.5 Later and larger

- **Peridynamics fracture (2D bond-based).** Particles with bonds that break: cracks without
  meshes. Claims: the effective modulus matches the micromodulus formula, wave speed, an
  energy ledger with broken-bond energy, and the Kalthoff–Winkler crack angle (about 70°) as
  reference data. Shares a lot with Particle Lab.
- **SPH fluid (2D weakly compressible).** Chrono's FSI-SPH demos include Poiseuille and
  Couette flow (analytic series solutions) and a dam break (Martin and Moyce's experiment).
  Costly per step, and accuracy claims are weak (SPH converges slowly), so it is a phase 5 or
  later stretch.

### 2.6 Component laws for `@simengr/equations`, not engines

As with EPANET's head-loss laws, some of Chrono's models are plain functions worth having in
the equations package: tyre force laws (Fiala, TMeasy, Pacejka Magic Formula), Bekker–Wong
pressure–sinkage and Janosi–Hanamoto shear for soft soil, and Hertz contact. A quarter-car or
single-wheel engine could follow later.

### Not worth taking

Full vehicles, 3D collision, ANCF elements, GPU paths, sensors, ROS, rendering and the
co-simulation frameworks. They are large, tied to C++ or the GPU, or not physics engines at all.

## 3. Fit with the methodology

| Practice                | Driveline       | Granular Lab           | Mechanism Lab      | Beam             |
| ----------------------- | --------------- | ---------------------- | ------------------ | ---------------- |
| Deterministic or seeded | Yes             | Seeded packings        | Yes                | Yes              |
| Ledger                  | Energy          | Energy with dissipated | Energy, drift      | Energy           |
| Exact or analytic claim | Several         | Several                | Several            | Several          |
| Statistical claim       | No              | Yes                    | No                 | No               |
| Allocation-free step    | Easy            | As Particle Lab        | Easy               | Easy             |
| Contract change needed  | None            | None                   | None for built-ins | Statics or modes |
| Nearest engine here     | Thermal Network | Particle Lab           | —                  | Heat Grid (1D)   |

## 4. Chrono as the reference implementation (P4-D11)

P4-D11 (option C) requires every engine outside the owner's field to agree with an
established reference implementation. For mechanical engines, Chrono is a natural reference,
and the owner chose it on 2026-12-17 (section 6, question 2):

- **PyChrono** installs from conda (`conda install projectchrono::pychrono -c conda-forge`;
  the `projectchrono/label/release` channel for the latest release), so a tool in `tools/`
  could produce reference traces for a scene, as epanet-js would for EPANET.
- Conda is heavier than an npm dev dependency, so the likely shape is reference traces
  recorded once and checked in, with the script that produced them and the Chrono version,
  rather than a CI job that installs Chrono each run.
- Chrono's ADAMS traces in `data/testing/joints/` are a second, independent reference for
  pendulum cases. They are in Chrono's repository under its BSD licence; that this covers
  reuse as test data should be confirmed before relying on it.
- Chrono itself solves with its own integrators, so agreement is within a tolerance, not bit
  for bit; the claim states the tolerance and the Chrono version.

## 5. Where it would fit

All of this is phase 5 (new engines) work, after phase 4's hosts. Each idea goes through the
admission criteria and the engine authoring guide, and step 7b's tools for new engines would
be used for the first time on one of them. Mechanical physics is in scope (concept E1:
"thermal, mechanical, statistical").

A sensible order: Driveline first (smallest, no contract change, closest to an existing
engine), then Granular Lab (reuses Particle Lab and the statistical tooling), then Mechanism
Lab, timed with the structured-model-input design EPANET needs.

## 6. Questions for the owner

1. **Which, if any, of these should enter phase 5?** Recommendation: Driveline and Granular
   Lab, in that order; Mechanism Lab once the structured model input is designed.
2. **Should PyChrono be the reference implementation for mechanical engines under P4-D11?
   Yes,** answered by the owner on 2026-12-17: through reference traces recorded with PyChrono
   and checked in with the script and Chrono version, not a conda install in CI. Recorded as an
   amendment to [ADR 0019](adr/0019-physics-review.md).
3. **Do the tyre and terramechanics laws belong in `@simengr/equations`?** Recommendation: not
   yet; only once an engine uses them.

## Sources

- [Project Chrono on GitHub](https://github.com/projectchrono/chrono): source, licence,
  changelog, tests and reference data; counted at `b9c7456`.
- [Project Chrono validation studies](https://www.projectchrono.org/validation/).
- [Release 10.0.0 announcement](https://groups.google.com/g/projectchrono/c/OGb3bWbCjbc).
- [PyChrono installation](https://api.projectchrono.org/pychrono_installation.html).
- Chrono tests named above: `src/tests/unit_tests/physics/utest_CH_shafts.cpp`,
  `src/tests/unit_tests/smc_contact/sequential/utest_SMC_cor_normal.cpp`,
  `utest_SMC_sliding_gravity.cpp`, `src/tests/unit_tests/dem/utest_DEM_mini.cpp`,
  `src/tests/unit_tests/joints/utest_JOINT_revolute.cpp`.
