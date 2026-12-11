# ADR 0008: `@thermo/core` stays as a facade over the packages

- **Status:** accepted
- **Date:** 2026-12-11
- **Plan item:** P1-D8

## Context

Across thermo-explore, about 70 files in the site, the runtime, the UI and the tools import
`@thermo/core`. Changing all of them during the move would hide the real changes in noise,
and would conflict with ongoing site work.

## Decision

- `@thermo/core` keeps its public surface. `src/index.ts` re-exports `@simengr/kernel` and
  `@simengr/equations`, then the site's own engines, exercises and the `dice` and `boundary`
  teaching toys. `./real-fluids` and `./testing` are one-line re-exports of
  `@simengr/equations/real-fluids` and `@simengr/verify`.
- `ENGINE_IDS` and `EngineId` stay in thermo-explore's `engines/index.ts`. Engines move in
  phases 2 and 3.
- Code that stays in `@thermo/core` imports from the packages by name. For that,
  `@simengr/equations` exposes one entry point per model (`./models/<name>`), added after the
  dry run found that the namespace exports were not enough.
- dependency-cruiser lets `@thermo/core` import `@simengr/*` and no other npm package.

## Consequences

- No file outside `packages/core` changed an import in step 6.
- The facade hides which package a name comes from. New code in thermo-explore should import
  from `@simengr/*` directly. The facade can shrink as engines move.
