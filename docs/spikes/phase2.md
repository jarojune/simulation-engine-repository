# Phase 2 results: the first two engines are published on contract v2

Phase 2 defined engine contract v2 and its conformance suite, then moved thermo-explore's two
deterministic engines into this repository as `@simengr/heat-grid` and
`@simengr/thermal-network`. They were published, given gallery pages and reviewed, and
thermo-explore switched to them. The [plan](../phase-2-plan.md) set a gate: conformance and
claims pass for both engines, their gallery pages build from their manifests, and
thermo-explore must not notice. This page records the gate check, done on 2026-12-12.

- **Before:** thermo-explore at `d6d551c`, recorded in the
  [step 0 baseline](phase2-baseline/README.md), with its own engines.
- **After:** thermo-explore at `4dedd6c`, merged in
  [jarojune/thermo-explore#2](https://github.com/jarojune/thermo-explore/pull/2). It installs
  `@simengr/kernel` 0.2.0, `@simengr/verify` 0.2.0, `@simengr/heat-grid` 0.1.0 and
  `@simengr/thermal-network` 0.1.0 from npm, all published with provenance on 2026-12-12.
- **Physics review:** both engines approved by JRJune on 2026-12-12, version 0.1.0.
- **Decisions:** ADRs [0011–0014](../adr/) and [0016–0019](../adr/). ADRs 0017 and 0018 are
  proposed and wait for the owner's acceptance.

**Result: the gate passes.** Every golden trace and every moved test reproduces unchanged.
Both engines pass conformance and all their claims, both gallery pages build, and
thermo-explore's checks pass. Its only visible differences are the 132 tests the packages add
to its Verified report and about 10 KB of manifests in its JavaScript.

---

## Gate checklist

| Gate item                                                                                                   | Result                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every golden trace from step 0 is reproduced bit for bit by the published packages.                         | **Pass.** All 60 traces (Heat Grid 39, Thermal Network 21) match, checked with `pnpm golden <folder> docs/spikes/phase2-baseline --check` against the engines thermo-explore installed from npm. Each engine's tests also replay its traces in every CI run.                                                                                                                                   |
| The engine test inventory matches step 0: all 25 tests exist and pass, names differ only by `@claim:` tags. | **Pass.** All 25 tests in the [baseline list](phase2-baseline/tests.txt) are in the engines' Vitest reports and pass. With `@claim:` tags removed, every name is identical.                                                                                                                                                                                                                    |
| No tolerance or seed changed.                                                                               | **Pass.** Each moved test file was compared with its original at `d6d551c`, with import lines, `@claim:` tags and the added `claim(...)` calls removed. No assertion, tolerance or seed differs. [Details](#what-changed-in-the-moved-tests).                                                                                                                                                  |
| The conformance suite passes for both engines, in Node and in `worker_threads`.                             | **Pass.** Heat Grid 10/10 checks; Thermal Network 9/9, with the input check not applicable because it declares no inputs (P2-D3). The worker check runs in the engines' tests and again from the installed tarballs in `pnpm check:pack`.                                                                                                                                                      |
| Each fake engine that breaks a conformance rule fails exactly the matching check.                           | **Pass.** Verify's tests run 22 fake engines, each breaking one rule, against the nine run-time checks. Each fake is caught by its check, and the test asserts that check's exact problems. The fakes are not run through the other checks, and most could not pass them: any change to `step` also changes the golden traces. A separate test covers each way a model card falls out of step. |
| Every claim class that applies has at least one claim; `verification.json` ships in each package.           | **Pass.** Heat Grid: 15 claims in 5 classes. Thermal Network: 9 claims in 4 classes. Each model card names the classes it skips, with the reason, and the physics review accepted them. `pnpm check:pack` fails a package without `verification.json`.                                                                                                                                         |
| The admission checklist is ticked for both engines, physics review included.                                | **Pass.** [Below](#admission-checklist).                                                                                                                                                                                                                                                                                                                                                       |
| Both gallery pages build from their manifests, with at least two presets; removing a required field fails.  | **Pass.** Heat Grid has 5 presets, Thermal Network 4. The gallery tests remove each required field from both manifests, and each removal fails the page. Removing `model` from Heat Grid's real manifest made `astro build` exit 1. The pages are live at [simengr-gallery.pages.dev](https://simengr-gallery.pages.dev).                                                                      |
| thermo-explore `pnpm verify` and end-to-end tests pass on the published packages.                           | **Pass.** `pnpm verify` passes (core 549, runtime 41, ui 96 tests), and so do the 94 Playwright tests, including axe. CI passed on the pull request and on main, and production deployed from `4dedd6c`.                                                                                                                                                                                       |
| Verified panel counts and page sizes match the step 0 baseline, or the differences are explained.           | **Pass, with differences explained.** All 124 tags (36 concepts, 88 equations) have the same number of tests. The report has 132 more tests, all from the packages. Two JS chunks grow by about 5 KB gzipped each, from the manifests. [Details](#thermo-explore-before-and-after).                                                                                                            |
| ADRs for P2-D1 to P2-D11 are written.                                                                       | **Pass.** [Below](#decisions).                                                                                                                                                                                                                                                                                                                                                                 |

## What changed in the moved tests

With import lines, `@claim:` tags and `claim(...)` calls removed, the two moved test files differ
from their originals at `d6d551c` only in these ways:

- **Test functions take `ctx`.** 13 tests in Heat Grid and 6 in Thermal Network take Vitest's
  test context, which `claim(...)` needs.
- **Measurements to record.** Thermal Network has three added lines that compute the worst
  error for `claim(...)` to record, one loop that records each body's error, and one comment
  explaining a `toBeCloseTo` tolerance.

The engines' other tests (contract, claims added in phase 2, conformance) are new. They are
not in the step 0 inventory.

## Admission checklist

| Item                             | Heat Grid                                                                    | Thermal Network               |
| -------------------------------- | ---------------------------------------------------------------------------- | ----------------------------- |
| Pure and self-contained          | ✓ (layering and lint rules)                                                  | ✓                             |
| Manifest complete                | ✓                                                                            | ✓                             |
| Conformance in Node and a worker | ✓ 10/10                                                                      | ✓ 9/9 (inputs not applicable) |
| Claims dossier                   | ✓ 15 claims, 5 classes                                                       | ✓ 9 claims, 4 classes         |
| Spike recorded                   | ✓ [baseline](phase2-baseline/README.md) and [step 4](phase2-step4/README.md) | ✓                             |
| Model card                       | ✓ 7 references                                                               | ✓ 5 references                |
| Golden traces, 3 seeds           | ✓ 39 traces                                                                  | ✓ 21 traces                   |
| Gallery page builds              | ✓ 5 presets                                                                  | ✓ 4 presets                   |
| Physics review                   | ✓ approved 2026-12-12 (0.1.0), one comment                                   | ✓ approved 2026-12-12 (0.1.0) |

Heat Grid's review comment asked that the `block-in-air` preset say the air only conducts:
convection, which the model leaves out, would be significant in the real world. The preset's
description and the model card now say so. Both sign-offs, and that note, ship in 0.1.1, which
changes no number.

## thermo-explore before and after

Measured on thermo-explore's production build, before at `d6d551c` and after at `4dedd6c`:

| What                  | Before                       | After                                            |
| --------------------- | ---------------------------- | ------------------------------------------------ |
| Tests in the report   | 1316 from 54 files, all pass | 1448 from 61 files: 1447 pass, 1 not applicable  |
| Tags                  | 36 concepts, 88 equations    | the same 124, each with the same number of tests |
| Pages                 | 41                           | 41                                               |
| JS, all chunks        | 1 063 845 / 349 194 B gzip   | 1 095 688 / 359 600 B gzip                       |
| `index.js`            | 414 048 / 135 574            | 429 970 / 140 713 (+15 922 / +5 139)             |
| `engine-worker.js`    | 46 071 / 16 848              | 61 992 / 22 115 (+15 921 / +5 267)               |
| The other four chunks |                              | unchanged, byte for byte                         |

- **The new tests** are the packages' own: contract tests, claims added in phase 2 and the
  conformance suite. The one not applicable is Thermal Network's input check.
- **The JS growth** is the two manifests, which minify to 8.8 KB and 5.5 KB. Both chunks that
  carry the engines include them. No page's code changed otherwise.
- **The tagged tests** are the same tests with the same status. The engine tests now link to
  their source at `@simengr/heat-grid@0.1.0` and `@simengr/thermal-network@0.1.0`.

## Decisions

| Decision                       | ADR                                                                                       | Status                       |
| ------------------------------ | ----------------------------------------------------------------------------------------- | ---------------------------- |
| P2-D1 One package per engine   | [0016](../adr/0016-one-package-per-engine.md)                                             | accepted                     |
| P2-D2 v2 extends v1            | [0011](../adr/0011-engine-contract-v2.md)                                                 | accepted                     |
| P2-D3 Inputs overlap params    | [0011](../adr/0011-engine-contract-v2.md), [0013](../adr/0013-conformance-suite.md)       | accepted                     |
| P2-D4 Error estimates          | [0011](../adr/0011-engine-contract-v2.md)                                                 | accepted                     |
| P2-D5 Golden traces            | [0013](../adr/0013-conformance-suite.md), [0017](../adr/0017-claims-and-golden-traces.md) | 0013 accepted; 0017 proposed |
| P2-D6 Claims and tags          | [0013](../adr/0013-conformance-suite.md), [0017](../adr/0017-claims-and-golden-traces.md) | 0013 accepted; 0017 proposed |
| P2-D7 Snapshot layouts         | [0012](../adr/0012-snapshot-layouts.md)                                                   | accepted                     |
| P2-D8 Gallery                  | [0014](../adr/0014-gallery.md)                                                            | accepted                     |
| P2-D9 Bibliography             | [0018](../adr/0018-shared-bibliography.md)                                                | proposed                     |
| P2-D10 Physics review          | [0019](../adr/0019-physics-review.md)                                                     | accepted                     |
| P2-D11 Conformance in a worker | [0013](../adr/0013-conformance-suite.md)                                                  | accepted                     |

## Found along the way

- **Thermal Network got faster.** The conformance suite's allocation budget found about
  1.25 KB allocated per step. Removing it made a step 2–4 times faster, with every golden
  trace unchanged ([step 4](phase2-step4/README.md)).
- **Heat Grid's envelope bounds starting temperatures too.** `T0` and `Thot` set starting
  temperatures as well as live ones, so the 250–400 K envelope applies to both.
- **Equations 0.1.0 rejects kernel 0.2.0.** Its peer range was `^0.1.0`; thermo-explore moved
  to equations 0.1.1, whose range is `>=0.1.0 <1.0.0` (ADR 0010).
- **thermo-explore's test report** needed source links for `engines/` and to drop `@claim:`
  tags from names. Both were found in the [dry run](phase2-dry-run.md) before release.
- **Changesets bumps only `package.json`.** An engine also names its version in its manifest
  and model card, so the first patch release would have failed its own CI. The release
  workflow now syncs all three (ADR 0016).

## Left for later

- **Release heat-grid and thermal-network 0.1.1,** which carry the review sign-offs. Merging
  the step 8 pull request opens the Release PR; merging that publishes them.
- **Trusted publishing.** Set it up for all five packages on npm, then delete the `NPM_TOKEN`
  secret (ADR 0001).
- **Accept or change ADRs 0017 and 0018.**
- **Phase 3:** the stochastic engines, the error-bar estimator, and the browser worker host,
  which brings live demos to the gallery and a browser run to the conformance suite.
