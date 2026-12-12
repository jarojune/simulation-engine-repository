# ADR 0006: Independent versions with Changesets; the kernel is a peer dependency

- **Status:** accepted; the kernel peer range is amended by [ADR 0010](0010-kernel-peer-range.md)
- **Date:** 2026-12-11
- **Plan item:** P1-D6

## Context

The three packages change at different rates. The equations change most often, and the
kernel least. The quantity registry and unit system must exist only once in a host, or
quantities from one copy would not match units from the other.

## Decision

- Changesets (2.31) manages versions. Each package is versioned independently, and all three
  started at 0.1.0.
- `@simengr/equations` and `@simengr/verify` declare `@simengr/kernel` as a peer dependency
  (`workspace:^`, published as `^0.1.0`), so the host installs one kernel.
- `.github/workflows/release.yml` runs on every push to main. It runs the tests, the build
  and `check:pack`, then `changesets/action` either opens a "Release packages" pull
  request, when changesets are pending, or publishes every version not yet on npm, tags it
  and creates a GitHub release.
- The Release PR's version step is `pnpm version-packages`: `changeset version`, then
  `tools/sync-engine-versions.ts`, which copies each engine's new version into its manifest
  and its model card's header. Tests check that the three agree. (Added 2026-12-12, before
  the engines' first patch release.)
- `changeset publish` runs through `tools/retry-publish.ts`. It retries only when npm reports
  that Sigstore's transparency log returned a 5xx or 429, up to five attempts with growing
  pauses. Versions already on npm are skipped.
- thermo-explore's CI runs `pnpm check:simengr`, which fails if its lockfile holds more than
  one version of any `@simengr` package.

## Consequences

- The 0.1.0 versions were set by hand, without a changeset. From 0.0.0, a "minor" changeset
  for the kernel would have released equations and verify as 1.0.0. By default, Changesets
  bumps a peer dependent's major version whenever the peer gets a minor or major bump, in
  range or not. (Corrected 2026-12-11: this sentence first said "when a peer dependency
  leaves its range".)
- The same thing would happen at kernel 0.2.0. [ADR 0010](0010-kernel-peer-range.md) widens
  the peer range and sets `onlyUpdatePeerDependentsWhenOutOfRange` to prevent it.
- The version pull request is opened by GitHub Actions. For that, the repository setting
  "Allow GitHub Actions to create and approve pull requests" must be on.
- Fixing an equation now means a release and an upgrade in thermo-explore. During
  development thermo-explore can `pnpm link` a checkout, but its CI always installs from
  the registry.
