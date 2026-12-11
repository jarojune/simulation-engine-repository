# ADR 0002: The equation format lives in the kernel

- **Status:** accepted
- **Date:** 2026-12-11
- **Plan item:** P1-D2

## Context

In thermo-explore, `testing/contracts.ts` (the contract checks) imported the `Equation` type
from `equations/`, and the equation tests imported `testing/`. Split into packages as it
stood, `@simengr/equations` and `@simengr/verify` would have depended on each other.

## Decision

`equations/define.ts` (`defineEquation`, `Equation`, `EquationError` and the related types)
moves to `@simengr/kernel`, next to the engine contract. `@simengr/equations` keeps the
equation content: the registry, `unit0`…`unit6` and `latex.ts`.

## Consequences

- The package graph has no cycle. The kernel depends on nothing. `@simengr/verify` depends only
  on the kernel, and `@simengr/equations` depends on the kernel and uses verify only in its
  tests.
- The kernel holds both formats, the engine contract and the equation format. Changing either
  one is a kernel release.
- A host can define and check its own equations with the kernel and verify, without
  installing the equation registry.
