# ADR 0029: A step always covers its dt, and an engine may say when a shorter one lands on an event

- **Status:** proposed on 2026-12-22, for the owner. The owner accepted the direction with
  P5-D11 (2026-12-17) and P6-D4 (2026-12-22); this record settles the details.
- **Date:** 2026-12-22
- **Implements:** [phase 5 plan](../phase-5-plan.md), step 7 (P5-D11); gap G9 in the
  [gap register](../spikes/phase5-contract-gaps.md); criterion 4 of
  [ADR 0015](0015-kernel-1-0-criteria.md)
- **Amends:** [ADR 0011](0011-engine-contract-v2.md) (contract v2), by addition, once accepted
- **Evidence:** [the step 7 spike](../spikes/phase5-step7.md)

## Context

Every engine so far has one timestep for its params, and the driver repeats it. EPANET stage 2
does not fit that: a tank fills, a control fires or a demand pattern changes part-way through an
hour's step, and a user wants to see the run at that moment. The coupler of
[ADR 0030](0030-coupling-engines-in-the-runtime.md) needs something close: every engine in a
coupled run has to stop at the same time.

ADR 0015 asks for a design in which "an engine reports the time a step actually covered". There
are two ways to give it that:

- **The step may stop early** and return the time it covered. Every host then has to read the
  answer. One written today, which adds up `dt` itself, would be wrong without any sign of it.
- **The step always covers `dt`**, handling events inside, and the engine offers the host a
  shorter `dt` beforehand. A host that ignores the offer still gets a correct run.

## Decision

### The contract

- **`step(state, params, dt, rng)` covers `dt`, always.** An engine with events inside a step
  splits the step itself, as `driveline` does where its clutch's slip reaches zero. Nothing is
  returned, so the time covered never needs reporting. This is criterion 4's answer.
- **`maxStep?(state, params): number`**, optional: the longest step, in the engine's time unit,
  that ends no later than the next event. `Infinity` when no event is due. It is a hint for
  hosts that want to land on events; physics never depends on it.
- **`timestep(params)` keeps its meaning.** For an engine with `maxStep` it is also the longest
  step a driver takes.
- **`maxStep` is asked after the inputs are applied and just before the step it is for**, since
  when a tank fills depends on the flows, and the flows on the inputs. It may bring a solve up to
  date and keep it for the step. Asking twice, or asking and then stepping by some other `dt`,
  gives the same results as asking once.
- **An engine whose time is physical accepts any `dt` in (0, `timestep(params)`].** The seven
  engines that count seconds already do. An engine with a `timeUnit` of its own takes whole steps
  only: Monte Carlo does a full sweep even for `dt` = 0.5. So the driver refuses to shorten a
  step of an engine that declares `timeUnit`.

### One rule for the length of a step

The kernel gets one function, `stepLength(engine, state, params, dt)`, used by the driver, the
conformance suite and the golden tools, so that all of them take the same steps:

- `dt` when the engine has no `maxStep`, or when `maxStep` gives `dt` or more, or NaN;
- otherwise `maxStep`'s answer, but never less than **10⁻⁹ of `dt`**.

The floor is what keeps a run moving. When a host stops a rounding error short of an event, the
time left is too small to change `t`, and without a floor the spike's run stood still for good.
It is safe because a step that runs slightly past an event still handles it.

After a shortened step, the next one is a full `dt` again. The driver does not steer back to
whole multiples of `dt`. An engine that wants a regular grid returns the next grid point from
`maxStep`, as a pattern change does.

### The driver

- **`tick(n)` takes `n` steps**, each of that length. `runUntil`, frames, checkpoints and golden
  traces go on counting steps. A shortened step is one step.
- **`advance(time)` counts elapsed time.** It takes a step whenever a whole timestep is owed and
  takes off what the step covered. The remainder, less than one timestep, carries over as now.
  How a host splits its time therefore never changes the steps taken. For an engine without
  `maxStep`, the arithmetic is the one used today, unchanged.
- **`cover(time)`, new, ends exactly on the time asked for**, by shortening the last step. This
  is for reporting times, coupling and "run for one day". It also covers any remainder
  `advance` still owed. A leftover below 10⁻⁹ of a timestep is carried, not stepped.
- **A step shortened by the host is part of the run.** A run record logs it as a new event,
  `{ "step", "type": "limit", "dt" }`: the next step is at most `dt` long. A step shortened by
  `maxStep` is not logged, because replaying the engine shortens it again.
- **A `limit` is not a disturbance.** Unlike an action it does not restart the averages.
- **A sweep's `time`** uses `cover` for an engine with `maxStep`. For the others it stays the
  number of whole steps that fit.

The protocol's `advance` gains an optional `"exact": true`, which calls `cover`, and the Python
client passes it on. `SimHost` keeps budgeting steps for each frame.

### Checks

`checkManifest` needs nothing new: `maxStep` is a function, not data. The conformance suite gains,
for every engine without a `timeUnit`, a run with random step lengths: `t` advances by their sum
and each ledger closes. For an engine with `maxStep` it also checks that:

- the answer is positive, or `Infinity`, at every step of the random runs;
- asking twice changes nothing, bit for bit, and allocates no more than a step may;
- the ledgers close, and time adds up, with `maxStep` followed and ignored.

How closely those two runs agree is for a claim of the engine's own, since it depends on the
method. Golden traces are recorded with `maxStep` followed, as the driver runs.

## Consequences

- Fixed-step engines do not change. In the spike, all nine gave the same run record through the
  new stepping code, bit for bit.
- A host that ignores `maxStep` gets correct physics but takes different steps, so its numbers
  differ within the method's error and its records do not replay on a host that follows it. The
  replay says so at the first checkpoint that differs. This can only happen between an older
  runtime and a newer engine.
- `limit` is an addition to `simengr-run/1`. A reader that does not know it refuses the record
  as malformed; it cannot replay it wrongly.
- An engine with `maxStep` has more work: it must find its events inside `step` too. That is the
  price of never being wrong under an old host.
- An engine whose controls could switch without end inside one step must bound them itself and
  report it (`heavy-substepping`, `not-converged`).
- Built in phase 6, step 5. Kernel, verify, runtime and protocol each get a minor.

## Considered

- **`step` returns the time it covered.** Rejected above: silent errors in existing hosts.
- **`nextEvent(state)` as an absolute time.** The same information, but the host then subtracts
  two large times, and that loses the last digits of a short step.
- **`advance` that always lands on the host's time.** Then the steps, and so the numbers, would
  depend on a browser's frame rate, and every frame would have to be logged. `cover` makes the
  same thing a choice.
- **`advance` that asks `maxStep` first and steps if the answer fits.** It would keep `t` closer
  to the host's clock, but it applies inputs and may solve without stepping. On `pipe-network`
  that moved an observable between steps, and a later input change then started its solve from
  another point and gave other last digits. Waiting for a whole timestep to be owed avoids
  asking at all.
- **Logging every step's length.** Replays would need no `maxStep`, at a cost of one event per
  step. The engine's version is already pinned, so it would record what can be computed.

## Question for the owner

1. **Accept this record as written?** Recommendation: yes. The point most worth a look is
   `cover` beside `advance`: two ways to pass time, one that never changes the steps and one that
   ends on the dot.
