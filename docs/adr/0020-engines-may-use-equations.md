# ADR 0020: Engines may use `@simengr/equations` as a peer dependency

- **Status:** accepted by the owner on 2026-12-12 (P3-D2)
- **Date:** 2026-12-15
- **Implements:** [phase 3 plan](../phase-3-plan.md), steps 4 and 5

## Context

The concept's admission criteria said an engine "imports only `@simengr/kernel` and its own
models". Three of phase 3's engines call equations models while they run, not only in their
tests:

- Particle Lab and Piston Lab: the WCA cutoff, the second virial coefficient and the
  Lennard-Jones potential;
- Quanta Exchange: Einstein-solid multiplicities.

Copying those functions into each engine would give two sources for one formula, and the
equations registry exists so that a formula has one (concept, principle 5).

## Decision

- **An engine may import `@simengr/equations`,** as a peer dependency, like the kernel. A
  host then holds one copy of the registry, as it holds one kernel (ADR 0006, ADR 0010).
- **The peer range** is `>=0.1.1 <1.0.0`, as for the kernel's range in ADR 0010.
- **The admission criterion** in the [concept](../concept.md#admission-criteria-definition-of-done-for-an-engine)
  now reads: imports only `@simengr/kernel`, `@simengr/equations` (as peer dependencies) and
  its own models. Concept decision E4 already expected engines to use the registry.
- **The layering rules allow it:** engines depend only on the kernel and equations.

## Consequences

- Particle Lab, Piston Lab and Quanta Exchange 0.1.0 declare both peers. Monte Carlo, Heat Grid
  and Thermal Network need only the kernel.
- An engine that uses equations is tied to the registry's versions too. A change to a model
  it calls changes the engine's numbers, and its golden traces show it.
- thermo-explore already installs equations, so its switch (step 9) added no package.
