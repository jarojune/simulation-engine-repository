# Phase 1 dry run (step 5)

Before publishing 0.1.0, the three packages were packed (`pnpm pack`) at 0.1.0 and installed
from the tarballs into a local branch of thermo-explore at `4d11e58`. Steps 6 and 7 were then
done there and checked against the [step 0 baseline](phase1-extract-baseline/README.md).
Recorded 2026-12-11; nothing was pushed to thermo-explore.

## Result

| Check                                      | Result                                                                                                                                              |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| thermo-explore `pnpm verify`               | Passes: lint, format, typecheck, layering rules, 711 tests, test report, content check, build                                                       |
| End-to-end and axe tests (`pnpm test:e2e`) | 94 passed                                                                                                                                           |
| Tests left in thermo-explore               | 711, identical to the baseline's lines for `engines/`, `exercises/`, `dice`, `boundary`, `runtime` and `ui`                                         |
| Tests in the packages                      | 605, identical to the baseline's other lines apart from paths (checked in steps 2–4)                                                                |
| Verified panels                            | 1316 tests, 36 concept tags, 88 equation tags; per-tag counts identical to `tags.txt`                                                               |
| JS per chunk                               | `index.js` −12 B and `RealFluidCycles.js` −7 B gzipped; every other chunk byte-identical in size. Every page is within 19 B gzipped of the baseline |

## What the dry run changed in the packages

One gap, fixed before publishing: thermo-explore's engines, exercises and engine tests import
named functions from eight model files (for example `isingExact` from `models/stat-mech`),
but `@simengr/equations` exposed models only as namespaces (`statMech`). Without a change,
those files would have needed code changes, which step 6 rules out. `@simengr/equations` now
has one entry point per model, `@simengr/equations/models/<name>`, listed explicitly so the
generated data tables stay private. Each exports the same names as the model's namespace.

## Step 6 as done in the dry run

[`phase1-step6-dry-run.patch`](phase1-step6-dry-run.patch) holds every added and modified
file (it leaves out `pnpm-lock.yaml`, which `pnpm install` rewrites). To reproduce, on a
thermo-explore branch at `4d11e58`:

```bash
git rm -r packages/core/src/{units,constants,quantities,numerics,equations,testing} packages/core/src/laws.test.ts packages/core/src/engines/engine.ts
```

```bash
git rm $(git ls-files packages/core/src/models | grep -vE '/(dice|boundary)(\.test)?\.ts$')
```

```bash
git apply --index /path/to/simulation-engine-repository/docs/spikes/phase1-step6-dry-run.patch
```

```bash
pnpm install
```

The patch depends on `^0.1.0` of the three packages from the registry. In the dry run they
came from the tarballs.

What it does:

- `@thermo/core` depends on `@simengr/kernel` and `@simengr/equations`, with
  `@simengr/verify` as a dev dependency. `@cortex-js/compute-engine` is dropped: only
  `latex.test.ts` used it, and that test moved.
- `src/index.ts` re-exports both packages, then `dice`, `boundary`, the engines and the
  exercises. `./real-fluids` and `./testing` point at `src/real-fluids.ts` and
  `src/testing.ts`, which re-export `@simengr/equations/real-fluids` and `@simengr/verify`.
- In `engines/`, `exercises/`, `dice` and `boundary`, 77 import lines change and nothing
  else. Prettier rewraps one test's imports.
- `ENGINE_IDS` and `EngineId` move from the deleted `engine.ts` into `engines/index.ts`.
- dependency-cruiser: `core-has-no-runtime-deps` allows `@simengr/*`. (thermo-explore's
  `exclude` of `node_modules/` still hides every npm import from that rule; see the step 1
  notes in the plan.)
- Step 7: `tools/build-test-report.ts` reads the Vitest reports in each installed
  `@simengr` package's `verification/` folder. Those tests get a `url` to this repository at
  the release tag of the installed version (`@simengr/kernel@0.1.0`), and `Verified.astro`
  links to it.

The source links from the package reports resolve only once the release tags exist.
