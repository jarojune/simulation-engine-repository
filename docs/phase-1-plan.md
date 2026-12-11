# Phase 1 plan: extract the foundation

**Goal.** Move the shared physics foundation out of thermo-explore into three packages in
this repository: `@simengr/kernel`, `@simengr/equations` and `@simengr/verify`. Then make
thermo-explore use the published packages, with no change in behaviour.

**Gate.** Every test that exists in thermo-explore today still exists, in one repository
or the other, and passes with no assertion or tolerance changed. thermo-explore's
`pnpm verify` and end-to-end tests pass, and its Verified panels list the same tests per
concept and per equation as before.

No physics changes in this phase. Nothing is renamed, no engine moves, and contract v2
is not started. Phase 1 changes only where code lives and how it is built and
published.

Baseline: thermo-explore at `4d11e58` ("Add references to every concept page"). Its
`packages/core` is identical to the one at `2c75cac`, where this plan was first drafted;
the two commits since changed only the site and its tooling. Packages publish under the
`@simengr` npm scope. The overall design is in the [repository concept](concept.md).

---

## 1. What moves where

Everything below is under `packages/core/src/` in thermo-explore.

| Source in thermo-explore                                                   | Destination                          | Notes                                                                                       |
| -------------------------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------- |
| `units/`                                                                   | `@simengr/kernel`                    | Dimensions, units, unit systems (reduced units), dimensional formula checker                |
| `constants/`                                                               | `@simengr/kernel`                    | SI defining constants and constants derived from them                                       |
| `quantities/`                                                              | `@simengr/kernel`                    | The quantity registry                                                                       |
| `numerics/`                                                                | `@simengr/kernel`                    | RNG, roots, ODEs, quadrature, statistics, special functions, differentiation, interpolation |
| `engines/engine.ts`, except `ENGINE_IDS` and `EngineId`                    | `@simengr/kernel`                    | Engine contract v1, `ParamSpec`, `defaultParams`, `clampParams`, `isRelevant`               |
| `equations/define.ts`                                                      | `@simengr/kernel`                    | The equation _format_ (`defineEquation`, `Equation`, `EquationError`); see P1-D2            |
| `equations/` (everything else: `registry.ts`, `unit0`…`unit6`, `latex.ts`) | `@simengr/equations`                 | The equation _content_; file names and exports unchanged in this phase                      |
| `models/`, except `dice.ts` and `boundary.ts`                              | `@simengr/equations`                 | Analytic models, including `models/data/` and the `./real-fluids` subpath export            |
| `laws.test.ts`                                                             | `@simengr/equations`                 | The laws of thermodynamics as property tests over the models                                |
| `tools/fluid-tables/generate.py` (repo root `tools/`)                      | `packages/equations/tools/`          | Generator for the CoolProp-derived property tables; travels with the tables                 |
| `testing/`                                                                 | `@simengr/verify`                    | Equation contract checks (examples, round trip, dimensional covariance)                     |
| `engines/` (all engines and their tests), `ENGINE_IDS`                     | Stays in thermo-explore              | Engines move in phases 2 and 3                                                              |
| `exercises/`                                                               | Stays in thermo-explore, permanently | Teaching content                                                                            |
| `models/dice.ts`, `models/boundary.ts`                                     | Stays in thermo-explore, permanently | Teaching toys behind the Dice Sampler and Boundary Explorer widgets (decided)               |

Tests move with the code they test. Everything that moves keeps its git history (P1-D9).

### Package dependencies after phase 1

```mermaid
flowchart TB
  subgraph thermo["thermo-explore"]
    site["apps/site, packages/ui, packages/runtime"]
    core["@thermo/core<br/><small>facade + engines + exercises + dice, boundary</small>"]
  end
  subgraph repo["simulation-engine-repository"]
    equations["@simengr/equations<br/><small>registry, models</small>"]
    verify["@simengr/verify<br/><small>contract checks · dev only</small>"]
    kernel["@simengr/kernel<br/><small>contracts, units, quantities, constants, numerics</small>"]
  end
  site --> core
  core --> equations
  core --> kernel
  equations --> kernel
  verify --> kernel
  equations -. "dev" .-> verify
```

`@simengr/kernel` depends on nothing. `@simengr/equations` and `@simengr/verify` depend only
on the kernel. Nothing in this repository depends on thermo-explore.

---

## 2. Decisions to record as ADRs

All nine are recorded, as [ADRs 0001–0009](adr/), and accepted.

| #     | Decision                          | Recommendation                                                                                                                                                                                                                                                                                                                                                                                                                                           | Input       |
| ----- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| P1-D1 | npm scope and registry            | Public packages on npm under the `@simengr` organisation scope. GitHub Packages needs a token even for public installs, which gets in the way of CI and outside users.                                                                                                                                                                                                                                                                                   | **decided** |
| P1-D2 | Where the equation format lives   | `defineEquation` and the `Equation` types go in the kernel, next to the engine contract. Today `testing/contracts.ts` imports `Equation` from `equations/`, and the equation tests import `testing/`. This placement removes that cycle.                                                                                                                                                                                                                 |             |
| P1-D3 | Ship built JavaScript             | Each package publishes `dist/` (ES modules, `.d.ts`, source maps) built with `tsc`, plus an `exports` map with `types` and `import` conditions. Node does not strip types from files in `node_modules`, and non-Vite hosts need plain JS. In the workspace, `exports` points at `src/`; `publishConfig.exports` swaps in `dist/` when packed. Relative imports carry a `.js` extension, enforced by type checking each package with NodeNext resolution. |             |
| P1-D4 | Pure move                         | No exported identifier, file name, equation id or quantity id changes. Reorganising equations by domain instead of by curriculum unit waits for a later phase and will ship with deprecated aliases.                                                                                                                                                                                                                                                     |             |
| P1-D5 | Test tags and the Verified panels | Moved tests keep their `@concept:` and `@eq:` tags verbatim. Each package ships its Vitest JSON report in `verification/`, and thermo-explore's report tool merges those reports in. Tags become `@claim:` in phase 2.                                                                                                                                                                                                                                   |             |
| P1-D6 | Versioning                        | Changesets, with each package versioned independently and starting at 0.1.0. `@simengr/equations` and `@simengr/verify` declare the kernel as a peer dependency, so a host never ends up with two copies of the quantity registry.                                                                                                                                                                                                                       |             |
| P1-D7 | Toolchain parity                  | Same versions as thermo-explore: Node 22.23, pnpm 10.28, TypeScript ~6.0, Vitest 5, fast-check 4. The ESLint purity rules, Prettier config and dependency-cruiser layering rules are copied over.                                                                                                                                                                                                                                                        |             |
| P1-D8 | Facade in thermo-explore          | `@thermo/core` keeps its public surface by re-exporting the new packages. The 72 files in runtime, ui, site and tools that import `@thermo/core` do not change in this phase.                                                                                                                                                                                                                                                                            |             |
| P1-D9 | Git history                       | Import the moved paths with their history (`git filter-repo` on a copy of thermo-explore, step 1b), so `git blame` still leads to the commits that justified each tolerance.                                                                                                                                                                                                                                                                             | **decided** |

---

## 3. Work breakdown

Each step is one pull request, except that steps 1b–4 share one. Steps 1–4 are in this repository; steps 6–7 are in
thermo-explore.

### Step 0: baseline (done 2026-12-11)

Record what "unchanged" means before anything moves. Recorded in
[`docs/spikes/phase1-extract-baseline/`](spikes/phase1-extract-baseline/README.md) in this
repository, by `tools/phase1-baseline.ts`, which also runs the comparison in step 8.

- Run `pnpm test` and save a sorted inventory from the Vitest JSON reports: one line per
  test (`file › describe › test`) and its status.
- Save the counts per `@concept:` and `@eq:` tag from `apps/site/src/data/test-report.json`.
- Save the built JS size of every concept page from `apps/site/dist`, and of every JS chunk.

### Step 1: scaffold this repository (done 2026-12-11)

- pnpm workspace with `packages/kernel`, `packages/equations` and `packages/verify`.
- `tsconfig.base.json` copied from thermo-explore. Each package gets a `tsconfig.json` for
  type checking and a `tsconfig.build.json` that emits to `dist/`.
- ESLint, with the purity rules applied to `packages/*/src/**` (no DOM globals, no timers,
  no `Math.random`). Prettier config copied verbatim.
- dependency-cruiser rules: kernel depends on nothing; equations and verify depend only
  on the kernel; no third-party runtime dependencies in any package; no cycles.
- A Vitest config per package with the JSON reporter writing to
  `packages/<pkg>/verification/vitest-<pkg>.json`.
- CI: lint, format check, typecheck, layering rules, tests, build, and a pack check that
  runs `pnpm pack` and imports each tarball from a plain Node script.
- Changesets; `.nvmrc`; `packageManager` pinned.
- The `simengr` organisation exists on npm (free plan, created 2026-12-10; `simeng` was
  taken). Give CI a token or trusted-publishing access to it.
- Every package sets `"publishConfig": { "access": "public" }`. npm publishes scoped
  packages as private by default, and the free plan has no private packages.
- Until a package's code arrives, its Vitest config sets `passWithNoTests`. Steps 2–4
  remove it.
- Found while scaffolding: thermo-explore's dependency-cruiser config excludes
  `node_modules/`, which hides every third-party import from its "no runtime
  dependencies" rule. This repository's config excludes only `dist/` and `verification/`,
  and the rule is checked against deliberate violations.

### Step 1b: import the moved files with their history (done 2026-12-11)

Steps 2–4 start from files that arrive with their full thermo-explore history, not from
copies.

1. Make a fresh, **full** clone of thermo-explore at the baseline commit (a shallow clone
   would cut the history short).
2. Find any earlier names of the moved files (`git log --follow --name-status` on each
   directory) and add them to the path list, so history from before a rename is kept.
3. Run `git filter-repo` with `--path` for each moved path and `--path-rename` to its new
   home:

   | From (thermo-explore)                                                | To (this repository)                       |
   | -------------------------------------------------------------------- | ------------------------------------------ |
   | `packages/core/src/units/`, `constants/`, `quantities/`, `numerics/` | `packages/kernel/src/` (same folder names) |
   | `packages/core/src/engines/engine.ts`                                | `packages/kernel/src/engines/engine.ts`    |
   | `packages/core/src/equations/define.ts`                              | `packages/kernel/src/equations/define.ts`  |
   | `packages/core/src/equations/` (the rest)                            | `packages/equations/src/equations/`        |
   | `packages/core/src/models/`                                          | `packages/equations/src/models/`           |
   | `packages/core/src/laws.test.ts`                                     | `packages/equations/src/laws.test.ts`      |
   | `packages/core/src/testing/`                                         | `packages/verify/src/testing/`             |
   | `tools/fluid-tables/`                                                | `packages/equations/tools/fluid-tables/`   |

4. A second `git filter-repo --invert-paths` pass removes `dice.ts`, `boundary.ts` and their
   tests, which stay in thermo-explore.
5. A `--commit-callback` adds an `Imported-From: jarojune/thermo-explore@<original sha>`
   trailer to every rewritten commit. Commit hashes change when history is rewritten,
   and the trailer keeps each commit traceable to the original.
6. Merge the result into this repository with `git merge --allow-unrelated-histories`.
   Then remove `ENGINE_IDS` and `EngineId` from `engine.ts` in a separate commit; they
   stay in thermo-explore.

`git filter-repo` runs on a throwaway clone, so thermo-explore's own history is never
rewritten. The files stay in thermo-explore until step 6 deletes them there.

Result: 71 files and the 18 thermo-explore commits that touched them, each with its
trailer. No moved file was ever renamed, so no earlier paths were needed. Every imported
file is byte-identical to thermo-explore at `4d11e58`, and every commit keeps its original
message, author and date. The imported files do not pass the type check, layering rules
or tests until steps 2–4 fix their imports, so steps 1b–4 go into one pull request.

### Step 2: `@simengr/kernel` (done 2026-12-11)

- Start from the files imported in step 1b: `units/`, `constants/`, `quantities/`,
  `numerics/`, the contract part of `engines/engine.ts`, and `equations/define.ts`, with
  their tests. Fix import paths only: package names in place of relative paths across
  packages, and a `.js` extension on every relative import (P1-D3).
- `src/index.ts` exports the same names `@thermo/core` exports for these modules,
  including the `constants` and `quantities` namespace exports.
- Header comments that cite curriculum sections or `docs/architecture.md` keep their
  wording, with one added line naming thermo-explore as the source. Model cards replace
  these comments in phase 2.
- Done as planned, plus one entry point: `@simengr/kernel/constants` exports the constants
  individually (the same names as the `constants` namespace). Equations import `R`, `k_B`,
  `c`, `h`, `sigma_SB` and `b_Wien` by name; without the subpath, they would have needed
  code changes, not just import changes.

### Step 3: `@simengr/verify` (done 2026-12-11)

- Start from `testing/contracts.ts` and its test, imported in step 1b. It now imports
  `Equation` from the kernel.
- No new helpers in this phase. Shared helpers duplicated across engine tests (`rel`,
  `runToSteady`) are extracted in phase 2, when the engines arrive.

### Step 4: `@simengr/equations` (done 2026-12-11)

- Start from the imported `equations/` (except `define.ts`) and `models/` (except `dice.ts`
  and `boundary.ts`), with `models/data/` and their tests, plus `laws.test.ts`.
- Keep the `./real-fluids` subpath export, so pages that don't use the fluid tables don't
  load them.
- `tools/fluid-tables/generate.py` arrives in `packages/equations/tools/` with its history.
  Keep its pinned CoolProp version, and check that the tables carry the attribution
  CoolProp asks for.
- `@cortex-js/compute-engine` stays a dev dependency, used only by `latex.test.ts`.
- Done as planned. `equations/index.ts` no longer re-exports `define.ts`, which is now in
  the kernel (P1-D2), and `models/index.ts` no longer exports `dice` and `boundary`. One
  test, `equations/contracts.test.ts`, took the `Equation` type through that re-export;
  its import line now takes it from the kernel.
- The generator writes to its new path, and regenerating with CoolProp 8.1.0 reproduces
  both data files byte for byte. It now also writes the citation CoolProp asks for, and the
  two equations of state the tables follow (IAPWS-95 for water, Tillner-Roth and Baehr 1994
  for R134a), into both files. The equations README repeats it.

Checks on the result of steps 1b–4, against the step 0 baseline:

- The 605 moved tests (kernel 68, verify 4, equations 533) pass. Their names and statuses
  match the baseline line for line; only paths differ.
- All 25 moved test files differ from thermo-explore in import lines only.
- The names exported by the kernel and equations together are exactly `@thermo/core`'s,
  minus the engines, exercises, `dice` and `boundary`, with none exported twice.
  `@simengr/equations/real-fluids` and `@simengr/verify` export the same names as
  `@thermo/core/real-fluids` and `@thermo/core/testing`.
- The pack check imports every entry point, subpaths included, from plain Node.

### Step 5: release 0.1.0

- Dry run first: install the three tarballs from `pnpm pack` into a thermo-explore branch
  and run step 6 against them.
- Then publish 0.1.0 of all three packages from CI with npm provenance, and tag the
  release.
- Dry run done 2026-12-11 ([write-up](spikes/phase1-dry-run.md)): thermo-explore's
  `pnpm verify` and end-to-end tests pass on the tarballs, and its tests, tag counts and JS
  sizes match the baseline. It found one gap, fixed before publishing: code that stays in
  thermo-explore imports model functions by name, so `@simengr/equations` gained one entry
  point per model (`@simengr/equations/models/<name>`).
- The three versions are set to 0.1.0 by hand, with no changeset. A "minor" changeset from
  0.0.0 would make equations and verify 1.0.0, because Changesets bumps a package's major
  version when a peer dependency moves outside its range (`^0.0.0` here).
- `.github/workflows/release.yml` runs on every push to main: tests, build and pack check,
  then `changesets/action`, which opens a "Release packages" pull request when changesets
  are pending, or else publishes every version not yet on npm, tags it
  (`@simengr/<name>@<version>`) and creates a GitHub release. The first releases use the
  `NPM_TOKEN` secret; trusted publishing replaces it once the packages exist.
- Released 2026-12-11: all three packages are published at 0.1.0 with provenance, tagged
  and released. `@simengr/kernel` and `@simengr/verify` went out on the third attempt;
  `@simengr/equations` failed four times. npm records provenance in Sigstore's
  transparency log before uploading, and the log was failing uploads intermittently
  during a [Sigstore incident](https://status.sigstore.dev/incident/701149). The release
  workflow now runs `changeset publish` through `tools/retry-publish.ts`, which retries it
  after transparency-log 5xx and 429 errors only (up to five attempts, with growing
  pauses); versions already on npm are skipped. With it, equations published on the first
  attempt.

### Step 6: switch thermo-explore to the packages (done 2026-12-11)

Done in [jarojune/thermo-explore#1](https://github.com/jarojune/thermo-explore/pull/1) (merged as `d6d551c`), against the published 0.1.0
packages, as planned below. Two additions there: the dependency-cruiser `exclude` no
longer hides `node_modules` (it had made core-has-no-runtime-deps unable to fail), and
`pnpm check:simengr` fails CI if `pnpm-lock.yaml` holds more than one version of any
`@simengr` package.

- Add `@simengr/kernel` and `@simengr/equations` to `@thermo/core`, and `@simengr/verify` as
  a dev dependency.
- Rewrite `packages/core/src/index.ts` to re-export from the packages, then the local
  engines, exercises, `dice` and `boundary`. The `./real-fluids` and `./testing` subpath
  exports point at the packages.
- Delete the moved directories and files.
- Change the relative imports in `engines/`, `exercises/`, `dice.ts` and `boundary.ts` to
  package imports. Only import lines change in these files.
- Keep `ENGINE_IDS` and `EngineId` in `engines/index.ts`; `tools/check-content.ts` and
  `content.config.ts` import them from there.
- Update dependency-cruiser: `@thermo/core` may import `@simengr/*` packages and nothing
  else from npm.

### Step 7: Verified panels (done 2026-12-11, in the same pull request)

The report has 1316 tests, 605 of them from the three packages' reports. Concept and
equation tags match the baseline, and the package tests link to their source at the
`@simengr/<name>@0.1.0` tag.

- `tools/build-test-report.ts` also reads `node_modules/@simengr/*/verification/*.json`.
  (pnpm installs them under `packages/core/node_modules`; the dry run resolves each
  package from `@thermo/core`'s dependencies.)
- Source links for tests from those reports point to this repository on GitHub, at the
  tag of the installed version.
- Compare the per-concept and per-equation counts against the step 0 baseline.

### Step 8: gate check and write-up (done 2026-12-11)

The gate passes. Results are in [`docs/spikes/phase1.md`](spikes/phase1.md), and the
decisions are recorded as [ADRs 0001–0009](adr/).

- Run the gate checklist below.
- Record the results in `docs/spikes/phase1.md` and the decisions as ADRs 0001–0009
  in this repository.

---

## 4. Gate checklist

- [x] The test inventory, merged across both repositories, matches the step 0 baseline
      line for line. Only file paths differ; no test is missing, added or skipped.
- [x] No assertion, tolerance or seed changed. `git diff` of every moved test file shows
      import lines only.
- [x] thermo-explore `pnpm verify` passes, using `@simengr/*` 0.1.0 installed from the
      registry, not linked.
- [x] thermo-explore end-to-end and axe tests pass.
- [x] Verified panels show the same per-concept and per-equation test counts as the
      baseline, and their source links resolve.
- [x] Every concept page stays within its JS budget. Any size change against the baseline
      is explained in `docs/spikes/phase1.md`.
- [x] Each package imports cleanly from a plain Node 22 script (no bundler) and passes
      the layering rules.
- [x] `git log --follow` on any moved file reaches its first thermo-explore commit, and
      every imported commit carries an `Imported-From` trailer.
- [x] ADRs for P1-D1 to P1-D9 are written.

---

## 5. Risks

| Risk                                                                                                                                       | Mitigation                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pages get bigger because Vite now gets prebuilt JS instead of TypeScript source                                                            | `sideEffects: false`, ES modules only, one module per source file in `dist/` so tree-shaking still works. Measured against the step 0 baseline.                                             |
| Two copies of the kernel get installed (for example, equations pinned to an older kernel)                                                  | Kernel as a peer dependency of equations. `pnpm check:simengr` in thermo-explore's CI fails if the lockfile holds more than one version.                                                    |
| Verified panels quietly lose tests                                                                                                         | The step 7 count comparison is a gate item, not a spot check.                                                                                                                               |
| Vocabulary from the course leaks into a general library (`@concept:` tags, curriculum comments)                                            | Accepted for phase 1 to keep the move pure. Phase 2 replaces tags with `@claim:` and comments with model cards.                                                                             |
| Fixing an equation or model now means a release and an upgrade in thermo-explore                                                           | Changesets plus a short release workflow. During development, thermo-explore can point at a local checkout with `pnpm link`, but CI always uses the registry.                               |
| The next kernel minor release (0.2.0) falls outside equations' and verify's `^0.1.0` peer range, so Changesets would release them as 1.0.0 | Before that release, widen the peer ranges (for example `>=0.1.0 <1.0.0`) and set Changesets' `onlyUpdatePeerDependentsWhenOutOfRange`, or accept the major bump. Seen in the step 5 trial. |

---

## 6. Out of scope

- Engine contract v2, manifests, ledgers and claims (phase 2).
- Moving any engine (phases 2 and 3).
- The runtime package, error-bar estimation outside the UI, run records and hosts
  (phases 3 and 4).
- The gallery site (phase 2 onwards).
- Renaming equation files or exports by domain (later, with aliases).
- The bibliography. thermo-explore's `apps/site/src/references.ts` and its Crossref DOI
  check (`tools/check-references.ts`) stay in the site, because nothing that moves in
  phase 1 cites it. They are the model for model-card references in phase 2.

## 7. Resolved questions

Answered on 2026-12-10:

1. **npm scope (P1-D1).** Packages publish under `@simengr`. The `simengr` organisation
   is created on npm; `simeng` was already taken.
2. **Teaching toys.** `dice.ts` and `boundary.ts` stay in thermo-explore permanently.
3. **History (P1-D9).** Moved files keep their git history, imported as in step 1b.

No open questions remain for phase 1.
