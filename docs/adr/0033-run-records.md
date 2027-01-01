# ADR 0033: A run record is JSON that counts time in steps and holds the observables themselves

- **Status:** accepted by the owner on 2026-12-17 (P4-D2). Written down at phase 4's gate.
- **Date:** 2027-01-01
- **Implements:** [phase 4 plan](../phase-4-plan.md), steps 3 and 6

## Context

A run has to be repeatable by another program, perhaps in another language, and a reader has to see
what differs when a replay does not match.

## Decision

- **The format is `simengr-run/1`, in JSON:** the engine's id and version, the seed, the starting
  params, and a list of events (params, inputs, actions, resets), each at a step count.
- **Time is counted in steps, not seconds,** so a replay never depends on how a host split its time
  into `advance` calls.
- **Checkpoints hold the observables, not hashes.** JSON prints a double so that it reads back
  exactly. −0, NaN and the infinities, which JSON lacks, are written as strings.
- **A record may start from a saved state** ([ADR 0034](0034-restorable-state.md)).
- **A replay refuses another engine or version.** It compares every checkpoint as doubles and
  reports the first difference.
- **The runtime ships the format's JSON Schema.** The gallery's demo keeps its record in the page's
  link, after `#run=`.

## Consequences

- Additions to the format are allowed. A change in meaning needs `simengr-run/2`, and readers keep
  reading version 1. [ADR 0029](0029-steps-of-varying-length.md) plans a version 2, for steps of
  varying length.
- A record replays only on the exact engine version that made it, even when a later patch gives the
  same numbers. A host that keeps records keeps the version with them.
