# Steps of varying length and coupling: the spike (phase 5, step 7)

**Status: written 2026-12-22**, with the pull request that proposes
[ADR 0029](../adr/0029-steps-of-varying-length.md) and
[ADR 0030](../adr/0030-coupling-engines-in-the-runtime.md). It is throwaway code in
`tools/phase5-step7/`; nothing in a package or an engine changed. Run on Node 22.24.0, on a cloud
VM. Nothing here depends on the machine's speed.

```sh
pnpm exec tsx tools/phase5-step7/step-lengths.ts
pnpm exec tsx tools/phase5-step7/coupling.ts
```

The agent working on the simulation framework that will use the engines reviewed both ADRs the same
day. The prototype was changed to match the revised ADR 0029, and sections 2.1, 2.2 and 3.1 were
added; every number here is from the revised code.

**What it found, in short.** Both designs work as additions. Four details came from running them,
not from paper: the shortest step needs a floor, `advance` must not ask an engine about a step it
may not take, a value passed at a seam should be the one for the middle of the interval, and a
seam must refuse an input the driver would clamp.

## 1. How it was built

- **`event-tank.ts`**: a toy engine with the events EPANET stage 2 needs. A level switch turns a
  pump on and off, and the demand follows a repeating pattern. `step` splits itself at each
  event, and `maxStep` returns the time to the next. Flows are held between events, so without
  its orifice the tank has an exact answer; with it, the method is first order.
- **`landing.ts`**: the driver's part. It wraps an engine so that each step has the length ADR
  0029 gives it. `EngineDriver`, run records, `replay` and `ProtocolServer` run unmodified. The
  length the host chose goes through an action, since records log actions already; the ADR
  gives it an event of its own.
- **`coupling.ts`**: Driveline's two-inertia rig drives Vibration Lab's mass as a rack and
  pinion, through a spring. The host loop reads `omega2` and `velocity` and sets `loadTorque` and
  `force`.

## 2. Steps of varying length

| Question                                                                | Result                                                                                                                              |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Do fixed-step engines change?                                           | No. All nine give the same run record through the new stepping code, bit for bit (300 steps each)                                   |
| Are events on time? (10 days, 181 events, 3,600 s step)                 | With `maxStep`, all 181 end a step, at the closed form's times. Without it, all 181 still happen, within 1.2 × 10⁻¹⁰ s              |
| Does the ledger close either way?                                       | Yes: 1.1 × 10⁻¹¹ and 1.6 × 10⁻¹¹ m³                                                                                                 |
| How far apart are the two with the orifice? (level after a day)         | 3.0 × 10⁻⁴ m at 3,600 s, where the method's own error is 4.5 × 10⁻² m; the error halves with the step in both                       |
| Does time add up?                                                       | Not in today's `advance`: asked for 86,400 s it stops at 68,400 s, since it counts shortened steps as whole. Counting time fixes it |
| Does splitting `advance` change the steps?                              | No: 5 days in random pieces, 200 times, always the same steps                                                                       |
| Do records replay? (60 `cover` calls of random length, changing inputs) | Yes, all 43 checkpoints, directly and through the protocol                                                                          |
| And on a host that ignores `maxStep`?                                   | No, and the replay says so at step 5, on `t`                                                                                        |

The closed form and the engine do the same arithmetic between events, so the exact agreement of
event times shows that steps land where they should, not that the method is accurate.

**The floor.** A host that stops one part in 10¹⁵ short of each event leaves the engine a step too
short to matter. Without a floor, 394 of 400 steps were like that and the run passed 3 events.
With a floor of 10⁻⁹ of the timestep it passed 150, and the ledger closed to 1.0 × 10⁻¹¹ m³.

**Asking without stepping.** On `pipe-network`, applying new inputs without stepping changed
`demand` straight away. Solving for them and then changing the inputs again left all eight flows
of the next step different in their last digits (up to 5 × 10⁻¹⁵, relative), because the solve
started from another point. Records are compared bit for bit, so `advance` must take a step only
once it is sure of it.

**Shorter steps on the engines we have.** Every preset of every engine, 20 runs of 300 steps, each
step a random 0.01 to 1 of the engine's timestep:

| Engines                                                                                                                     | `t` against the sum of the steps | Ledgers                                                                        |
| --------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------ |
| The seven that count seconds (Driveline, Heat Grid, Particle Lab, Pipe Network, Piston Lab, Thermal Network, Vibration Lab) | Equal to 2.2 × 10⁻¹⁵ relative    | All close; the largest residual is 13 % of its tolerance (Heat Grid's entropy) |
| Monte Carlo (sweeps), Quanta Exchange (hop attempts)                                                                        | Off by a factor of about 2       | None declared                                                                  |

The last two always do at least one whole sweep or hop, whatever `dt` says, so their steps cannot
be shortened.

### 2.1 The time reached

20,000 requests, `advance` and `cover` chosen at random, from 10⁻⁸ s to 3,600 s, a fifth of them
within 10⁻¹² of 3,600 s. Three engines were given the same requests:

| Engine, timestep        | Steps      | Time reported by `cover`, against the time requested | Engine's own `t`, relative |
| ----------------------- | ---------- | ---------------------------------------------------- | -------------------------- |
| Tank, 3,600 s           | 15,287     | The same double, every time                          | 3.4 × 10⁻¹⁵                |
| Tank, 700 s             | 33,004     | The same double, every time                          | 5.0 × 10⁻¹⁵                |
| Vibration Lab, 0.7854 s | 21,546,340 | The same double, every time                          | 2.6 × 10⁻¹⁰                |

All three reported the same times as each other, up to 1.7 × 10⁷ s, and no step was longer than
the timestep. The last column is why the driver reports the time achieved itself: 2.6 × 10⁻¹⁰ of
that run is 4 ms.

### 2.2 When time cannot move

**Long runs.** The tank with a 1 s step, started late, for 20,000 steps:

| Started at | Steps that left the clock unmoved, with a floor of 10⁻⁹ of the step alone | With the floor of 4 units in the last place as well |
| ---------- | ------------------------------------------------------------------------- | --------------------------------------------------- |
| 10⁶ s      | 0                                                                         | 0                                                   |
| 10⁹ s      | 90                                                                        | 0                                                   |
| 10¹² s     | 154                                                                       | 0                                                   |
| 10¹⁶ s     | 10,123                                                                    | 10,000                                              |

At 10¹⁶ s the numbers near `t` are 2 s apart, so a 1 s step cannot be counted. There `cover`
refuses to start. The runs above used `tick`, which takes the steps it is told to.

**Dense events.** A level switch with almost no gap between on and off, asked to cover a day:

| Gap    | Result                                                     |
| ------ | ---------------------------------------------------------- |
| 10⁻² m | Reached, 1,526 steps                                       |
| 10⁻⁴ m | Reached, 151,214 steps                                     |
| 10⁻⁶ m | Stopped after 10,000 steps, at 37.5 s, 5 ms of computing   |
| 10⁻⁹ m | Stopped after 10,000 steps, at 0.0375 s, 5 ms of computing |

The volume ledger stayed closed to 4 × 10⁻¹⁰ m³ in all four.

**Today's readers.** The protocol server accepts `advance` with `"exact": true` and ignores it: it
reached 0.00942 s when asked for 0.01. It answers `unknown-op` to `cover`. The run record check
accepts an unknown field in `simengr-run/1` and refuses `simengr-run/2`. `simengr sweep`'s reader
refuses a file with `end`.

## 3. Coupling two engines

Driveline's own timestep here is 57 µs and Vibration Lab's 209 µs. Each covered every exchange
interval H in steps of its own. The reference integrates the whole system's equations with RK4 at
5 µs. Errors after 5 s; the seam's energy residual is the largest during the run, over the largest
work done on the mass.

| H       | Force from the interval's start: position error | Seam energy | Force from its middle: position error | Seam energy |
| ------- | ----------------------------------------------- | ----------- | ------------------------------------- | ----------- |
| 8 ms    | Stopped at 2.51 s: force past 10 N              |             | 2.6 × 10⁻⁴ m                          | 3.6 × 10⁻²  |
| 4 ms    | Stopped at 4.90 s: force past 10 N              |             | 6.8 × 10⁻⁵ m                          | 8.7 × 10⁻³  |
| 2 ms    | 1.0 × 10⁻³ m                                    | 5.0         | 1.7 × 10⁻⁵ m                          | 2.1 × 10⁻³  |
| 1 ms    | 3.8 × 10⁻⁴ m                                    | 3.6         | 4.3 × 10⁻⁶ m                          | 5.2 × 10⁻⁴  |
| 0.5 ms  | 1.7 × 10⁻⁴ m                                    | 2.1         | 1.1 × 10⁻⁶ m                          | 1.3 × 10⁻⁴  |
| 0.25 ms | 7.7 × 10⁻⁵ m                                    | 1.1         | 2.6 × 10⁻⁷ m                          | 3.3 × 10⁻⁵  |

- **The middle of the interval matters more than a short interval.** With the force from the
  start, the seam makes energy: at 2 ms, five times what the mass was given. The error halves
  with H at best. With the force predicted for the middle it falls fourfold, and the energy
  residual with it.
- **Each engine's own ledgers saw nothing wrong** (2 × 10⁻¹³ of turnover in every run). Only a
  ledger at the seam shows the first scheme's fault, which is why ADR 0030 requires one.
- **What is handed over as an amount closes exactly.** The impulse Driveline reports matches the
  one the seam sent to 4 × 10⁻¹⁶ N·m·s, and the two engines ended every interval at the same
  double.
- **Clamping would have hidden the first scheme's growth.** Vibration Lab's force input stops at
  10 N. The spike checks for it and stops.
- **Each side replays alone.** Recorded as ordinary runs (H = 1 ms, 5 s), both match bit for bit
  without the other. Records are 847 kB and 767 kB: 169 and 153 bytes per exchange.
- **What the engines lack.** Driveline reports no shaft angle, so the seam adds up the speed.
  Thermal Network has no inputs at all, so the concept's example of coupling it to Heat Grid
  cannot be built yet.

### 3.1 The coupled run as a whole

- **Rerun and restored.** The whole run repeats bit for bit. Saved as JSON after 1,234 of 5,000
  intervals and restored in new drivers, it carried on with the same speeds, positions, stretch
  and residual for the other 3,766.
- **The ledger near zero.** In the first interval nothing has crossed the seam and the residual is
  already above zero, so a relative residual is infinite, against the net work or the turnover.
  Over the run, the worst residual is a good measure in joules and falls as H²:

| H      | Worst residual | Share of the turnover at the end (0.28 J) |
| ------ | -------------- | ----------------------------------------- |
| 2 ms   | 3.7 × 10⁻⁶ J   | 1.3 × 10⁻⁵                                |
| 1 ms   | 9.3 × 10⁻⁷ J   | 3.3 × 10⁻⁶                                |
| 0.5 ms | 2.3 × 10⁻⁷ J   | 8.3 × 10⁻⁷                                |

- **How long an interval holds.** The seam's own frequency, from its stiffness and the two sides'
  inertias, is ω = 28 rad/s. Over 30 s, with the force from the middle, the worst residual was
  7 % of the largest work passed at ωH = 0.25, 41 % at 0.5 and 150 % at 1. At 1.5 and above the
  force left its range within a second.

## 4. Not tried

- An engine whose events depend on an iterative solve. Phase 6, step 6 (`pipe-network` stage 2) is
  the real test, with its go/no-go.
- Arrays across a seam (phase 6, step 7), and repeating an interval until both sides agree.
- A coupling with a nonlinear law, a discontinuity or an engine with events. The second order
  measured here is for a linear system without events.
- A failure inside an interval, and the coupled record's format.
