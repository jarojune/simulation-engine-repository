# ADR 0005: Test tags travel with the tests; packages ship their test reports

- **Status:** accepted
- **Date:** 2026-12-11
- **Plan item:** P1-D5

## Context

thermo-explore's Verified panels list, on every concept page, the tests tagged
`@concept:<slug>` or `@eq:<id>`, built from Vitest JSON reports by
`tools/build-test-report.ts`. Once most of those tests live in another repository, the site
cannot run them itself.

## Decision

- Moved tests keep their `@concept:` and `@eq:` tags verbatim.
- Each package writes its Vitest JSON report to `verification/vitest-<name>.json` and ships it
  in the tarball. The release workflow runs the tests immediately before building and
  publishing, so the report shipped is from the same commit as the code.
- thermo-explore's report tool resolves each `@simengr/*` dependency of `@thermo/core` and
  merges its shipped report. Each of those tests links to its source in this repository
  at the installed version's tag (`@simengr/<name>@<version>`).
- In phase 2, tags become `@claim:`.

## Consequences

- With 0.1.0 installed, the site's report holds all 1316 tests, 605 of them from the
  packages. All 124 tags have the same counts as before the move, and every package
  source link resolves.
- The panels show what the installed version was tested with, not a fresh run. A host that
  does not upgrade keeps the old report, which is correct.
- Each package's tarball carries its own test evidence.
