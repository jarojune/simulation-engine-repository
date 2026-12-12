# Phase 2 dry run (step 6)

Before anything was published, the four packages released in phase 2 were packed with
`pnpm pack` at their release versions:

- `@simengr/kernel` 0.2.0
- `@simengr/verify` 0.2.0
- `@simengr/heat-grid` 0.1.0
- `@simengr/thermal-network` 0.1.0

`@simengr/equations` stays at 0.1.1 from npm, since it has not changed. The tarballs were
installed into a local branch of thermo-explore at `d6d551c`, and step 7 was done there. The
result was checked against the same commit's `main`, measured on the same machine. Recorded
2026-12-12. Nothing was pushed to thermo-explore.

## Result

| Check                                      | `main` (`d6d551c`)                                    | Dry run                                                         |
| ------------------------------------------ | ----------------------------------------------------- | --------------------------------------------------------------- |
| thermo-explore `pnpm verify`               | passes                                                | passes, `check:simengr` included                                |
| End-to-end and axe tests (`pnpm test:e2e`) | 94 passed                                             | 94 passed                                                       |
| Golden traces                              | 60 recorded in step 0                                 | all 60 reproduced bit for bit by the engines in the tarballs    |
| Tests in the Verified report               | 1316, all passed, from 54 files                       | 1448: 1447 passed, 1 not applicable, from 61 files (see below)  |
| Tags                                       | 36 concepts, 88 equations                             | the same 124 tags, each with the same number of tests           |
| Tagged tests                               | —                                                     | identical: same tag, name and status for every one              |
| JS                                         | 1 063 845 B raw, 349 194 B gzip in 6 chunks, 41 pages | +31 843 B raw, +10 406 B gzip, in 2 of the 6 chunks (see below) |

**Tests.** The 132 extra tests come from the packages, not from thermo-explore:

| Source                     | `main` | Dry run | Change                                                    |
| -------------------------- | -----: | ------: | --------------------------------------------------------- |
| `@thermo/core`             |    574 |     549 | −25: the two engines' tests moved out                     |
| `@thermo/runtime`, `ui`    |    137 |     137 |                                                           |
| `@simengr/kernel`          |     68 |     125 | +57: contract v2 (0.1.0 → 0.2.0)                          |
| `@simengr/verify`          |      4 |      40 | +36: the conformance suite (0.1.1 → 0.2.0)                |
| `@simengr/equations`       |    533 |     533 |                                                           |
| `@simengr/heat-grid`       |      — |      37 | the 15 moved tests, plus claims and the conformance suite |
| `@simengr/thermal-network` |      — |      27 | the 10 moved tests, plus claims and the conformance suite |

The one test that does not pass is Thermal Network's conformance check for inputs, which
does not apply: the engine declares no inputs. The 25 moved tests appear in the Verified
panels under the same tags, names and statuses as before. They link to their files in this
repository at the release tags, `@simengr/heat-grid@0.1.0` and
`@simengr/thermal-network@0.1.0`.

**JS.** Two chunks bundle the engines: `index.js` and the engine worker. Each grew by 15.9 KB
raw and 5.1–5.3 KB gzipped. The rest is byte-identical:

| Chunk                | `main` raw / gzip | Dry run raw / gzip |
| -------------------- | ----------------: | -----------------: |
| `index.js`           | 414 048 / 135 574 |  429 970 / 140 713 |
| `engine-worker-*.js` |   46 071 / 16 848 |    61 992 / 22 115 |

The growth is the two engines' manifests, plain data with labels, descriptions, envelope
notes and references. Minified, they are 8.8 KB (Heat Grid) and 5.5 KB (Thermal Network).
The remainder is `applyInputs`, the engines' `diagnostics` and the kernel's
`envelopeDiagnostics`. thermo-explore uses none of it yet, but the manifest is part of each
engine object, so the bundler cannot drop it. The pages and their HTML are unchanged.

## What the dry run found

Nothing in the packages had to change. Step 7 needs three things besides the plan's wording,
all in thermo-explore:

- **Equations moves to `^0.1.1`.** thermo-explore's lockfile held `@simengr/equations`
  0.1.0, whose kernel peer range `^0.1.0` rejects kernel 0.2.0, and pnpm warned. 0.1.1 has
  the wider range (ADR 0010). With it, pnpm installs one copy of each package, with no
  warning.
- **Engine tests get source links.** `tools/build-test-report.ts` keeps the part of a
  package test's path inside this repository, but it only recognised `packages/<name>/src/`.
  The engines' tests live under `engines/`, so their links held the absolute path of the
  machine that ran them. The pattern now accepts both folders.
- **`@claim:` tags are hidden.** The engines' test names carry `@claim:<engine>/<id>` tags
  (step 4), and the report showed them in the Verified panels. The tool now strips them, as
  it strips `@concept:` and `@eq:` tags.

## Step 7 as done in the dry run

[`phase2-step7-dry-run.patch`](phase2-step7-dry-run.patch) holds the three modified files. It
leaves out `pnpm-lock.yaml`, which `pnpm install` rewrites. On a thermo-explore branch at
`d6d551c`:

```bash
git rm packages/core/src/engines/{heat-grid,thermal-network}{,.test}.ts
```

```bash
git apply --index /path/to/simulation-engine-repository/docs/spikes/phase2-step7-dry-run.patch
```

```bash
pnpm install
```

What it does:

- **`@thermo/core` dependencies:**
  - adds `@simengr/heat-grid` and `@simengr/thermal-network` at `^0.1.0`;
  - moves `@simengr/kernel` to `^0.2.0`, `@simengr/verify` to `^0.2.0` and
    `@simengr/equations` to `^0.1.1`.
- **`engines/index.ts`** imports `heatGrid` and `thermalNetwork` from the packages and
  re-exports both packages in place of the deleted files. `ENGINES`, `ENGINE_IDS` and the
  facade's exports keep their names. Every name the deleted files exported is still exported.
  The packages add five: `HeatGridInputs`, `applyHeatGridInputs`, `heatGridDiagnostics`,
  `ThermalNetworkInputs` and `thermalNetworkDiagnostics`.
- **`tools/build-test-report.ts`** gets the two changes above.

The patch asks for the packages from the registry. In the dry run they came from the
tarballs, through `pnpm.overrides` in the root `package.json`, which is not in the patch.

## How it was checked

- **Measurements.** `pnpm test`, `pnpm report:tests` and `pnpm build`, then the totals, tags
  and tagged tests read from `apps/site/src/data/test-report.json`, and every `.js` file in
  `apps/site/dist`. Gzip sizes use level 9.
- **Golden traces.** `pnpm golden <folder> docs/spikes/phase2-baseline --check` was pointed
  at a folder whose `heat-grid.ts` and `thermal-network.ts` re-export the `dist/` files
  installed from the tarballs. It reported "Every golden trace matches."
- **Pack check.** `pnpm check:pack` in this repository installs the same tarballs into an
  empty project. There it runs each engine's manifest check, every preset, the shipped
  `verification.json` and the worker determinism check.
