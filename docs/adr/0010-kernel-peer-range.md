# ADR 0010: Equations and verify accept any 0.x kernel from 0.1.0

- **Status:** accepted
- **Date:** 2026-12-11
- **Amends:** [ADR 0006](0006-versioning.md) (the kernel peer range)

## Context

ADR 0006 made `@simengr/kernel` a peer dependency of `@simengr/equations` and
`@simengr/verify`, declared as `workspace:^` and published as `^0.1.0`. Below 1.0, `^0.1.0`
means 0.1.x only. That causes two problems at the first minor kernel release:

- **Hosts.** A host that upgrades to kernel 0.2.0 no longer satisfies the peer range of the
  equations and verify releases already on npm.
- **Changesets.** By default, Changesets releases a new major version of every peer
  dependent whenever the peer gets a minor or major bump, whether or not the new version is
  still in range (`shouldBumpMajor` in `@changesets/assemble-release-plan`). Kernel 0.2.0
  would release equations and verify as 1.0.0.

## Decision

- equations and verify declare `"@simengr/kernel": "workspace:>=0.1.0 <1.0.0"`. pnpm
  removes the `workspace:` prefix when packing, so the published range is
  `>=0.1.0 <1.0.0`.
- `.changeset/config.json` sets
  `___experimentalUnsafeOptions_WILL_CHANGE_IN_PATCH.onlyUpdatePeerDependentsWhenOutOfRange`.
  Changesets then bumps a peer dependent's major version only when the new kernel leaves its
  range. A kernel release inside the range does not release equations or verify on its own.
- A patch changeset releases equations and verify 0.1.1 with the new range, so the range is
  on npm before any kernel 0.2.0.

## Consequences

- Checked by running `changeset version` on a copy of the repository:
  - The changeset in this change gives equations 0.1.1 and verify 0.1.1, with the kernel
    still at 0.1.0.
  - A later kernel minor changeset gives kernel 0.2.0 and leaves equations and verify alone.
  - Without the option, the same kernel changeset gives equations 1.0.0 and verify 1.0.0.
- The range promises that equations and verify work with every future 0.x kernel, although
  semver allows a 0.x minor release to break things. To keep the promise:
  - Release a kernel minor in the same pull request as a changeset for equations and verify,
    so CI tests them against the new kernel before anything publishes.
  - If equations comes to need something new in kernel 0.N, raise its lower bound to
    `>=0.N.0` in that release.
- At 1.0.0 the kernel leaves the range, and Changesets will bump equations and verify to a
  new major version, as intended.
- The option has "experimental" and "will change in patch" in its name. Check that it still
  exists whenever Changesets is upgraded.
