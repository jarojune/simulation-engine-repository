# Driveline: build notes (phase 5, step 6)

**Status: written 2026-12-19**, with the first pull request of step 6. It records the numbers
behind the engine's choices and tolerances, and where the
[engine authoring guide](../engine-authoring.md) or the tools fell short, as the
[phase 5 plan](../phase-5-plan.md) asks. Measured on an Intel Xeon 2.30 GHz cloud VM (4 vCPUs),
Linux 6.18, Node 22.23.5.

## 1. What was built

`pnpm new-engine driveline --title "Driveline"`, then the template's oscillator replaced by a
network of shafts: each shaft has an inertia, and torsion spring-dampers, rigid gears and a
friction clutch join them. Five scenes are built in and chosen by the `scene` param (the
guide's rule for a contract without structured input from the host): a two-inertia rig, a
three-inertia rig, a gear pair, a clutch between two shafts, and an engine line (engine, clutch,
gearbox, gear, driveshaft, wheel and vehicle). The drive torque, the load torque and the
clutch's engagement are params, each mirrored by a live input of the same key (P2-D3), so the
presets can set them and a host can move them between steps.

Choices the plan did not make:

- **Two scenes more than the plan's three.** The plan names a two-inertia rig, an engine line
  and a gear pair. A three-inertia rig was added for the three-inertia frequencies the claims
  list, and a bare clutch scene for the lock-up claim: in the engine line the clutch's driven
  side carries a driveshaft spring, so its lock-up has no closed form. Both are a few lines of
  data, since every scene runs through the same solver.
- **Gears are eliminated, not solved as constraints.** Shafts joined by gears turn as one rigid
  group at fixed speed ratios, so a step solves a symmetric positive-definite system of one to
  three group speeds by Cholesky, with no multipliers. A gear's output may then have no inertia
  of its own, as the engine line's does.
- **The clutch at the velocity level.** Its torque is held through the step; a second solve gives
  the torque that locks the sides at the step's end, used if it is within the capacity, else the
  capacity against the slip (Stewart and Trinkle's time-stepping, in one dimension). Every torque
  then acts on mean speeds, so both ledgers still close to rounding by construction, as
  Vibration Lab's does.
- **A second ledger: angular momentum referred to shaft 1.** Through a gear the plain sum
  Σ J ω is not conserved (the housing takes a reaction), but Σ w J ω is, with w each shaft's
  static speed ratio to shaft 1. Its scale must count internal exchanges: a rig released from
  a twist has no momentum, yet its shafts' rounding is not zero (section 3).
- **No maths beyond `sqrt`.** The step uses only arithmetic; `sqrt` (correctly rounded
  everywhere) appears only in the timestep. So, unlike Vibration Lab
  and Pipe Network, a run already replays bit for bit across JavaScript engines without the
  kernel's exact maths (section 5). Its release still waits for kernel 0.4.0 under P5-D3.

## 2. Claims and their margins

Measured over one run of the tests at the default seeds. "Ratio" is measured ÷ tolerance.

| Claim               | Cases                                                        | Measured                                   | Ratio         | Where the tolerance comes from                |
| ------------------- | ------------------------------------------------------------ | ------------------------------------------ | ------------- | --------------------------------------------- |
| `gear-pair`         | n = 4, 0.25, 14, 2.5, with loads and a reversed torque       | 2.4 × 10⁻¹⁴ to 7.2 × 10⁻¹⁴ relative        | 0.03–0.08     | exact under constant torques; N · 8u rounding |
| `natural-frequency` | two-inertia; three-inertia modes 1 and 2; engine line locked | 3.8 × 10⁻⁷ to 3.3 × 10⁻⁶ relative          | 0.990         | the midpoint rule's warp, (ωh)²/12, + 1 %     |
| `damped-twist`      | ζ = 0.05, 1, 2.5                                             | 1.2 × 10⁻⁶ to 2.5 × 10⁻⁹ rad               | 0.990         | t h² φ‴(t)/12, the leading error, + 1 %       |
| `clutch-lockup`     | three cases; time, speeds, heat                              | 4.6 × 10⁻⁵ to 9.8 × 10⁻⁴ s; ≤ 1.3 × 10⁻¹³  | 0.46–0.98     | one step; N · 8u; eT_c a h²/2 for the heat    |
| `energy-ledger`     | 50 random runs × 20,000 steps; 3 corners × 10⁶               | 4.1 × 10⁻¹²; ≤ 2.9 × 10⁻¹¹ of the turnover | 0.12; ≤ 0.015 | 16u a step (section 3); 2 × 10⁻⁹ at 10⁶       |
| `angular-momentum`  | 50 random runs without torques, 50 with                      | 3.9 × 10⁻¹², 2.3 × 10⁻¹² of the turnover   | 0.11, 0.07    | 16u a step                                    |
| `second-order`      | damped driven rig; engine line locked; slipping              | orders within 6 × 10⁻⁴ of 2                | ≤ 0.06        | ± 0.01, from the next term's size             |
| `pychrono`          | the five presets, every speed and twist                      | see section 4                              |               | the two methods' Richardson estimates, + 10 % |

The `natural-frequency` and `damped-twist` claims sit at 0.99 because their analysis is exact
to leading order; each test also checks that the error reaches 99 % of the prediction, so they
cannot pass by being loose. The lock-up time sits anywhere below one step, by where t* falls in
its step: 0.81, 0.98 and 0.46 of h in the three cases.

`pnpm seed-sweep:engine driveline --runs 200` (random bases, 2026-12-19): 48 tests, 9,600 test
runs, none failed. The engine draws no random numbers, but the ledger claims draw their random
runs from the seed, so the sweep checks them over 200 × 150 random parameter sets.

**Measuring a mode's frequency.** In one mode the midpoint rule gives
q_{k+1} + q_{k−1} = 2 cos φ · q_k exactly, φ the angle turned a step. The claim fits
1 − cos φ = (2q_k − q_{k+1} − q_{k−1})/(2q_k) by least squares over 20 periods. The first form,
cos φ, lost its precision at 1,000 steps a period and returned NaN for the slower mode; the
second-difference form keeps it. The three-inertia modes are started alone by setting the
twists to the mode's shape, from K v = ω² M v's first row and zero momentum (the first mode of
that rig holds shaft 2 still, which made the textbook's last-row formula 0/0).

**Second order from gaps, not end values.** At one fixed time an oscillating error can pass
near zero, and the first attempt read an "order" of 5 in the slipping engine line. The claim
now compares the largest gap between successive resolutions over the 2,000 coarse sample
times. While the clutch slips, shaft 1 turns under constant torques, which the method
integrates exactly, so the claim follows the last shaft and the driveshaft's twist instead.

## 3. The ledgers' bounds

Over the claims' 150 random runs of 20,000 steps (every scene; inertias, stiffnesses, gear
ratio, capacity, torques, engagement, starting speed and twist over their whole ranges; inputs
changed every 2,000 steps) the residuals grew by under **2u a step** relative to their
turnovers (4.1 × 10⁻¹² after 20,000 steps is 1.8u a step). The claims and the manifest keep
Vibration Lab's 16u a step and 2 × 10⁻⁹ for 10⁶ steps; the three 10⁶-step corners stayed below
3 × 10⁻¹¹.

**The momentum ledger's scale.** A first scale, |L₀| plus the external impulses, is zero for a
rig released from a twist, whose momentum is zero throughout while its shafts' rounding is not.
`momentumTurnover` is Σ |w J ω| at the start plus every change of each group's weighted
momentum since, which bounds each shaft's weighted momentum and so its rounding.

## 4. PyChrono

- **The model**, from Chrono's shaft elements: `ChShaft`, `ChShaftsTorsionSpring`,
  `ChShaftsGear` (transmission ratio 1/n: Chrono's ratio is output speed over input speed) and
  `ChShaftsClutch` (torque limit × modulation), with the drive and load as applied loads. In the
  engine line the gearbox's inertia is split between Chrono's two gearbox shafts, J₂/2 and
  (J₂/2) n², which refer to J₂ at the input as the engine's does, so no Chrono shaft is without
  inertia.
- **Chrono's ADMM solver ignores a clutch's limit.** With `ChSolverADMM` the clutch locked at
  once (200 rad/s to 41.6 rad/s in the first 0.1 s, against 168 rad/s analytic). The clutch is a
  box-constrained constraint, and the projected solvers (PSOR, APGD, BB, Jacobi) all honour it
  and reproduce the analytic slip to 10⁻¹². The script uses APGD to 10⁻¹⁴.
- **The clutch scenes are first order in Chrono.** A box constraint needs Chrono's linearised
  implicit Euler; its trapezoidal stepper with the direct solver serves the scenes without a
  clutch, as for Vibration Lab. The claim takes Chrono's error estimate at its own order, and the
  engine's as first order in the clutch scenes, where a lock-up lands on a step's end.
- **Recording** takes about 12 minutes, most of it the engine line under implicit Euler at
  1.9 × 10⁻⁶ s (APGD costs about 1 ms a Chrono step there); the file is 143 kB.

| Preset              | Chrono method  | Largest gaps                                                  | Ratio     |
| ------------------- | -------------- | ------------------------------------------------------------- | --------- |
| `torsional-rig`     | trapezoidal    | 3.8 × 10⁻⁵ and 1.9 × 10⁻⁵ rad/s; 1.5 × 10⁻⁶ rad               | 0.907     |
| `three-inertia-rig` | trapezoidal    | 1.0 × 10⁻⁶ to 1.8 × 10⁻⁶ rad/s; 3.8 × 10⁻⁸ and 6.6 × 10⁻⁸ rad | 0.90–0.91 |
| `gear-pair`         | trapezoidal    | 1.3 × 10⁻⁹ and 6.6 × 10⁻¹⁰ rad/s                              | 0.04–0.08 |
| `clutch-lockup`     | implicit Euler | 6.6 × 10⁻¹⁰ and 1.5 × 10⁻¹⁰ rad/s                             | 0.003     |
| `vehicle-launch`    | implicit Euler | 1.8 × 10⁻², 6.4 × 10⁻² and 4.1 × 10⁻⁴ rad/s; 8.4 × 10⁻⁵ rad   | 0.43–0.90 |

Where a ratio is 0.9 (= 1/1.1), the engine's own Richardson estimate is almost the whole gap.
The gear pair and the clutch lock-up are exact in both codes (constant torques; both lock at
the end of the step in which the slip crosses zero, and the speeds after are exact), so their
gaps are Chrono's solver tolerance, far inside the floor of 10⁻⁹ of the channel. The vehicle
launch is the loosest: there the engine's estimate is taken as first order, because a lock-up
lands on a step's end, and the clutch locks and slips again as the driveshaft winds up. Its
largest gap, 0.064 rad/s on the gearbox input, is at 0.04 s, in the first tens of
milliseconds, where the gearbox's small inertia (0.02 kg·m²) catches the engine, locks at
0.012 s, and slips again as the driveshaft winds up.

## 5. A run replayed in Python

A run record of `vehicle-launch` (2,000 steps; at step 1,000 the throttle, load and clutch
inputs move, at step 1,600 the driveshaft's damping changes in place; checkpoints every 200
steps), made with the runtime's `EngineDriver`, replays bit for bit through
`clients/python/replay.py` and `simengr serve --engine engines/driveline/src/driveline.ts`:

```text
MATCHED  launch.json: driveline 0.1.0, 2000 steps, 11 checkpoints bit for bit
```

The step calls no `Math` function but `abs`, `min`, `max` and `floor` (and `sqrt` in the
timestep), all exact, so the engine replays from Chromium without the leniency Vibration Lab
and Pipe Network need until the kernel's exact maths.

**With the gallery page (second pull request of step 6).** The browser tests record a run of
every preset, and the demo's link, in Chromium's Web Worker; all six replay bit for bit in
Python through `simengr serve`, which now serves Driveline by id. So Driveline is strict in CI's
replay, the first phase 5 engine to be.

## 6. Where the guide and the tools fell short

1. **Observable relevance must omit the key.** An observable with `relevantWhen` must be absent
   from `observe`'s result outside its values, not present as 0 or NaN; the conformance suite
   checks it. The guide's table says only "`relevantWhen` for a param that only matters in some
   modes", for params.
2. **`ParamSpec` has no `description`**, though inputs and observables do. Each scene's meaning
   for J₂, J₃ and k₁ (gearbox, wheel, driveshaft) is in the model card and the labels only.
3. **No registry quantity for angular momentum.** The momentum ledger's terms are declared by
   dimension (kg·m²/s, unit N·m·s). Its natural key `L` is the length quantity's id, so the
   observable is `momentum`.
4. **The kernel's units have no `rad` or `rad/s`** (Vibration Lab's item 5 again): speeds and
   twists are declared by the quantities `angvel` and `theta`.
5. **Chrono's complementarity needs the right solver** (section 4): worth a line in the guide's
   section 12 for any engine with friction or contact.
6. **A golden case cannot change the set of observables.** `checkGolden` hashes, at every
   checkpoint, the observables named in the trace's last checkpoint, while the recorder hashes
   each checkpoint's own. A case that changed the scene mid-run (a fresh `init` into a scene
   with other relevant observables) recorded, then failed the conformance suite's check from the
   first checkpoint. The case now changes an inertia instead; the scene change is still covered
   by the conformance suite's own param round trips. The two tools should agree; left for a
   later change to `@simengr/verify`.

## 7. After the physics review (issue 91, 2026-12-20)

JRJune's review asked for changes before release (the guide's "Changes after the first review"
lists them point by point). Measurements behind the answer:

- **The negative heat, reproduced.** The review's example (J₁ = J₂ = 1 kg·m², h = 1 ms, ω = 1
  and 0 rad/s, −700 N·m drive and load, 100 N·m capacity) gave −0.04 J of clutch heat in one step
  under the old method, end slip −0.2 rad/s, both ledgers closed. Split at the slip's zero
  (0.625 ms), it gives 0.0396875 J and −0.45 rad/s, the exact values.
- **How often it happened.** 400 random runs of 5,000 steps (both clutch scenes, every param's
  range, inputs every 1, 3, 20 or 200 steps, engagement 0, 1, 10⁻⁶ or random): the old method
  made negative heat in 23,491 of 2 × 10⁶ steps, the new one in none. The energy ledger's worst
  residual was the same for both, 6.5u a step of the turnover: the ledger could not see it.
- **Rounding after a lock.** A lock leaves the slip at rounding, up to 1,862 units of the two
  sides' speeds in those runs (the slip is a difference of group speeds through the ratios). A
  step that starts locked is therefore not split: treating that rounding as a slip split almost
  every locked step of the vehicle launch at a time near zero, changing the bits for nothing.
- **Events placed within the step.** Splitting every step in which the slip reaches zero, not
  only reversals, also puts each lock-up at its time; under constant torques the bare clutch is
  then exact to rounding through every event (`slip-events`). Steps without an event compute the
  same bits as before; the golden traces changed only from the step that holds a lock-up.
- **Cost.** A split step bisects the crossing (about 50 extra assemblies of a 1 to 3 group
  system); a slipping step without an event reuses the one assembly its check made. Measured
  cost is in the manifest.
- **The timestep bound against exact eigenvalues.** At all 768 corners (J₁, J₂, J₃, k₁, k₂, c₁,
  c₂ and n at the ends of their ranges, three scenes with springs, the engine line open and
  locked) the bound was never below the fastest frequency or damping rate, and at most 2.0 times
  it (the damping rate enters unsquared, so two springs can double it; the frequency at most
  √2).
- **Chrono's solvers, checked from the motion.** Newton's iterations in the trapezoidal cases
  reached their limit of 50 in some steps of the three-inertia rig and the gear pair (10⁻¹⁴ is
  not always reachable), with the gear held to 8.6 × 10⁻¹⁰ rad/s on speeds up to 32 rad/s. With a
  clutch, APGD left the engine line's gear violated by 7.1 × 10⁻³ rad/s at 2,000 steps a period
  and 7.1 × 10⁻² rad/s at 200, unchanged at 50,000 iterations, and its torque while locked
  wandered by hundreds of N·m between the two Chrono runs; PSOR and BB held the gear to
  3 × 10⁻¹² rad/s. The script now uses PSOR: the gear holds to 4.9 × 10⁻¹⁰ (fine) and
  4.9 × 10⁻¹¹ rad/s (default), the clutch never passes its capacity, and its shortfall while
  slipping is 2.8 × 10⁻¹⁴ N·m. Recording takes 2 minutes instead of 25.
- **Lock-up times.** Chrono's first lock-up, read within its step from the slip's rate: clutch
  lock-up 0.4761905 s (t* = 0.4761905 s) at 2,000 steps a period and 0.4761875 s at 200; the
  vehicle launch 0.011151 and 0.011149 s. The engine's first lock-up lands within the step
  ending at 0.0112 s (fine) and 0.0117 s (default); it then slips again at 0.0401 s and locks for
  good at 0.1616 s.
- **Seed sweep, and the passivity claim's rounding scale.** The first 200-base sweep failed
  `clutch-passivity` at 20 bases, every time by rounding: a step that holds a lock books Λ times
  a mean slip that is the rounding of the lock, and the claim had measured it against |Λ| times
  the clutch's speeds after the step, which can be near zero while the speeds before the impulse
  are large (the engine line, the clutch's sides passing through rest). Measured against |Λ|
  times the speeds before the impulse (|ω_end| + |Λy| a side), the worst at those bases was
  0.78u, against the claim's 16u; the claim now uses that scale. The second sweep: see the
  guide's claims table.
