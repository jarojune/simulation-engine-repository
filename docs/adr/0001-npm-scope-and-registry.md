# ADR 0001: Publish public packages on npm under `@simengr`

- **Status:** accepted. Amended on 2026-12-15, with the owner's agreement, for packages
  published for the first time, and on 2027-01-01 for npm's expiry rule, which the owner accepts by
  merging it (see the amendments).
- **Date:** 2026-12-10 (decided); recorded 2026-12-11
- **Plan item:** P1-D1 in the [phase 1 plan](../phase-1-plan.md)

## Context

The shared foundation leaves thermo-explore as packages that thermo-explore, and later
other hosts, install. The packages need a registry and a scope. The scope `simeng` was
already taken on npm.

## Decision

- Publish to the public npm registry under the `@simengr` organisation scope:
  `@simengr/kernel`, `@simengr/equations` and `@simengr/verify`.
- Every package is public (`publishConfig.access: public`) and is published from CI with
  npm provenance (`publishConfig.provenance: true`), so each tarball links to the workflow run
  and commit that built it.
- Not GitHub Packages: it needs a token even to install public packages, which gets in the
  way of CI and of anyone outside the project.

## Consequences

- `npm install @simengr/kernel` works anywhere without credentials. The packages are listed on
  npmjs.com with a provenance badge.
- Publishing depends on Sigstore's transparency log, which is outside our control. During a
  Sigstore incident on 2026-12-11 it rejected uploads intermittently, and
  `tools/retry-publish.ts` now retries those failures (see [ADR 0006](0006-versioning.md)).
- The first releases used an `NPM_TOKEN` repository secret. Once the packages existed, the
  plan is to switch to npm trusted publishing (OIDC from GitHub Actions) and delete the token.
- Trusted publishing is set up on npm for all five packages: the two engines after their 0.1.1
  releases, then kernel, equations and verify, all on 2026-12-12. The release workflow
  installs npm 11, which trusted publishing needs, and no longer passes a token. The
  `NPM_TOKEN` secret can be deleted.

## Amendment: first publication of a new package (2026-12-15)

npm can set up trusted publishing only for a package that already exists. Phase 3 releases
five new packages (`@simengr/runtime` and four engines) beside four that publish through
trusted publishing. The owner chose on 2026-12-15 to publish them as phase 2 did:

- The owner saves a short-lived npm granular access token, able to publish under `@simengr`, as
  the `NPM_TOKEN` repository secret, and the release workflow passes it for that release.
  npm uses trusted publishing where it is set up and the token otherwise, so every first
  version still has provenance.
- After the release, the owner sets up trusted publishing for the new packages and deletes
  the token, and a follow-up pull request stops passing it.

A later phase that adds packages does the same.

## Amendment: npm expires unused trusted publishing (2027-01-01)

Since October 2026 npm expires a trusted publishing setting two days after it is made, unless a
publish has used it ([npm's documentation](https://docs.npmjs.com/trusted-publishers)). npm also
checks nothing when the setting is saved, and its default allows only staged publishing. So, for a
new package:

- The setting must allow `npm publish`, which the release workflow uses.
- A release without the token follows within two days of setting it up. It can be a patch with no
  change to the code.
- If it expires, or a field is wrong, the owner deletes it and makes a new one, which starts a new
  two days. Then the release workflow is run again: it publishes only the versions npm lacks.
