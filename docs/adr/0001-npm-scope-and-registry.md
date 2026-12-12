# ADR 0001: Publish public packages on npm under `@simengr`

- **Status:** accepted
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
- Trusted publishing was set up on npm for `@simengr/heat-grid` and `@simengr/thermal-network`
  on 2026-12-12, after their 0.1.1 releases. The release workflow installs npm 11, which uses
  it where it is set up and falls back to `NPM_TOKEN` elsewhere. The token goes once kernel,
  equations and verify are set up too.
