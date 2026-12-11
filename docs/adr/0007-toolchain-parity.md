# ADR 0007: Same toolchain as thermo-explore

- **Status:** accepted
- **Date:** 2026-12-11
- **Plan item:** P1-D7

## Context

The moved tests had to give identical results, and contributors move between the two
repositories. A different TypeScript or Vitest version could change type errors, test
names or floating-point behaviour in property tests.

## Decision

Use the same versions as thermo-explore: Node 22.23 (`.nvmrc`), pnpm 10.28.0
(`packageManager`), TypeScript ~6.0.3, Vitest ^5.1.2 and fast-check ^4.11.0. Copy its ESLint
purity rules (no DOM, no timers, no unseeded randomness), its Prettier config and its
dependency-cruiser layering rules, adapted to three packages.

## Consequences

- The 605 moved tests have exactly the same names in the published packages' reports as in
  the baseline, and all pass.
- Upgrades should land in both repositories together.
- Copying the layering config exposed a bug that both repositories had. Its `exclude`
  pattern dropped `node_modules` from the graph, so the rule against third-party imports
  could never fail. It is fixed here and in thermo-explore: both now exclude only build
  output, and a test import of `fast-check` is reported.
