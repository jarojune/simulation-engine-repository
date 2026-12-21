# Driveline's reference traces

`pychrono.json` holds traces of the five presets, each at two of the engine's resolutions,
computed by [Project Chrono](https://projectchrono.org) through PyChrono (P4-D11, P5-D9). The claim
`driveline/pychrono` in [`../src/reference.test.ts`](../src/reference.test.ts) compares the
engine with them in CI, which needs no Chrono.

- **Recorded by** [`tools/references/driveline-pychrono.py`](../../../tools/references/driveline-pychrono.py).
  The file names the script's SHA-256, and a test checks it, so a changed script needs a new
  recording.
- **Chrono version:** the file's `chronoVersion`. The checked-in file was recorded on
  2026-12-20 with `pychrono` 11.0.0.dev20363 from the `projectchrono` conda channel, Python
  3.12, Linux x86-64.
- **The Chrono model:** Chrono's own shaft elements. A `ChShaft` per shaft, with its inertia
  and starting speed and angle; `ChShaftsTorsionSpring` (stiffness, damping) for each
  spring-damper; `ChShaftsGear` with transmission ratio 1/n; `ChShaftsClutch` with the capacity
  as its torque limit and the engagement as its modulation; the drive and load torques as the
  shafts' applied loads. In the engine line the gearbox's inertia is split between Chrono's
  input and output shafts as J₂/2 and (J₂/2) n², which the gear holds together as J₂ referred
  to the input, as the engine has it.
- **Integrators:** without a clutch, `ChTimestepperTrapezoidal` with the sparse QR solver and
  its Newton iterations asked for rounding (as for Vibration Lab); with a clutch, which is a
  box-constrained friction constraint, Chrono's linearised implicit Euler with `ChSolverPSOR`
  asked for 10⁻¹⁴. (`ChSolverADMM` ignores the clutch's limit and locks it at once;
  `ChSolverAPGD`, used until the physics review, honours it but left the engine line's gear
  violated by 0.07 rad/s at the default resolution, however many iterations it had.)
- **Channels:** the time `t`, every shaft's speed the engine reports (`omega1`, `omega2`,
  `omega3`) and every spring's twist (`twist1`, `twist2`); with a clutch also its slip, the
  torque it passes to its driven side and the heat it has made (Σ |torque × slip| × step over
  Chrono's steps). Each has Chrono's error estimate at every sample. The scenes with a clutch
  are sampled every 2 ms, the others every 10 ms or more.
- **Events and constraints:** each case with a clutch records its first lock-up time and an
  error estimate for it. Each case records how well Chrono met its constraints, read from the
  motion rather than from its solvers' tolerances: the gear's largest violation, the clutch's
  largest torque past its capacity, and its largest shortfall from it in a step that slipped one
  way throughout. (Newton's iterations in the trapezoidal cases sometimes reach their limit of
  50, since 10⁻¹⁴ is not always reachable; these residuals show what they reached.)
- **Resolution:** the engine at 2,000 steps a period and a longest step of 10⁻⁴ s (`fine`), and
  at its defaults, 200 steps a period and 10⁻³ s (`default`); Chrono at a step 32 times smaller
  than the engine's, and once more at 16 times smaller for its error estimate (a third of the
  difference for the trapezoidal rule, which is second order; the whole difference for implicit
  Euler, which is first order).

To record again (CI does not; P5-D9's re-recording job is a later step). It takes about 2
minutes:

```bash
micromamba create -p ./chrono -c projectchrono -c conda-forge pychrono python=3.12
./chrono/bin/python -I tools/references/driveline-pychrono.py          # writes pychrono.json
./chrono/bin/python -I tools/references/driveline-pychrono.py --check  # compares, writes nothing
```

Without a clutch the engine's implicit midpoint rule and Chrono's trapezoidal rule are the same
map on these linear systems, so the comparison checks two independent implementations of one
method. With a clutch the methods differ (the engine's velocity-level midpoint step, split where the
slip reaches zero, against Chrono's implicit Euler with a complementarity solver), and both
converge to the same motion. This is numerical verification against another code, not physical
validation.
