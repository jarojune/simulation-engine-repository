# ADR 0024: A test tuned to its seed may change, with the evidence and a physics review

- **Status:** accepted by the owner on 2026-12-12 (P3-D10)
- **Date:** 2026-12-15
- **Implements:** [phase 3 plan](../phase-3-plan.md), step 5

## Context

Phase 2 allowed no change to a test's tolerance, so that the move could not hide a change in
the physics. In phase 3, step 0's sweep found 22 of the four engines' 71 tests passing only at
some seeds (ADR 0022). Kept as they were, they would fail the nightly runs for reasons that
have nothing to do with the move, and a claim that holds only at one seed is not evidence.

## Decision

- **A tolerance, sample count or run length may change** when a seed sweep shows the test was
  tuned to its seed.
- **Only in this repository, after the move.** thermo-explore's tests and results do not
  change.
- **Each change comes with its evidence** in the phase plan, next to its step: what the sweep
  found, the measurement's spread over seeds, the change, and the designed failure rate that
  follows.
- **Every changed test still passes at its original seed,** which is the first of its replicas
  where it now has several.
- **Each change is reviewed in the physics review** (ADR 0019), and the owner decides.
- **A change made only to make a test pass is still forbidden:** the sweep's evidence must
  show the test was tuned to its seed.

## Consequences

- Step 5 changed the 22 tests: Quanta Exchange's `reservoir-boltzmann` (both cases), 14 in
  Particle Lab and 6 in Piston Lab. Most measured a fluctuating quantity in one run, too short
  for its tolerance; a few compared with a theory that does not quite hold at their setup.
  None pointed at the physics. Nine changed a tolerance or what it is measured against; the
  others got longer runs, more replicas or thinner samples. Step 5's table in the plan lists
  each with its evidence and designed rate.
- A second 200-seed sweep found no test failing more often than designed.
- The gate's golden traces are unaffected: they record the engines, not the tests.
