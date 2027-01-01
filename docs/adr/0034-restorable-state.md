# ADR 0034: An engine writes and restores its own state

- **Status:** accepted by the owner on 2026-12-17 (P4-D3). Written down at phase 4's gate.
- **Date:** 2027-01-01
- **Implements:** [phase 4 plan](../phase-4-plan.md), step 2
- **Amends:** [ADR 0011](0011-engine-contract-v2.md) (contract v2), by addition

## Context

A host needs to stop a run and carry on later, and a run record needs to start from a run already
under way. A generic copy of the state object cannot tell a cache from state, and it would make each
engine's private layout everyone's business.

## Decision

- **Two optional members on contract v2:** `save(state, params): Float64Array` and
  `restore(data, params): S`, written by each engine. `checkManifest` requires both or neither.
- **The driver saves the rest:** engine id and version, seed, params, inputs and the generator's
  state. It refuses a state saved by another engine or version.
- **The conformance suite checks the round trip** at random steps inside the envelope: the restored
  run gives the same observables at every later checkpoint and the same snapshot at the end, bit for
  bit. Saving changes nothing.

## Consequences

- The members are optional, so this was a kernel minor and broke no engine. All ten engines and the
  template of `pnpm new-engine` have them.
- A saved state is private to an engine version. It is not a format for exchange between versions.
