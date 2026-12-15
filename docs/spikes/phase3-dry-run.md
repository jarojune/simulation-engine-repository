# Phase 3 dry run (step 8)

Before anything was published, the nine packages released in phase 3 were packed with
`pnpm pack` at their release versions:

- `@simengr/kernel` 0.3.0 and `@simengr/verify` 0.3.0
- `@simengr/runtime` 0.1.0
- `@simengr/heat-grid` 0.1.2 and `@simengr/thermal-network` 0.1.2
- `@simengr/monte-carlo`, `@simengr/quanta-exchange`, `@simengr/particle-lab` and
  `@simengr/piston-lab` 0.1.0

`@simengr/equations` stays at 0.1.1 from npm, since it has not changed. The tarballs were
installed into a local branch of thermo-explore at `4dedd6c`, its `main`, and step 9 was done
there. The result was checked against the same commit's `main`, measured on the same machine.
Recorded 2026-12-15. Nothing was pushed to thermo-explore.

## Result

| Check                                      | `main` (`4dedd6c`)                                    | Dry run                                                         |
| ------------------------------------------ | ----------------------------------------------------- | --------------------------------------------------------------- |
| thermo-explore `pnpm verify`               | passes                                                | passes, `check:simengr` included                                |
| End-to-end and axe tests (`pnpm test:e2e`) | 93 passed, 1 failed (see below)                       | 94 passed                                                       |
| Golden traces                              | 129 recorded in step 0, 60 in phase 2                 | all 189 reproduced bit for bit by the engines in the tarballs   |
| Tests in the Verified report               | 1448: 1447 passed, 1 not applicable, from 61 files    | 1616: 1610 passed, 6 not applicable, from 70 files (see below)  |
| Tags                                       | 36 concepts, 88 equations                             | the same 124 tags                                               |
| Tagged tests                               | 1205                                                  | 1209, all passed: 7 renamed and 4 added in step 5 (see below)   |
| JS                                         | 1 095 688 B raw, 359 188 B gzip in 6 chunks, 41 pages | +77 892 B raw, +23 599 B gzip, in 2 of the 6 chunks (see below) |

**End-to-end tests.** On `main`, one test failed in the full run: "engineering cycles: Rankine
and refrigerator respond to their controls" (`e2e/unit6.spec.ts`) waited 5 s for the Rankine
efficiency to fall after its turbine slider moved, and it did not. Run alone, it passed 3 times
out of 3. It uses no engine, so it is a timing problem under load in thermo-explore, unrelated
to this release. In the dry run, all 94 passed.

**Tests.** The extra tests come from the packages, not from thermo-explore:

| Source                                    | `main` | Dry run | Change                                                        |
| ----------------------------------------- | -----: | ------: | ------------------------------------------------------------- |
| `@thermo/core`                            |    549 |     478 | −71: the four engines' tests moved out (the step 0 inventory) |
| `@thermo/runtime`                         |     41 |      18 | −23: the driver's, SimHost's and the estimator's tests moved  |
| `@thermo/ui`                              |     96 |      96 |                                                               |
| `@simengr/kernel`                         |    125 |     141 | +16 (0.2.0 → 0.3.0)                                           |
| `@simengr/verify`                         |     40 |      75 | +35 (0.2.0 → 0.3.0)                                           |
| `@simengr/equations`                      |    533 |     533 |                                                               |
| `@simengr/heat-grid`                      |     37 |      39 | +2: verify 0.3.0's new conformance checks (0.1.0 → 0.1.2)     |
| `@simengr/thermal-network`                |     27 |      29 | +2, the same (0.1.0 → 0.1.2)                                  |
| `@simengr/runtime`                        |      — |      48 | the 23 moved tests, and 25 new                                |
| `@simengr/monte-carlo`, `quanta-exchange` |      — |  33, 35 | the moved tests, plus claims and the conformance suite        |
| `@simengr/particle-lab`, `piston-lab`     |      — |  56, 35 | the same                                                      |

The 6 tests that do not pass are conformance checks that do not apply: one each for Quanta
Exchange and Monte Carlo, two each for Particle Lab and Thermal Network.

**Tagged tests.** The 124 tags are the same, and every tagged test passes. The moved tests keep
their tags, but 7 of their names changed in step 5's physics reviews, and 4 tests are new:

- Renamed, each to say what it checks: Quanta Exchange's Ehrenfest-urn and microstate
  histogram tests, Piston Lab's demon, isothermal and adiabatic tests, Monte Carlo's
  susceptibility peak, and Particle Lab's Lennard-Jones clustering (under two tags).
- New: Quanta Exchange's three "the hop is symmetric" cases, and Piston Lab's test that
  removing the partition keeps the first law.

**JS.** Two chunks bundle the engines, `index.js` and the engine worker. The rest is
byte-identical:

| Chunk                | `main` raw / gzip | Dry run raw / gzip |
| -------------------- | ----------------: | -----------------: |
| `index.js`           | 429 970 / 140 206 |  469 100 / 152 082 |
| `engine-worker-*.js` |   61 992 / 21 946 |   100 754 / 33 669 |

Most of the growth, about 71 KB of the 78 KB raw, is the four engines' manifests, plain data
with labels, descriptions, envelope notes and references. Minified, they are 10.1 KB (Particle Lab), 11.7 KB (Piston Lab),
7.5 KB (Quanta Exchange) and 6.5 KB (Monte Carlo): 35.7 KB, 13.5 KB gzipped, in each of the
two chunks. The rest is the engines' contract v2 code (inputs and diagnostics) and the
driver's. The gallery's own worker, which serves the same six engines, is 100.7 KB. The pages
and their HTML are unchanged.

## What the dry run found

Nothing in the packages had to change for thermo-explore, and one thing was tidied first:
`@simengr/runtime`'s `estimator.ts` declared its `Average` interface twice, identically. The
copy is gone; the types and behaviour are the same. Step 9 needs two things besides the plan's
wording, both in thermo-explore:

- **`@thermo/runtime` names the kernel.** `@simengr/runtime` takes the kernel as a peer
  dependency, and `@thermo/runtime` did not list it, so pnpm installed the peer on its own
  rather than sharing `@thermo/core`'s. It now depends on `@simengr/kernel` `^0.3.0`, and the
  site holds one kernel, as `check:simengr` requires.
- **The Verified report reads the runtime's tests.** `tools/build-test-report.ts` read the
  reports of the `@simengr` packages that `@thermo/core` depends on. The runtime is
  `@thermo/runtime`'s, so its 48 tests, the 23 moved among them, would have left the totals.
  The tool now reads both packages' dependencies.

Two checks needed care, not changes:

- **Golden traces on the baseline's observables.** `pnpm golden:phase3 --check` hashes every
  observable an engine returns, and Particle Lab on contract v2 returns one more than in step 0
  (its energy ledger residual), so all 42 of its traces differ from step 1000 on. Verify's
  `checkGolden`, which the engine's own contract test uses, compares the observables recorded
  at the baseline (step 2), and with it all 42 reproduce bit for bit. The other engines'
  traces match either way.
- **The kernel peer in a dry run.** pnpm's overrides do not reach a peer dependency that it
  installs on its own, and kernel 0.3.0 is not on npm yet, so the install failed until
  `@thermo/runtime` named the kernel (above).

## Step 9 as done in the dry run

[`phase3-step9-dry-run.patch`](phase3-step9-dry-run.patch) holds the eleven modified files. It
leaves out `pnpm-lock.yaml`, which `pnpm install` rewrites. On a thermo-explore branch at
`4dedd6c`:

```bash
git rm packages/core/src/engines/{particle-lab,piston-lab,quanta-exchange,monte-carlo}{,.test}.ts packages/runtime/src/{driver,sim-host}.test.ts
```

```bash
git apply --index /path/to/simulation-engine-repository/docs/spikes/phase3-step9-dry-run.patch
```

```bash
pnpm install
```

What it does:

- **`@thermo/core` dependencies:** adds the four engines at `^0.1.0`; moves Heat Grid and
  Thermal Network to `^0.1.2`, `@simengr/kernel` to `^0.3.0` and `@simengr/verify` to
  `^0.3.0`.
- **`engines/index.ts`** imports the four engines from their packages and re-exports the
  packages in place of the deleted files. `ENGINES`, `ENGINE_IDS` and every name the deleted
  files exported keep their names. The packages add ten: each engine's manifest constant,
  Piston Lab's, Quanta Exchange's and Monte Carlo's input types, Quanta Exchange's and Monte
  Carlo's input helpers, and Monte Carlo's diagnostics.
- **`@thermo/runtime`** depends on `@simengr/runtime` `^0.1.0` and `@simengr/kernel` `^0.3.0`:
  - `driver.ts` re-exports `EngineDriver`, `Frame`, `Params` and `AnyEngine`, and keeps
    `getEngine(id)`, which looks an engine up in `ENGINES`;
  - `protocol.ts` re-exports the protocol;
  - `engine-worker.ts` is `serveEngines(ENGINES)`;
  - `sim-host.ts` extends `@simengr/runtime`'s `SimHost` so that it still takes an engine id,
    and uses this package's worker whenever the platform has workers, as before;
  - `recorder.ts` keeps `RingBuffer` and `Recorder`, its API unchanged, on `Estimator` in
    place of `WeightedSamples`;
  - the driver's and SimHost's tests and the four `WeightedSamples` tests go, since they moved
    to `@simengr/runtime`; the 18 that stay are the plan's (connect, params, URL state,
    `RingBuffer` and `Recorder`), and `test-utils.ts` keeps only `ManualScheduler`.
- **`tools/build-test-report.ts`** gets the change above.

The patch asks for the packages from the registry. In the dry run they came from the tarballs,
through `pnpm.overrides` in the root `package.json`, which is not in the patch.

## How it was checked

- **Measurements.** `pnpm verify` and `pnpm test:e2e` on both branches, then the totals, tags
  and tagged tests read from `apps/site/src/data/test-report.json`, and every `.js` file in
  `apps/site/dist`. Gzip sizes use level 9.
- **Golden traces.** A stand-in checkout whose `packages/core/src/engines/<id>.ts` re-export
  the `dist/` files installed from the tarballs. `pnpm golden <it> docs/spikes/phase2-baseline
--check` reported "Every golden trace matches." for Heat Grid's 39 and Thermal Network's 21.
  For the four new engines, verify's `checkGolden` reproduced all 129 traces of
  `docs/spikes/phase3-baseline` bit for bit: Particle Lab 42, Piston Lab 36, Quanta Exchange 27
  and Monte Carlo 24.
- **Pack check.** `pnpm check:pack` in this repository installs the same tarballs into an
  empty project. There it runs each engine's manifest check, every preset, the shipped
  `verification.json` and the worker determinism check, and imports every entry point from
  plain Node.
