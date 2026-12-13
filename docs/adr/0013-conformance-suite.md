# ADR 0013: The conformance suite is a Node-only entry point of @simengr/verify

- **Status:** accepted by the owner on 2026-12-11
- **Date:** 2026-12-11
- **Implements:** [phase 2 plan](../phase-2-plan.md), step 2

## Context

Every contract v2 engine runs one generated conformance suite
([concept](../concept.md#conformance-suite-generated-every-engine)). Some of its checks need
Node: SHA-256 for golden traces (P2-D5), `worker_threads` for determinism across threads
(P2-D11), and V8's GC profiler for the allocation budget. The suite generates Vitest tests.
Until now every package source has had no third-party or Node built-in dependency, so that it
runs unchanged in Node, a worker or a browser.

## Decision

- The suite ships as **`@simengr/verify/conformance`**, a second entry point. The main entry
  point (the equation contract checks) stays pure. The conformance entry point may import Node
  built-ins and `vitest`, which becomes a peer dependency of verify (`>=5.0.0 <6.0.0`), and
  nothing else. A layering rule enforces this.
- Each check is a function that returns its problems as sentences, empty when the engine
  passes. `conformance(engine, options)` wraps each in one Vitest test. The checks are tested
  against engines that break exactly one rule each.
- One driver, `simulate`, runs a case the way thermo-explore's `EngineDriver` does. Golden
  traces, determinism and the observable checks all use it. `tools/phase2-golden.ts` now
  records through it too, and its recordings are byte-identical to the step 0 baseline.
- A worker loads the engine from a module URL and export name given in the options. Where
  TypeScript sources are involved (this repository's tests), the worker loads them through
  tsx. Built JavaScript needs nothing extra; the pack check runs the worker check from the
  installed tarball.
- `claim(ctx, { measured, tolerance })` checks a claim and stores the measurement in the
  test's metadata. Vitest's JSON report keeps it, and `buildVerification` turns the report
  into `verification.json`.

Where the plan's wording is replaced:

- **Random runs use the kernel's seeded generator, not fast-check.** This adds no runtime
  dependency, and a failure names the seed, params and inputs to reproduce it. What is lost is
  shrinking to a minimal case, which matters less for engine params than for equation inputs.
- **`reconfigure` is checked by a round trip, not against a fresh `init`.** An in-place change
  keeps the state on purpose: Heat Grid's `T0` moves the surroundings' temperature but leaves
  the plate's temperatures alone, so the run after it is correctly different from a fresh start.
  The check is instead: change one param in place and back, and the run continues exactly as
  if nothing had happened.
- **An input that mirrors a param must not change the timestep.** Hosts recompute the timestep
  when params change, not when inputs do, so `applyInputs` cannot reproduce such a change.
- **The allocation budget is in bytes per step**: 32 by default, measured over 10 000 steps
  after 5 000 warm-up steps. That leaves room for a boxed number but not for an object, an
  array or a typed-array view per step.
- **`applyInputs` is called only in cases that set inputs.** A case without inputs drives the
  engine as a v1 host would. This is what lets the step 0 traces, recorded from v1 engines,
  check the v2 engines.

## Consequences

- Tried on draft manifests for thermo-explore's own engines, the suite found two problems
  for step 4. Thermal Network's `step` allocates about 1.25 KB per call (8 `subarray` views),
  and its `G` cannot be an input under P2-D3 because the timestep depends on it. The owner
  decided that Thermal Network declares no inputs in phase 2. Heat Grid
  passed everything except a guessed entropy bound, which step 4 sets from measurements.
- Engine packages depend on vitest only through their tests, so hosts are unaffected.

## Amendment: phase 3, step 2 (2026-12-13)

- **A third Node-only entry point, `@simengr/verify/seeds`,** holds `testSeed(n)` (P3-D7). It
  reads the running test's name from Vitest, so it cannot live in the pure main entry point.
  `@simengr/verify/seed-setup` is a Vitest global setup that draws the base seed once per run,
  so every test file uses the same one. The layering rule covers both, like the conformance
  entry point.
- **`verification.json` is schema 2.** It records the run's seed mode and base, and each
  statistical claim's designed failure rate from `claim(ctx, { …, statistical })` (P3-D9).
  The gallery reads schema 1 and 2, since released versions ship schema 1.
- **Golden traces are checked on the observables they recorded.** `checkGolden` hashes only the
  keys of each trace's `final`, so an engine may add an observable, such as a ledger residual,
  and still reproduce its baseline. A recorded observable that is gone is reported by name.
- **Four more conformance checks**, from the step 1 contract review
  ([spike](../spikes/phase3-contract-review.md)): an observable with `relevantWhen` is present
  exactly when relevant; `measure` is called only between checkpoints with the same params and
  epoch; re-applying the inputs in effect before every step changes nothing; and taking a
  snapshot at every checkpoint changes no observable. The generated suite has two more tests,
  and the observables test is renamed to say it checks relevance.
