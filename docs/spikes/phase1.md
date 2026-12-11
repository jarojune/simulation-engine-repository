# Phase 1 results: the foundation is extracted

Phase 1 moved the shared physics foundation out of thermo-explore into three packages in
this repository, then switched thermo-explore to the published versions. The
[plan](../phase-1-plan.md) set a gate: behaviour must not change. This page records the
gate check, done on 2026-12-11.

- **Before:** thermo-explore at `4d11e58`, recorded in the
  [step 0 baseline](phase1-extract-baseline/README.md).
- **After:** thermo-explore at `bc2d862`, merged to main as `d6d551c` in
  [jarojune/thermo-explore#1](https://github.com/jarojune/thermo-explore/pull/1). It installs `@simengr/kernel`, `@simengr/equations` and
  `@simengr/verify` 0.1.0 from npm, not linked. Measurements are in
  [`phase1-result/`](phase1-result/README.md).
- **Decisions:** [ADRs 0001–0009](../adr/).

**Result: the gate passes.** No test was lost, added or changed. thermo-explore's checks pass,
and no page got bigger.

---

## Gate checklist

| Gate item                                                                                          | Result                                                                                                                                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The merged test inventory matches the baseline line for line; only file paths differ.              | **Pass.** 1316 tests, all passed. thermo-explore's 711 are identical to their baseline lines. The 605 in the packages' shipped reports, with `packages/core/src/` put back in front of their paths, are identical to the rest.                                               |
| No assertion, tolerance or seed changed; moved test files differ in import lines only.             | **Pass.** With import and re-export statements removed, all 34 test files (25 moved, 9 that stayed) are identical to `4d11e58`. [Details](#what-changed-besides-imports).                                                                                                    |
| thermo-explore `pnpm verify` passes with `@simengr/*` 0.1.0 from the registry.                     | **Pass.** Locally, and in CI on the branch, on the pull request and on main after the merge. Production deployed from `d6d551c`.                                                                                                                                             |
| thermo-explore end-to-end and axe tests pass.                                                      | **Pass.** 94 Playwright tests, including an axe check of every concept page, locally and in CI.                                                                                                                                                                              |
| Verified panels show the same per-concept and per-equation counts, and their source links resolve. | **Pass.** [`tags.txt`](phase1-result/tags.txt) is identical to the baseline: 36 concept tags and 88 equation tags. The 14 package test files that carry tags link to this repository at `@simengr/<name>@0.1.0`, and all 14 links return 200. The 17 local test files exist. |
| Every concept page stays within its JS budget; size changes are explained.                         | **Pass.** thermo-explore has no numeric per-page budget yet. Against the baseline, no page grew. [Details](#js-size).                                                                                                                                                        |
| Each package imports cleanly from plain Node 22 and passes the layering rules.                     | **Pass.** In an empty npm project, all 17 entry points of the published packages import with Node 22.23 and no bundler. `pnpm check:deps` passes here and in thermo-explore.                                                                                                 |
| `git log --follow` reaches each moved file's first thermo-explore commit; `Imported-From` on all.  | **Pass.** All 18 imported commits carry the trailer. For all 70 moved source files, and for `generate.py`, the oldest commit `--follow` finds names the same thermo-explore commit that first added the file.                                                                |
| ADRs for P1-D1 to P1-D9 are written.                                                               | **Pass.** [`docs/adr/`](../adr/).                                                                                                                                                                                                                                            |

## What changed besides imports

With import and re-export statements removed, each moved file was compared with its
original at `4d11e58`, and each file that stayed with its new version on thermo-explore's
main. The test files are identical. The other differences are:

- **Package entry files.** `index.ts` in each package, and `@thermo/core`'s `index.ts`, have new
  header comments and re-exports.
- **One comment line.** Moved source files have a `Source: thermo-explore at 4d11e58` line in
  their header comment. `models/index.ts` names the new real-fluids entry point.
- **The fluid tables.** The generated `models/data/*.ts` files cite CoolProp, IAPWS-95 and
  Tillner-Roth & Baehr in their headers. The generator now writes the citation; the numbers
  are unchanged.
- **`ENGINE_IDS` and `EngineId`.** These moved from `engine.ts` to thermo-explore's
  `engines/index.ts`, as planned.

## JS size

Measured with `tools/phase1-baseline.ts` against the baseline build:

| What                                  | Before (raw / gzip) | After (raw / gzip)  | Change     |
| ------------------------------------- | ------------------- | ------------------- | ---------- |
| JS loaded up front, every page        | 5615 / 2420 B       | 5615 / 2420 B       | 0          |
| Total JS, every concept page          | 1 023 397 / 334 785 | 1 023 389 / 334 766 | −8 / −19 B |
| `index.js` (the shared island bundle) | 414 052 / 135 586   | 414 048 / 135 574   | −4 / −12 B |
| `RealFluidCycles.js` (fluid tables)   | 88 715 / 39 608     | 88 711 / 39 601     | −4 / −7 B  |
| Every other chunk                     |                     |                     | 0          |

Why the two chunks shrank: a token-level diff of the minified chunks shows the same code in
a different order. The kernel's modules now come from `dist/` and are bundled in a
different order. In each chunk this let the minifier merge one `var` declaration into the
one next to it (`;var f=e();` became `,f=e()`), which saves exactly 4 bytes. Everything else
is renamed one-letter identifiers, and a new hash in the engine worker's file name.
Tree-shaking works as before ([ADR 0003](../adr/0003-ship-built-javascript.md)).

## What phase 1 found

Problems found while the code moved, and what was done:

- **The layering check could not fail, in either repository.** dependency-cruiser's
  `exclude: '(node_modules|dist|\.astro)/'` removed every npm module from the graph, so
  "core has no third-party imports" was never tested. Both repositories now exclude only
  build output, and a test import of `fast-check` into core is reported (thermo-explore
  commit `146702b`).
- **Hosts need models by name.** The engines and exercises that stay in thermo-explore import
  single functions such as `isingExact`. `@simengr/equations` exposed models only as
  namespaces, so the [dry run](phase1-dry-run.md) added one entry point per model before
  0.1.0.
- **One gap the dry run missed.** The site's `ReportedTest` type needed the new `url` field.
  The dry run had changed `Verified.astro` after its last full `pnpm verify`. Step 6 caught
  it with the site's type check.
- **Sigstore outage during the first release.** npm writes provenance to Sigstore's
  transparency log before uploading. During a Sigstore incident it returned 500s, and four
  attempts to publish `@simengr/equations` failed. `tools/retry-publish.ts` now retries
  those errors only. With it, equations published on its first attempt
  ([ADR 0006](../adr/0006-versioning.md)).
- **Peer ranges and Changesets.** With equations and verify taking the kernel as a peer
  dependency at `^0.x`, any minor kernel release makes Changesets release them as 1.0.0. The
  0.1.0 versions were therefore set by hand. [ADR 0010](../adr/0010-kernel-peer-range.md)
  fixes this for kernel 0.2.0.
- **Only one kernel can be installed.** thermo-explore's CI now runs `pnpm check:simengr`, which
  fails if `pnpm-lock.yaml` holds two versions of any `@simengr` package. A fake second
  kernel entry made it fail, as intended.

## Still to do (owner)

- **Trusted publishing.** Switch npm publishing to trusted publishing (OIDC from GitHub
  Actions), then delete the `NPM_TOKEN` secret. Trusted publishing needs npm 11.5.1 or
  later in the release job.

Done:

- "Allow GitHub Actions to create and approve pull requests" is on (2026-12-11), so
  `changesets/action` can open version pull requests.
- The kernel peer range is widened for kernel 0.2.0
  ([ADR 0010](../adr/0010-kernel-peer-range.md)).
