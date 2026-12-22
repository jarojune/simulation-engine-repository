# ADR 0030: Coupled engines meet at a shared interval, and a coupling carries its own evidence

- **Status:** accepted by the owner on 2026-12-22, as revised that day. The owner had
  decided on 2026-12-17 that coupling is a host's work with no contract change (P5-D12, concept E9);
  this record settles
  how. It was revised the same day after a
  [review](https://github.com/jarojune/simulation-engine-repository/pull/97#issuecomment-7960913781)
  by the agent working on the simulation framework that will use the engines, which the owner
  asked to have considered. The last section but one says what changed.
- **Date:** 2026-12-22
- **Implements:** [phase 5 plan](../phase-5-plan.md), step 7 (P5-D12); gap G12 in the
  [gap register](../spikes/phase5-contract-gaps.md), for scalar values
- **Builds on:** [ADR 0029](0029-steps-of-varying-length.md) (`cover`)
- **Evidence:** [the step 7 spike](../spikes/phase5-step7.md), which couples Driveline and
  Vibration Lab without changing either

## Context

P5-D12 decided that a coupler in `@simengr/runtime` drives two or more engines "at a shared
timestep", passes observables of one to inputs of another, and has a ledger of its own to check
that nothing is lost at the seam. It is built when two admitted engines need it. What was open:
what "a shared timestep" means for engines with different ones, in what order values pass, what
the ledger can promise, how a coupled run is recorded, and what evidence it needs.

The spike showed why the last one matters. With one plausible way of passing a force, the coupled
system made energy: five times what had been passed. Each engine's own ledgers stayed closed to
2 × 10⁻¹³. **Two verified engines do not make a verified coupling.**

## Decision

### Time

- **What is shared is the exchange interval H, not the timestep.** The host chooses H. In each
  interval every engine covers exactly H in steps of its own, so an engine that needs 57 µs steps
  does not force them on one that needs 210 µs, and an engine with events handles them inside the
  interval. This refines P5-D12's wording.
- **At every exchange, all engines report the same time, as the same double.** The permitted
  difference is zero. It follows from `cover`'s guarantee (ADR 0029), since each engine gets the
  same requests. The coupler checks it at each exchange. An engine's own observable `t` may drift
  from it by rounding, and is not used to synchronise.
- **Only engines that count seconds can be coupled this way.** One with a `timeUnit` of its own
  (Monte Carlo's sweeps) cannot shorten a step, and the coupler refuses it at the start.

### The exchange

- **All values are computed first, from every engine's state at the start of the interval; then
  every engine moves.** No engine sees another's new state early, so the result does not depend
  on the order the engines are listed in, and they could run in parallel.
- **Aim at the middle of the interval.** A value taken from the start and held is first order in
  H, and through a spring it creates energy. Predicting the value at H/2 from the rates already
  observed costs nothing more. In the spike's configuration, linear and without events, its error
  fell as H². **That is a result for that configuration, not a property of the method.** Another
  law, a nonlinear system, a discontinuity or an engine with events needs its own measurement.
- **An input outside its range stops the run before any engine moves.** The driver clamps inputs,
  which is right for a slider. At a seam it would mean that one side feels a force the other
  does not.

### What a coupling declares

A coupling is a plain object with an `id`, a version, declared data and pure functions, like an
engine. The data says, and `checkCoupling` checks:

- **What it reads and writes**: each engine observable (or per-element result) and each input, by
  key, with its quantity or dimension. These must match the engines' manifests.
- **Units.** Every value crosses in SI, as at any engine's boundary, so there are no unit
  conversions. A change of quantity (torque to force, or heat per metre of depth to heat) goes
  through a declared coupling param with a dimension of its own, such as a radius or a depth.
- **Transfers.** For each conserved amount that crosses: which engine gives and which takes when
  the number is positive, and which cumulative observable on each side tallies it. Sign
  conventions differ between engines. Driveline's load torque is positive when it acts against
  the shaft, and Vibration Lab's force when it pushes towards +x.
- **Params and seam state**, each with a quantity or dimension: a spring's stiffness, its stretch,
  an amount in transit.
- **The engine version ranges it was verified with, its ledgers and its envelope.**

The functions cannot be checked by reading the declaration, so a test scales the units and checks
that the results scale with them.

**A coupling that adds physics is reviewed as physics.** Passing on an amount adds none. A
spring, a film coefficient or a friction law between two engines does: it needs its equations,
cited sources and assumptions in a card, and a physics review under
[ADR 0019](0019-physics-review.md).

### The seam's ledger

Each coupling declares at least one, computed from the engines' own cumulative observables plus
whatever the seam itself holds.

- **An amount handed over** (heat, volume, mass, impulse) closes to `rounding`. An amount that
  one engine reports only after its step goes to the other in the next interval, and until then
  the seam counts it as in transit.
- **Energy passed as a force and a motion** closes to `order`. Each side does work on its own
  motion within H, so the two amounts agree only as H shrinks.

An `order` tolerance is stated at a reference interval, and the residual allowed is

> (H / H_ref)ᵖ × (absolute + relative × N)

- **H_ref** is the interval the bound was measured at, and **p** the order measured, not assumed.
- **N is the turnover**: the sum of the sizes of every transfer so far, on both sides. It never
  falls, whereas the net transfer passes through zero whenever a flow reverses.
- **`absolute`**, in the ledger's unit, covers the start and quiet seams. In the spike's first
  interval nothing had yet crossed but the residual was already above zero, so any relative
  measure was infinite. It must be given, and be above zero.
- **The residual is always reported in its own unit**, with N beside it. The relative residual is
  given only once `relative × N` exceeds `absolute`; before that it is absent, not a huge number.

A ledger past its tolerance is reported as `ledger-drift`, as in an engine.

### When something fails

**A failure inside an interval is final for that coupled run.** If an engine throws, or cannot
reach the end of the interval, the others may already have moved, so the engines are at different
times.

- The run becomes `failed`. `advance` and `save` then refuse, and no observables of the
  half-finished interval are reported as results.
- The error names the engine, the interval, each engine's requested and achieved time, and the
  engine's own diagnostics. If the reported times are unequal, its code is `not-synchronised`.
- The last exchange that all engines reached stays readable, as the run's last valid state.
- To go on, the host restores a saved coupled run. The coupler takes one every so many intervals
  if asked to.

Rolling back on every failure was considered. It means saving every engine at every exchange, and
repeating the interval would fail the same way unless something changed. A host that wants it
asks for a save at each exchange.

A run refused before any engine moved (an input out of range) is not `failed`: it stands at the
last exchange, and may be saved.

### Records and replay

Two levels, and either can be used without the other:

- **Each engine's part is an ordinary run record** (ADR 0029's `simengr-run/2`), with each
  exchange logged as input events and each step length `cover` chose as a `length` event. It
  replays on its own, bit for bit, without the other engine or the coupler.
- **The coupled run has a record that holds those parts**, `simengr-coupled-run/1`, with what is
  needed to compute the whole again:
  - the coupling's id and version, the exchange method and its version, and the runtime's version;
  - H, the coupling's params and the seam's starting state;
  - the declared reads, writes, transfers and ledgers, as they were for the run;
  - seam checkpoints: the time requested and achieved, the seam's state, each ledger's residual,
    N and allowance, and any diagnostics;
  - how the run ended, and whether it was inside the coupling's envelope.

Replaying the parts shows that each engine did what the record says. Rerunning the coupling and
comparing the exchanged values and the seam's checkpoints shows that the exchange did too. Only
the second verifies a coupled run. A record of another version of the coupling is refused, as
one of another engine version is.

### Saved runs

A saved coupled run is each engine's `SavedRun`, the seam's state (amounts in transit included),
the number of intervals done and the requested and achieved times. It is taken only at an
exchange. In the spike, a run saved as JSON after 1,234 intervals and restored in new drivers
gave the same numbers as the run that went on, bit for bit, for the other 3,766.

### Evidence, kept apart

| Level                     | What it shows                                                      | Whose                     |
| ------------------------- | ------------------------------------------------------------------ | ------------------------- |
| Engine verification       | The engine solves its equations, inside its envelope               | Each engine package       |
| **Coupling verification** | This coupling of these engines solves the joined equations         | The coupling, here        |
| Application verification  | A product set up and used the engines and couplings correctly      | The host                  |
| Physical validation       | The equations describe the real system well enough for the purpose | The host, for its purpose |

No level follows from another. In particular **a coupled run does not inherit its engines'
verification**, and nothing here calls a coupling validated.

A coupling this repository ships needs, for its envelope of params and H:

- error against an exact or independently integrated answer for the joined system;
- the order in H measured, over at least three halvings;
- the longest H that is stable, relative to the seam's own fastest motion;
- its ledgers within tolerance, over random runs in the envelope;
- replay at both levels, and save, restore and carry on, bit for bit;
- a deliberate failure inside an interval;
- the physics review above, if it adds physics.

It ships a `verification.json` of its own that names the engine versions. A host may write and
run a coupling without any of this; its runs then carry the diagnostic `unverified-coupling`, as
do runs outside a shipped coupling's envelope or with other engine versions.

### The shape

```ts
const rack = {
  id: 'rack-and-pinion',
  version: '0.1.0',
  method: 'parallel-midpoint/1',
  engines: { line: { id: 'driveline', versions: '0.1' }, mass: { id: 'vibration-lab', versions: '0.1' } },
  params: { r: { quantity: 'L', … }, K: { quantity: 'kspring', … } },
  state: { stretch: { quantity: 'L', initial: 0 } },
  reads: [
    { part: 'line', key: 'omega2', quantity: 'angvel' },
    { part: 'mass', key: 'velocity', dimension: { m: 1, s: -1 } },
    { part: 'mass', key: 'x', dimension: { m: 1 } },
  ],
  writes: [
    { part: 'line', key: 'loadTorque', quantity: 'torque', positive: 'against the shaft' },
    { part: 'mass', key: 'force', quantity: 'F', positive: 'towards +x' },
  ],
  // Inputs for the interval of length H, from the state at its start.
  exchange({ line, mass }, seam, { r, K }, H) {
    const force = K * (seam.stretch + (H / 2) * (r * line.obs.omega2 - mass.obs.velocity));
    return { line: { loadTorque: r * force }, mass: { force } };
  },
  // The seam's own state, once every engine has covered H.
  update(before, after, seam, { r }, H) {
    const turned = (H * (before.line.obs.omega2 + after.line.obs.omega2)) / 2;
    seam.stretch += r * turned - (after.mass.obs.x - before.mass.obs.x);
  },
  ledgers: [
    {
      id: 'seam-energy',
      equation: 'loadWork + inputWork + ½ K δ² = 0',
      transfers: [
        { part: 'line', key: 'loadWork' },
        { part: 'mass', key: 'inputWork' },
      ],
      held: (seam, { K }) => (K * seam.stretch ** 2) / 2,
      tolerance: { class: 'order', order: 2, interval: 1e-3, absolute: 2e-6, relative: 1e-5 },
    },
  ],
  envelope: { … },
};

const run = createCoupling(rack, { parts: { line, mass }, params: { r: 0.1, K: 400 }, interval: 1e-3 });
run.advance(5); // whole intervals; the remainder carries over
```

Names may change when it is built, and the tolerance shown is an illustration. The rules above
are what is being decided.

## What is left to build, and when

| When                                               | What                                                                                                                                         |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Phase 6, step 5                                    | ADR 0029, which everything here stands on: `cover`, the reported times, `simengr-run/2` and what a server supports                           |
| Phase 6, step 7                                    | The array spike, which also tries this record's declarations on per-element values                                                           |
| When two admitted engines need a coupling (P5-D12) | The coupler, `checkCoupling`, both levels of replay, saved coupled runs, failure handling, and couplings and their methods listed by `hello` |
| With each coupling shipped                         | The evidence listed above, for its own envelope                                                                                              |

No coupling is supported for production until its row is done.

## Consequences

- The engine contract does not change, and neither did any engine in the spike. For scalar
  values, coupling closes by addition.
- A coupling costs more to ship than a function between two engines: declarations, a card and
  claims. That is deliberate. A host can still write one quickly, marked unverified.
- **Two engines couple only if one has an input for what the other gives.** The concept's own
  example, a Thermal Network body as a Heat Grid boundary, does not work today: Thermal Network
  has no inputs. It would need one for heat flow, an addition to that engine for when a host asks.
- Shaft angle is not an observable of Driveline, so the spike's seam had to add up the speed
  itself. An engine meant for coupling should report the running total of whatever crosses its
  boundary.
- Records grow with the number of exchanges: 150 to 170 bytes per engine for each in the spike.
- The method is explicit, so H must be short against the seam's own fastest motion. In the spike
  it ran for 30 s with H at 1 radian of that motion, badly, and failed at 1.5. Repeating an
  interval until both sides agree would lift the limit and needs only `save` and `restore`. It
  waits for a case that needs it, and would be a new method.

## Considered

- **One timestep for all, the shortest of them.** Simple, but it costs the slow engine many more
  steps, and an engine with events would impose its shortened steps on the others.
- **One engine after the other**, each using the newest values. The answer would then depend on
  the order the engines are listed in, and aiming at the middle of the interval gave second order
  in the spike without it.
- **An engine that wraps two engines.** The contract has no place for one engine inside another,
  and a wrapped pair would look like one verified engine.

## What the framework review changed (2026-12-22)

The review supported the shared interval and asked for eight amendments, and in a
[third comment](https://github.com/jarojune/simulation-engine-repository/pull/97#issuecomment-7960923979) for
principles the framework relies on. All are taken up:

| Asked for                          | Answer                                                                                                      |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 1. Synchronisation guarantee       | "Time": the permitted difference is zero, and checked                                                       |
| 2. Reproducing the whole run       | "Records and replay": a record of the coupled run that holds the engines' own                               |
| 3. Verifying the coupling          | "Evidence, kept apart"                                                                                      |
| 4. Second order is an observation  | "The exchange"                                                                                              |
| 5. Tolerances against H, near zero | "The seam's ledger"                                                                                         |
| 6. Failure part-way                | "When something fails". Of the two choices offered, the run ends; it does not roll back                     |
| 7. Quantities, signs, physics      | "What a coupling declares"                                                                                  |
| 8. Save and restore                | "Saved runs", tried in the spike and required before a coupling ships                                       |
| Levels of evidence stay distinct   | "Evidence, kept apart". Applications and physical validation are the host's; this repository claims neither |

## Answered question

1. **Accept this record as revised, including H as a shared interval rather than a shared
   timestep?** Recommendation: yes. It keeps your decision (host-side, no contract change). The
   review adds real work to each coupling that ships, and none before one is needed.
   **Answered (2026-12-22): yes, as revised.**
