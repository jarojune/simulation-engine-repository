# ADR 0035: The first outside program is a Python client in this repository, run in CI

- **Status:** accepted by the owner on 2026-12-15 (P4-D7). Written down at phase 4's gate.
- **Date:** 2027-01-01
- **Implements:** [phase 4 plan](../phase-4-plan.md), step 7; criterion 2 of
  [ADR 0015](0015-kernel-1-0-criteria.md)

## Context

Phase 4's gate asks that a program outside TypeScript replay a gallery run bit for bit. It needs a
program that exists, runs on every change and cannot drift from the protocol.

## Decision

- **A Python client, `clients/python/`,** using only the standard library, with `replay.py`.
- **It replays a record itself,** request by request through `simengr serve`, and makes its own
  comparison. It does not use the server's `replay`.
- **CI runs it on every change,** on records of every preset of every engine made in Chromium, and
  on each live demo's link. Any difference fails.
- **It is not published to PyPI.** The gate needs a program, not a package.

## Consequences

- [`docs/protocol.md`](../protocol.md) is tested by a reader that shares no code with the server.
- `pnpm verify` does not run the Python tests, since Python may not be installed (owner,
  2026-12-17).
- A real outside program is still welcome. Clients in other languages are out of phase 4's scope.
