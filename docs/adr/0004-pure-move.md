# ADR 0004: Phase 1 is a pure move

- **Status:** accepted
- **Date:** 2026-12-11
- **Plan item:** P1-D4

## Context

Extracting the foundation invites cleanups, such as organising equations by physical
domain instead of by curriculum unit, or renaming exports. Doing those in the same step
would make it impossible to show that behaviour did not change.

## Decision

In phase 1, no exported identifier, file name, equation id or quantity id changes. The
only changes allowed are where files live, import specifiers, package entry files and
comments. Reorganising equations by domain waits for a later phase and will ship with
deprecated aliases.

## Consequences

- Checked at the gate (2026-12-11): every test file, the 25 that moved and the 9 that stayed
  in thermo-explore, differs from thermo-explore `4d11e58` in import lines only. Outside
  test files, the only differences are the package index files, header comments (a
  `Source:` line, and the CoolProp citation in the fluid tables), and `ENGINE_IDS`
  staying in thermo-explore.
- Curriculum vocabulary goes into a general library for now: files are still named
  `unit0-mechanics.ts` and so on, and tests carry `@concept:` tags. Phase 2 replaces both.
