# ADR 0030: Coupled engines meet at a shared interval, each taking its own steps, and the seam has a ledger

- **Status:** proposed on 2026-12-22, for the owner. The owner decided on 2026-12-17 that
  coupling is a host's work with no contract change (P5-D12, concept E9); this record settles
  how.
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
the ledger can promise, and how a coupled run is recorded.

## Decision

### Time

- **What is shared is the exchange interval H, not the timestep.** The host chooses H. In each
  interval every engine covers exactly H (`cover`, ADR 0029) in steps of its own, so an engine
  that needs 57 µs steps does not force them on one that needs 210 µs, and an engine with events
  handles them inside the interval. This refines P5-D12's wording.
- **Only engines that count seconds can be coupled this way.** One with a `timeUnit` of its own
  (Monte Carlo's sweeps) cannot shorten a step, and the coupler refuses it.

### The exchange

- **All values are computed first, from every engine's state at the start of the interval; then
  every engine moves.** No engine sees another's new state early, so the result does not depend
  on the order the engines are listed in, and they could run in parallel.
- **The exchange is a function the host writes:** from each engine's observables (and per-element
  results) and H, to each engine's inputs. It may keep numbers of its own, such as the stretch of
  a spring between two engines.
- **It should aim at the middle of the interval.** A value taken from the start and held is first
  order in H, and through a spring it also creates energy. The spike's run grew until it left the
  input's range. Predicting the value at H/2 from the rates already observed makes it second
  order, at no extra cost. The coupler's documentation says so and its example does it.
- **An input outside its range stops the run with an error, before any engine moves.** The driver
  clamps inputs, which is right for a slider. At a seam it would mean that one side feels a
  force the other does not.

### The seam's ledger

Each coupling declares at least one, in the form of the contract's ledgers (`equation`, a
residual and a tolerance class), computed from the engines' own cumulative observables plus
whatever the seam itself holds:

- **An amount handed over** (heat, volume, mass, impulse) closes to `rounding`. An amount that
  one engine reports only after its step goes to the other in the next interval, and until then
  the seam counts it as in transit.
- **Energy passed as a force and a motion** closes to `order`. Each side does work on its own
  motion within H, so the two amounts agree only as H shrinks.

The coupler reports a ledger past its tolerance as `ledger-drift`, as an engine does.

### Records and saved runs

- **Each engine's part is an ordinary run record.** The exchange is logged as input events and
  each shortened step as a `limit`, so each part replays on its own, bit for bit, without the
  other engine or the coupler. There is no new record format.
- **A saved coupled run** is each engine's `SavedRun` and the seam's own numbers.

### The shape

```ts
const run = createCoupling({
  parts: { line: createDriver(driveline), mass: createDriver(vibrationLab) },
  interval: 1e-3, // s
  seam: {
    start: { stretch: 0 },
    // Inputs for the interval of length H, from the state at its start.
    exchange({ line, mass }, seam, H) {
      const rate = r * line.obs.omega2 - mass.obs.velocity;
      const force = K * (seam.stretch + (H / 2) * rate);
      return { line: { loadTorque: r * force }, mass: { force } };
    },
    // The seam's own numbers, brought up to date once every engine has covered H.
    update(before, after, seam, H) {
      const turned = (H * (before.line.obs.omega2 + after.line.obs.omega2)) / 2;
      seam.stretch += r * turned - (after.mass.obs.x - before.mass.obs.x);
    },
    ledgers: [
      {
        id: 'seam-energy',
        equation: 'loadWork + inputWork + ½ K δ² = 0',
        residual: ({ line, mass }, seam) =>
          line.obs.loadWork + mass.obs.inputWork + (K * seam.stretch ** 2) / 2,
        tolerance: { class: 'order', order: 2, bound: 1e-3, scale: 'inputWork' },
      },
    ],
  },
});
run.advance(5); // whole intervals; the remainder carries over
```

Names may change when it is built. The rules above are what is being decided.

## Consequences

- The contract does not change, and neither did any engine in the spike. For scalar values,
  coupling closes by addition.
- **Two engines couple only if one has an input for what the other gives.** The concept's own
  example, a Thermal Network body as a Heat Grid boundary, does not work today: Thermal Network
  has no inputs. It would need one for heat flow, an addition to that engine for when a host asks.
- Shaft angle is not an observable of Driveline, so the spike's seam had to add up the speed
  itself. An engine meant for coupling should report the running total of whatever crosses its
  boundary.
- Records grow with the number of exchanges: 150 to 170 bytes per engine for each in the spike.
- The method is explicit, so H must be short against the seam's own fastest motion. With a very
  stiff seam that costs time. Repeating an interval until both sides agree would lift the limit
  and needs only `save` and `restore`, which every engine has. It waits for a case that needs it.
- Arrays from one engine to another (a tracer on `pipe-network`'s flows) fit the same exchange,
  but how the receiving engine takes them (an action with args, or an input that is an array)
  stays open for phase 6, step 7.
- Not built in this phase. P5-D12 stands: the coupler is built when two admitted engines need it.

## Considered

- **One timestep for all, the shortest of them.** Simple, but it costs the slow engine many more
  steps, and an engine with events would impose its shortened steps on the others.
- **One engine after the other**, each using the newest values. The answer would then depend on
  the order the engines are listed in, and aiming at the middle of the interval already gives
  second order without it.
- **An engine that wraps two engines.** It would need its own manifest, claims and review for
  every pair, and the contract has no place for one engine inside another.

## Question for the owner

1. **Accept this record as written, including H as a shared interval rather than a shared
   timestep?** Recommendation: yes. It keeps your decision (host-side, no contract change) and
   changes only what the engines have in common.
