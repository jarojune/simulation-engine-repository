# ADR 0016: One npm package per engine, versioned on its own

- **Status:** accepted by the owner on 2026-12-11 (P2-D1, concept E2)
- **Date:** 2026-12-12
- **Implements:** [phase 2 plan](../phase-2-plan.md), steps 3, 4 and 6

## Context

The concept puts each engine in its own package (decision E2), so a host installs only the
engines it uses, and a fix to one engine releases only that engine. Phase 2 moved the first
two, Heat Grid and Thermal Network, and released them. The release showed which version
numbers have to agree, and what Changesets does not keep in step.

## Decision

- **One package per engine,** `@simengr/<id>` in `engines/<id>/`, where `<id>` is the
  manifest's `id`. It exports the engine, its manifest, and its own helpers and types.
- **Each package ships** its built JavaScript (ADR 0003), `MODEL.md` (the model card),
  `CHANGELOG.md`, and `verification/`: `verification.json` and the Vitest report it was built
  from. `pnpm check:pack` fails if any is missing.
- **The kernel is a peer dependency,** `>=0.2.0 <1.0.0` for contract v2, under the rules of
  ADRs 0006 and 0010. `pnpm check:simengr` in thermo-explore keeps one kernel installed.
- **Versions are independent,** managed by Changesets. A first release is set by hand with a
  hand-written changelog entry, because a changeset would release a new 0.1.0 package as
  0.1.1 or 0.2.0.
- **One version, three places.** An engine names its version in `package.json`, in its
  manifest's `version`, and in its model card's header, and tests check that all three agree.
  The release workflow's version step, `pnpm version-packages`, runs `changeset version` and
  then `tools/sync-engine-versions.ts`, which copies the new version into the other two.
- **Engines depend on nothing but the kernel.** An engine imports only `@simengr/kernel` and
  its own files. A layering rule enforces this, as it does for the other packages.

## Consequences

- Heat Grid and Thermal Network were published as 0.1.0 on 2026-12-12, and thermo-explore
  installs both ([jarojune/thermo-explore#2](https://github.com/jarojune/thermo-explore/pull/2)).
- The engines' first patch release, 0.1.1, would have failed its own CI: `changeset version`
  bumped `package.json` only. A copy of the repository went through that release after the
  sync step was added, and passed.
- A host that uses several engines installs several packages. They share one kernel through
  the peer dependency.
- An engine moved from thermo-explore keeps its git history (ADR 0009).
