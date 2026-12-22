# ADR 0029: A step always covers its dt, and an engine may say when a shorter one lands on an event

- **Status:** accepted by the owner on 2026-12-22, as revised that day. The owner had
  accepted the direction with P5-D11 (2026-12-17) and P6-D4 (2026-12-22); this
  record settles the details. It was revised the
  same day after a [review](https://github.com/jarojune/simulation-engine-repository/pull/97#issuecomment-7960878716)
  by the agent working on the simulation framework that will use the engines, which the owner
  asked to have considered. The last section but one says what changed.
- **Date:** 2026-12-22
- **Implements:** [phase 5 plan](../phase-5-plan.md), step 7 (P5-D11); gap G9 in the
  [gap register](../spikes/phase5-contract-gaps.md); criterion 4 of
  [ADR 0015](0015-kernel-1-0-criteria.md)
- **Amends:** [ADR 0011](0011-engine-contract-v2.md) (contract v2), by addition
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

The kernel gets one function, `stepLength(engine, state, params, dt, t)`, used by the driver, the
conformance suite and the golden tools, so that all of them take the same steps. `t` is the time
covered so far, as the driver counts it. The length is:

- `dt` when the engine has no `maxStep`, or when `maxStep` gives `dt` or more, or NaN;
- otherwise `maxStep`'s answer, but never less than the **floor**: the larger of 10⁻⁹ of `dt` and
  4 units in the last place of `t`.

Each half of the floor stops a different stall. The first is for a host that stops a rounding
error short of an event: without it the spike's run crept on in steps too short to matter. The
second is for long runs. Past about 5 × 10⁶ timesteps, 10⁻⁹ of `dt` is less than the spacing of
the numbers near `t`, so adding it leaves the clock where it was. A step that runs slightly past
an event is safe, since `step` handles the event.

After a shortened step, the next one is a full `dt` again. The driver does not steer back to
whole multiples of `dt`. An engine that wants a regular grid returns the next grid point from
`maxStep`, as a pattern change does.

This rule has a name, the **stepping policy**: `events/1`. A change to the rule or its constants
is `events/2`. Stepping by `timestep` alone is `fixed`. The driver follows `events/1` for an
engine with `maxStep`, unless the host asks for `fixed`, and `fixed` for every other engine.

### The driver

- **`tick(n)` takes `n` steps**, each of that length. `runUntil`, frames, checkpoints and golden
  traces go on counting steps. A shortened step is one step.
- **`advance(time)` counts elapsed time.** It takes a step whenever a whole timestep is owed and
  takes off what the step covered. The remainder, less than one timestep, carries over as now.
  How a host splits its time therefore never changes the steps taken. For an engine without
  `maxStep`, the arithmetic is the one used today, unchanged.
- **`cover(time)`, new, ends on the time asked for**, by choosing the length of the last step.
  This is for reporting times, coupling and "run for one day". It also covers any remainder
  `advance` still owed. If a full step would leave less than the floor, `cover` takes two halves
  instead, so no step is longer than `dt` and none is a sliver.
- **A length `cover` chose is part of the run.** A run record logs it as a new event,
  `{ "step", "type": "length", "dt" }`: the next step is exactly `dt` long. A step shortened by
  `maxStep` is not logged, because the stepping policy gives it again.
- **It is not a disturbance.** Unlike an action it does not restart the averages.

### What `cover` guarantees

The driver keeps two running totals, the time **requested** and the time **achieved**, each as a
pair of doubles (about 32 digits), so neither drifts over many steps.

- **When `cover` reports `reached`, the two are reported as the same double.** The tolerance
  behind that is half a unit in the last place of `t`: the sum of the step lengths is no further
  than that from the time requested. What is left over is counted in the next call, so it does
  not build up.
- **One exception.** Today's `advance` allows itself 10⁻¹² of a timestep, so that 0.3 s holds three
  steps of 0.1 s, and may end that far ahead. A `cover` asked to end inside that sliver takes no
  step and returns `reached: false` with the time achieved. A host that only uses `cover`, as the
  coupler does, never meets it.
- **Two engines given the same requests therefore report the same time**, bit for bit, whatever
  their timesteps. This is what coupling relies on.
- **The time achieved is reported**, not left to be read from `t`. `advance` and `cover` return
  `requested`, `achieved` and `reached` beside the frame. An engine's own observable `t` is a
  plain sum and does drift: by 2.6 × 10⁻¹⁰ of its value after 2 × 10⁷ steps in the spike.
- **`cover` refuses before it moves** a time that is negative or not finite, and, for an engine
  with its own `timeUnit`, a time that is not a whole number of units.
- **If it cannot get there it stops, and says so**, as below. What it did not cover stays owed.

### When time cannot move

`advance` and `cover` stop in two cases. They return `reached: false` with the `achieved` time,
and the frame carries a new diagnostic, `no-progress` (severity `error`):

- **The timestep is below the resolution of the clock**: `dt` is less than 4 units in the last
  place of `t`.
- **Events are too dense to follow**: 10,000 steps in a row covered less than one timestep. In
  the spike, a switch that should fire every few microseconds stopped the run after 5 ms of
  computing, where it would otherwise have taken 10¹⁰ steps. The host may call again to go on,
  or choose `fixed` stepping, where the engine deals with its own events.

The stop changes no step's length, so it cannot affect a replay. `tick(n)` is bounded by `n` and
only reports the diagnostic. `runUntil` keeps its step budget.

### The protocol

- **`cover` is an operation of its own**, not a flag on `advance`. A server that does not have it
  answers `unknown-op`. A flag would be ignored: today's server accepts `"exact": true` and
  advances as usual.
- **`hello` lists what the server supports**: `operations`, and `stepping`, the policies it knows.
  A server whose reply lacks them has neither. A host can check before it opens a run.
- **`list` says, for each engine,** which stepping policies it has and whether `cover` can end
  anywhere or only on whole units of its own.
- **`open` takes an optional `stepping`, and its reply states the policy in effect.** A reply
  without one means `fixed`, from a server older than this record.
- **`advance` and `cover` reply with `requested`, `achieved` and `reached`.**

These are additions, so the protocol stays at version 1. The Python client gets `cover`, and
raises an error if the server lacks it. `SimHost` keeps budgeting steps for each frame.

### Sweeps

- **`time` means the same for every engine**: a step whenever a whole timestep is owed, as
  `advance` does and as sweeps do now. It does not depend on `maxStep`.
- **Ending exactly is asked for by name**: `{ "time": 86400, "end": "exact" }` uses `cover`, on
  every engine. The default is `"end": "whole-steps"`. The same goes for the warm-up. A sweep
  that asks for an exact end of an engine that cannot give it is refused before any row runs.
- **Each row reports the time requested and achieved**, for the run and for the warm-up, and the
  table states the ending rule and the stepping policy. A row that stopped early has
  `reached: false`.

An older `simengr sweep` refuses a file with `end`. It does not ignore it.

### Replay

A run's numbers depend on the engine's version, as before, and now on the stepping policy too.

- **Runs that need neither `maxStep` nor `cover` stay `simengr-run/1`**, byte for byte as today.
- **The others are `simengr-run/2`.** That format adds the `length` event and two required
  fields: `stepping`, the policy, and `runtime`, the version of `@simengr/runtime` that wrote it.
  A new format, because the meaning of a step changed: today's reader ignores an unknown field
  in `simengr-run/1` and would replay with the wrong steps, but refuses `simengr-run/2`.
- **A policy the reader does not know is refused**, with an error naming both. The reader never
  tries it and reports a mismatch instead.
- **A different runtime version is reported, not refused.** The replay's result says which version
  wrote the record and which replayed it. The policy's name is what fixes the steps; the version
  is there to explain a difference if one appears.
- **A `simengr-run/1` record of an engine with `maxStep`** was made by a host that did not follow
  it. It is replayed with `fixed` stepping, which is what it means.
- **`SavedRun`** gains the stepping policy and the time achieved, since the floor depends on it.
  `restore` takes both on. An older runtime would ignore them, so a saved run of an engine with
  `maxStep` is to be restored by the runtime version that wrote it, or a later one.

### Checks

`checkManifest` needs nothing new: `maxStep` is a function, not data. The conformance suite gains,
for every engine without a `timeUnit`, a run with random step lengths: `t` advances by their sum
and each ledger closes. For an engine with `maxStep` it also checks that:

- the answer is positive, or `Infinity`, at every step of the random runs;
- asking twice changes nothing, bit for bit, and allocates no more than a step may;
- the ledgers close, and time adds up, with `maxStep` followed and ignored.

The tests that come with the implementation cover at least:

- `advance` and `cover` mixed, against the guarantee above;
- remainders just above and below a step, the floor and the clock's resolution;
- long runs, past 10⁷ timesteps, and runs that start at a large `t`;
- dense events, up to and past the 10,000-step stop;
- engines with different timesteps given the same requests;
- servers, run records and sweep files that lack a capability, or ask for one the reader lacks;
- save and restore in the middle of all of these.

How closely those two runs agree is for a claim of the engine's own, since it depends on the
method. Golden traces are recorded with `maxStep` followed, as the driver runs.

## Consequences

- Fixed-step engines do not change. In the spike, all nine gave the same run record through the
  new stepping code, bit for bit.
- A host that ignores `maxStep` gets correct physics but takes different steps, so its numbers
  differ within the method's error. Its records still replay, because they say how it stepped.
- There are two run record formats to read. A reader of `simengr-run/2` reads both, as P4-D2
  asked.
- Adding totals in pairs of doubles costs a few additions a step in `advance` and `cover`.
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

- **Letting `cover` carry a leftover below 10⁻⁹ of a timestep**, as this record first said. Two
  engines with different timesteps would then stop at slightly different times.

## What the framework review changed (2026-12-22)

The review supported the design and asked for five amendments, and in a
[third comment](https://github.com/jarojune/simulation-engine-repository/pull/97#issuecomment-7960923979) for
principles the framework relies on. All are taken up, one of them in part:

| Asked for                                   | Answer                                                                                                                                                |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. A defined tolerance for `cover`          | "What `cover` guarantees". The leftover this record first carried is gone                                                                             |
| 2. No silent fallback on old servers        | "The protocol": an operation of its own, and `hello` lists what a server supports                                                                     |
| 3. One meaning for a sweep's duration       | "Sweeps": `time` is the same for every engine, and `end` asks for an exact one                                                                        |
| 4. A check that time can move               | "One rule for the length of a step" and "When time cannot move"                                                                                       |
| 5. Runtime version and policy in replay     | "Replay". An unknown stepping policy is refused. A different runtime version is reported but **not** refused: it alone does not make a replay unsound |
| Time policies a host can discover           | `hello`, `list` and `open`, under "The protocol"                                                                                                      |
| Requested and achieved time, for provenance | Returned by `advance` and `cover`, and in every sweep row                                                                                             |
| Regression tests                            | "Checks"                                                                                                                                              |

## Answered question

1. **Accept this record as revised?** Recommendation: yes. The one point the review did not ask
   for is `simengr-run/2`: today's readers ignore a field they do not know, so only a new format
   makes them refuse a run they would step wrongly. **Answered (2026-12-22): yes, as revised.**
