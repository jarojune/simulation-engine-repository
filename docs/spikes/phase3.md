# Phase 3 results: the stochastic engines and the runtime are published

Phase 3 moved thermo-explore's four stochastic engines and the core of its runtime into this
repository: `@simengr/particle-lab`, `@simengr/piston-lab`, `@simengr/quanta-exchange`,
`@simengr/monte-carlo` and `@simengr/runtime`. They were put on contract v2, given claims with
designed failure rates, run nightly at random seeds, given gallery pages with live demos,
reviewed and published, and thermo-explore switched to them. The [plan](../phase-3-plan.md)
set a gate. This page records the gate check, begun on 2026-12-15.

- **Before:** thermo-explore at `4dedd6c`, recorded in the
  [step 0 baseline](phase3-baseline/README.md), with its own engines and runtime.
- **After:** thermo-explore at `a75a559`, merged in
  [jarojune/thermo-explore#3](https://github.com/jarojune/thermo-explore/pull/3). It installs
  from npm, all published with provenance on 2026-12-15:
  - `@simengr/kernel` 0.3.0 and `@simengr/verify` 0.3.0;
  - `@simengr/heat-grid` 0.1.2 and `@simengr/thermal-network` 0.1.2;
  - `@simengr/runtime` 0.1.0 and the four engines at 0.1.0.
- **Physics review:** JRJune reviewed all four engines during step 5, and every point raised
  was answered (see the [review guide](../phase3-physics-review.md)). JRJune approved all four
  with notes, reviewed on 2026-12-14 and given on pull request [48][pr48]. Each model card
  records its sign-off and notes, released in a patch that changes no number (ADR 0019).
- **Decisions:** ADRs [0020–0024](../adr/), with amendments to
  [0011](../adr/0011-engine-contract-v2.md), [0013](../adr/0013-conformance-suite.md) and
  [0014](../adr/0014-gallery.md).

**Result: the gate does not pass yet.** Every item that this repository can check now passes:

- every golden trace, moved test and runtime test reproduces;
- all four engines pass conformance in Node, `worker_threads` and a browser Web Worker;
- all six gallery pages build with live demos;
- thermo-explore's checks pass;
- the 200-seed sweep passes: one failure in 44,200 test runs, within its claim's designed rate;
- the owner has signed off all four engines.

One item remains: **14 nightly runs in a row.** The first, started by hand on 2026-12-15,
passed; the owner counts runs started by hand.

---

## Gate checklist

| Gate item                                                                                         | Result                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every golden trace from step 0 is reproduced bit for bit by the published packages.               | **Pass.** All 129 traces (Particle Lab 42, Piston Lab 36, Quanta Exchange 27, Monte Carlo 24) match with the engines thermo-explore installed from npm, on the observables step 0 recorded. Phase 2's 60 traces of the other two engines match too. Each engine's tests also replay its own traces in every CI run.                                                                         |
| The test inventory matches step 0: all 71 engine tests exist and pass at their fixed seeds.       | **Pass.** All 71 tests exist and pass at their fixed seeds. 62 keep their names, apart from `@claim:` tags. Nine were reworded: eight answering the physics review and one with its step 5 change. Tests changed beyond `testSeed()` and claim recording in two ways, both reviewed; the owner accepted on 2026-12-15 that they meet the gate. [Details](#what-changed-in-the-moved-tests). |
| The runtime tests that moved pass in `@simengr/runtime`, and the rest pass in thermo-explore: 41. | **Pass.** 23 moved and pass in `@simengr/runtime`: the driver's 8 and `SimHost`'s 11 under the same names, and `WeightedSamples`' 4 under the name `Estimator`. The other 18 (`connect` 5, params 2, URL state 4, `Recorder` and `RingBuffer` 7) pass in thermo-explore. The runtime adds 25 tests of its own.                                                                              |
| The conformance suite passes for the four engines in Node, in `worker_threads` and in a browser.  | **Pass.** Each engine passes every check that applies: Piston Lab 12 of 12, Monte Carlo and Quanta Exchange 11 (they have no ledgers), Particle Lab 10 (it has no inputs). The browser test runs every engine's presets in a Chromium Web Worker and on the main thread, bit for bit.                                                                                                       |
| Every statistical claim declares its designed failure rate, and none fails the 200-seed sweep.    | **Pass.** All 46 statistical claims declare a rate: 1 in 1,000, except Quanta Exchange's `reservoir-boltzmann` at 1 in 500, which the owner accepted on 2026-12-14. The sweep: 1 failure in 44,200 test runs, within its rate ([below](#the-200-seed-sweep)).                                                                                                                               |
| The nightly job has run 14 nights in a row, and every failure is explained.                       | **Under way: 1 of 14.** The first scheduled run, due at 03:17 UTC on 2026-12-15, never started; a run started by hand that day passed, and the owner counts such runs. [Nightly runs](#nightly-runs).                                                                                                                                                                                       |
| The admission checklist is ticked for the four engines, physics review included.                  | **Pass.** [Below](#admission-checklist).                                                                                                                                                                                                                                                                                                                                                    |
| Gallery pages for all six engines build from their manifests, each with a live demo in a worker.  | **Pass.** One line per engine in `apps/gallery/src/engines.ts`, no page-specific code. Each page's demo runs in a Web Worker, which the browser test checks. Live at [simengr-gallery.pages.dev](https://simengr-gallery.pages.dev).                                                                                                                                                        |
| thermo-explore `pnpm verify` and end-to-end tests pass on the published packages.                 | **Pass.** `pnpm verify` passes, with core 478, runtime 18 and ui 96 tests, and so do the 94 Playwright tests, axe included. CI passed on the pull request.                                                                                                                                                                                                                                  |
| Verified panel counts and page sizes match step 0, or the differences are explained.              | **Pass, with differences explained.** The same 124 tags (36 concepts, 88 equations), every tagged test passing; 7 tagged tests renamed and 4 added. Two JS chunks grow by about 12 KB gzipped each, mostly the manifests. [Details](#thermo-explore-before-and-after).                                                                                                                      |
| ADRs for P3-D2 to P3-D11 are written.                                                             | **Pass.** [Below](#decisions).                                                                                                                                                                                                                                                                                                                                                              |

## What changed in the moved tests

The plan allows a moved test to differ from its step 0 original by `@claim:` tags in its name,
`testSeed()` around its seeds, the lines that record its claim, and the tolerance changes
listed under step 5 (P3-D10). Two other kinds of change happened, both at the owner's request:

- **The P3-D10 changes went beyond tolerances.** Of the 22 tests step 0's sweep found failing,
  most got longer runs, more replicas or thinner samples, and a few were compared with a
  better theory (Particle Lab's barometric profile with B₂). Nine changed a tolerance. The
  [plan](../phase-3-plan.md#step-5-the-four-engines-on-contract-v2) lists each with the sweep's
  evidence, and each still passes at its original seed.
- **The physics review changed some tests.** Its points were answered in the engines' cards and
  tests, and the owner re-checked each answer (pull requests [33][pr33], [38][pr38], [39][pr39]
  and [43][pr43]). For example, Particle Lab's diffusion claim now removes the centre-of-mass
  drift, and Piston Lab removes its partition only once no pair across it is within the force
  cutoff, so the removal adds no energy that is neither heat nor work.

Nine names changed:

| Engine | Step 0 name (part)                                     | Now (part)                                                                         | Why             |
| ------ | ------------------------------------------------------ | ---------------------------------------------------------------------------------- | --------------- |
| MC     | susceptibility and heat capacity peak near T_c         | the modified susceptibility χ′ and the heat capacity peak near T_c                 | physics review  |
| MC     | actions set the cold and hot states                    | actions set the ordered and random states                                          | physics review  |
| QE     | every microstate is equally likely: the q_A histogram… | the q_A histogram matches the macrostate distribution … Ω_A Ω_B / Ω                | physics review  |
| QE     | the long-run N_L distribution is binomial              | the stationary, time-averaged N_L distribution is binomial                         | physics review  |
| PL     | cold walls condense the gas into clusters              | cold walls gather attracting disks into clusters, condensation-like clustering     | physics review  |
| PL     | light and large particles stay stable                  | light and large particles conserve energy too                                      | step 5 (P3-D10) |
| PiL    | the gas loses entropy, but less than the records cost  | … less than the cost of erasing the demon's records as full bits                   | physics review  |
| PiL    | W approaches NkT ln(A₁/A₂) as the piston slows         | W falls towards NkT ln(A₁/A₂) …, staying a few per cent above it at finite density | physics review  |
| PiL    | follows T·A = constant (γ = 2)                         | follows T times A = constant (γ = 2), within a finite-speed, finite-area band      | physics review  |

Seven of the nine carry `@concept:` or `@eq:` tags, which is why thermo-explore's Verified
panels show seven renamed tests.

## The 200-seed sweep

All six engines' tests ran at 200 base seeds drawn at random from the 32-bit range (not the
bases 1–200 that step 5 tuned against), with `pnpm nightly run --base <b>` and
`SIMENGR_SEEDS=random`, then `pnpm nightly collect`. It ran here on 2026-12-15, from 03:31 to
06:09 UTC, at commit `2b041f2`, whose engine and package sources are those released in step 8
(no file under `engines/` or `packages/` differs from `ba98a48`).

| Engine          | Tests | Test runs | Failed |
| --------------- | ----: | --------: | -----: |
| Particle Lab    |    54 |    10,800 |      1 |
| Heat Grid       |    39 |     7,800 |      0 |
| Piston Lab      |    35 |     7,000 |      0 |
| Quanta Exchange |    34 |     6,800 |      0 |
| Monte Carlo     |    32 |     6,400 |      0 |
| Thermal Network |    27 |     5,400 |      0 |
| **All**         |   221 |    44,200 |      1 |

The one failure is Particle Lab's `equipartition` claim at base 3305651672: the mean
imbalance between x and y kinetic energy was 0.02299 against a tolerance of 0.02261 (four
block standard errors plus 0.005), 1.7 % over. It reproduces at that base:

```sh
SIMENGR_SEEDS=random SIMENGR_SEED_BASE=3305651672 pnpm --filter @simengr/particle-lab test
```

Its designed rate is 1 in 1,000, so one or more failures in 200 runs has probability 0.18; the
P3-D9 rule fails a claim at three or more (p = 0.0012), so it passes. Every other test,
statistical or not, passed all 200 runs. As P3-D9 says, 200 runs catch only claims that fail
far more often than designed; the nightly runs add to the count.

## Nightly runs

Each night runs every engine's tests at ten base seeds drawn at random. The owner counts runs
started by hand (2026-12-15). This section is completed after 14 nights.

| Night | Date       | Run                   | Started | Test runs failed |
| ----: | ---------- | --------------------- | ------- | ---------------: |
|     1 | 2026-12-15 | [49529618570][night1] | by hand |                0 |

## Admission checklist

| Item                             | Particle Lab                                                   | Piston Lab                        | Quanta Exchange                                        | Monte Carlo                                        |
| -------------------------------- | -------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------ | -------------------------------------------------- |
| Pure and self-contained          | ✓ (layering and lint rules)                                    | ✓                                 | ✓                                                      | ✓                                                  |
| Manifest complete                | ✓                                                              | ✓                                 | ✓                                                      | ✓                                                  |
| Conformance in Node and a worker | ✓ 10/10 (no inputs)                                            | ✓ 12/12                           | ✓ 11/11 (no ledgers)                                   | ✓ 11/11 (no ledgers)                               |
| Claims dossier                   | ✓ 26 claims, 24 statistical                                    | ✓ 12 claims, 10 stat.             | ✓ 14 claims, 6 statistical                             | ✓ 8 claims, 6 statistical                          |
| Claim classes                    | 7                                                              | 5                                 | 4                                                      | 4                                                  |
| Spike recorded                   | ✓ [baseline](phase3-baseline/README.md) and step 5 in the plan | ✓                                 | ✓ [calibration](phase3-quanta-exchange-calibration.md) | ✓ [calibration](phase3-monte-carlo-calibration.md) |
| Model card                       | ✓ 10 references                                                | ✓ 9 references                    | ✓ 5 references                                         | ✓ 6 references                                     |
| Golden traces, 3 seeds           | ✓ 42 traces                                                    | ✓ 36 traces                       | ✓ 27 traces                                            | ✓ 24 traces                                        |
| Gallery page builds              | ✓ 6 presets                                                    | ✓ 7 presets                       | ✓ 5 presets                                            | ✓ 4 presets                                        |
| Physics review                   | ✓ approved with notes, 2026-12-14                              | ✓ approved with notes, 2026-12-14 | ✓ approved with notes, 2026-12-14                      | ✓ approved with notes, 2026-12-14                  |

The claim counts are from each package's `verification.json` at 0.1.0. A claim that spans
several tests counts once per test there: Quanta Exchange's `reservoir-boltzmann` runs for
$N_A$ = 1 and 3. Each model card names the claim classes that do not apply, with the reason.

## thermo-explore before and after

Measured on thermo-explore's production build, before at `4dedd6c` and after at `a75a559`,
with `gzip -9`:

| What                  | Before                        | After                                           |
| --------------------- | ----------------------------- | ----------------------------------------------- |
| Tests in the report   | 1448 from 61 files, 1447 pass | 1616 from 70 files: 1610 pass, 6 not applicable |
| Tags                  | 36 concepts, 88 equations     | the same 124, every tagged test passing         |
| Pages                 | 41                            | 41                                              |
| JS, all chunks        | 1 095 688 / 359 188 B gzip    | 1 173 580 / 382 787 B gzip                      |
| `index.js`            | 429 970 / 140 206             | 469 100 / 152 082 (+39 130 / +11 876)           |
| `engine-worker.js`    | 61 992 / 21 946               | 100 754 / 33 669 (+38 762 / +11 723)            |
| The other four chunks |                               | unchanged, byte for byte                        |

- **The tests** are now the packages' own. thermo-explore's core runs 478 tests (549 before)
  and its runtime 18 (41 before); the four engines' packages and the runtime add theirs to
  the report. The 6 not applicable are conformance checks for parts an engine does not have:
  the two input checks of Particle Lab and of Thermal Network, and the ledger check of Monte
  Carlo and of Quanta Exchange.
- **The tagged tests:** 7 renamed (above) and 4 added (3 Quanta Exchange "the hop is
  symmetric" cases, 1 Piston Lab partition removal).
- **The JS growth** is mostly the four manifests, which minify to 6.5–11.7 KB each, 13.5 KB
  gzipped together. Both chunks that carry the engines include them.

The [dry run](phase3-dry-run.md) measured the same numbers from the packed tarballs before the
release.

## Decisions

| Decision                              | ADR                                                                                                       | Status   |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------- | -------- |
| P3-D1 One package per engine          | [0016](../adr/0016-one-package-per-engine.md)                                                             | accepted |
| P3-D2 Engines may use equations       | [0020](../adr/0020-engines-may-use-equations.md)                                                          | accepted |
| P3-D3 Where standard errors come from | [0011](../adr/0011-engine-contract-v2.md), amendment of 2026-12-13                                        | accepted |
| P3-D4 The Estimator                   | [0021](../adr/0021-runtime-package.md)                                                                    | accepted |
| P3-D5 What the runtime holds          | [0021](../adr/0021-runtime-package.md)                                                                    | accepted |
| P3-D6 Engines by object               | [0021](../adr/0021-runtime-package.md)                                                                    | accepted |
| P3-D7 Seeds in tests                  | [0022](../adr/0022-random-seeds-and-failure-rates.md), [0013](../adr/0013-conformance-suite.md) amendment | accepted |
| P3-D8 The nightly workflow            | [0023](../adr/0023-nightly-random-seed-runs.md)                                                           | accepted |
| P3-D9 Designed failure rates          | [0022](../adr/0022-random-seeds-and-failure-rates.md), [0013](../adr/0013-conformance-suite.md) amendment | accepted |
| P3-D10 Tolerances tuned to a seed     | [0024](../adr/0024-tolerances-tuned-to-a-seed.md)                                                         | accepted |
| P3-D11 Gallery live demo              | [0014](../adr/0014-gallery.md), amendment of 2026-12-15                                                   | accepted |
| P3-D12 Physics review                 | [0019](../adr/0019-physics-review.md)                                                                     | accepted |

## Found along the way

- **22 of 71 tests passed only at their seeds** (step 0). None pointed at the physics: most
  measured a fluctuating quantity in one run, too short for its tolerance (ADR 0024).
- **V8's `Math` functions differ between Chromium and Node.** Threads of one runtime agree bit
  for bit; across runtimes, `exp`, `log`, `cos` and `pow` sometimes differ in the last bit.
  The owner chose to promise determinism within one JavaScript engine and version for phase 3,
  and to decide deterministic maths at the start of phase 4.
- **The conformance suite's allocation check found boxed numbers** in Particle Lab's and Piston
  Lab's wall functions. Both now write into a preallocated array, with the same arithmetic and
  golden traces, and a step allocates nothing.
- **The first publication of a package needs a token,** since npm sets up trusted publishing
  only for a package that exists. The release used a short-lived token for the five new
  packages (ADR 0001, amendment of 2026-12-15).

[pr33]: https://github.com/jarojune/simulation-engine-repository/pull/33
[pr38]: https://github.com/jarojune/simulation-engine-repository/pull/38
[pr39]: https://github.com/jarojune/simulation-engine-repository/pull/39
[pr43]: https://github.com/jarojune/simulation-engine-repository/pull/43
[pr48]: https://github.com/jarojune/simulation-engine-repository/pull/48
[night1]: https://github.com/jarojune/simulation-engine-repository/actions/runs/49529618570
