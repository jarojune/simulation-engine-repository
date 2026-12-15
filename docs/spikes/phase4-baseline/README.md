# Phase 4 baseline and the exact-maths spike (step 0)

What the owner needs to settle **P4-D1**, exact maths in the kernel
([phase 4 plan](../../phase-4-plan.md), step 0), and what "unchanged" means before phase 4
changes anything. No package or engine changed. Measured on 2026-12-15 at `5285046`.

**Decided (2026-12-15): JRJune chose A, the fdlibm port.** The rest is the write-up as it was put to
the owner.

## The answer

**Step 0 confirms the cost, and exact maths works.** With either candidate below, every engine
gave the same bits in Node, Chromium, Firefox and WebKit, in all 37 default and preset runs and
600 runs at random params. The cost of a step did not change measurably, and the gallery stayed
at 60 frames/s.

**What is left to choose is which candidate.**

|                                                  | A: fdlibm port                                            | B: correctly rounded (CORE-MATH style)          |
| ------------------------------------------------ | --------------------------------------------------------- | ----------------------------------------------- |
| Same bits in all four runtimes                   | yes                                                       | yes                                             |
| Distance from the correctly rounded result       | at most 1 ulp                                             | 0 (always the nearest double)                   |
| Golden traces that change (of 189)               | **3**, all Particle Lab's "every action"                  | **110**, in every engine but Monte Carlo        |
| Other tests that fail at their fixed seeds       | none                                                      | 1 (Particle Lab, a param changed and restored)  |
| Time per call, against Node's 5 to 36 ns         | 9 to 81 ns                                                | 21 to 286 ns                                    |
| Slowest `observe` (Heat Grid, Node; 21 µs today) | 72 µs                                                     | 410 µs                                          |
| Slowest `init` (Quanta Exchange; 0.4 ms today)   | 1.1 ms                                                    | 6.8 ms                                          |
| Source                                           | a port of well-known code, about 480 lines                | written for this spike, about 590 lines         |
| What defines the numbers                         | this algorithm: another language must port the same steps | the mathematics: any correct library gives them |

**Recommendation: A, the fdlibm port.** It meets the plan's bar (1 ulp), it is simpler and
faster, and it leaves almost every published number as it is, because Node 22 already computes
`exp`, `expm1`, `log` and `log1p` this way: the port matched Node on every one of a million
inputs for each. B's advantage is its definition. It would matter if an engine were one day
rewritten in another language and had to give the same bits; phase 4's outside program drives
the engines through Node, so it does not need that.

If the owner chooses A:

- **P4-D9 shrinks.** Only Particle Lab's `equalSpeeds` action changes numbers, because Node's
  `sin` and `cos` are not fdlibm's. Particle Lab would need a minor release with 3 new traces.
  The other five engines' traces pass as they are.
- **P4-D10 still stands** as decided: step 1 waits for phase 3's 14th night.

Both also share about 190 lines of integer arithmetic and bit handling.

## Guesses and gaps

Marked so that nobody takes them for measurements:

- **Guess: a Node upgrade would change today's numbers.** Chromium 158's `exp`, `expm1`, `log`,
  `log1p`, `sin` and `cos` were correctly rounded on every input here, and Node 22's are not.
  Both use V8, so a later Node probably brings Chromium's versions and breaks the golden traces.
  Exact maths would prevent that. No newer Node was tried.
- **Only one machine:** Windows 11 on x64. ARM and Linux were not run. The candidates use only
  operations ECMAScript defines exactly, so they should agree there too; CI would show it on
  Linux. The golden traces were recorded with Node 22.23.5 and pass here with 22.23.4.
- **WebKit here is Playwright's Windows build,** not Safari.
- **No 200-seed sweep** was run on either candidate. Every claim passed once, at its fixed
  seed. The sweep belongs to step 1 (P4-D9).
- **thermo-explore was not run on a candidate.**

## Correction to phase 3

Phase 3 reported that Heat Grid and Monte Carlo match Node bit for bit in Chromium. That holds
for the presets, but **Heat Grid does not match in general**: at random params, 29 of 100 runs
differed, first in `entropyBalance`, which sums a logarithm per cell. Only Monte Carlo matched
in every run. So without exact maths the gate holds for one engine, not two, and Monte Carlo's
few `Math.exp` calls give no guarantee either.

| Runs that match Node bit for bit | Presets, `Math` | Random params, `Math` | Either candidate |
| -------------------------------- | --------------: | --------------------: | ---------------: |
| Heat Grid                        |          6 of 6 |             71 of 100 |              all |
| Thermal Network                  |          4 of 5 |             71 of 100 |              all |
| Particle Lab                     |          0 of 7 |              6 of 100 |              all |
| Piston Lab                       |          4 of 8 |             77 of 100 |              all |
| Quanta Exchange                  |          1 of 6 |              4 of 100 |              all |
| Monte Carlo                      |          5 of 5 |            100 of 100 |              all |

Chromium against Node. A preset run is 40 frames of 20 steps at seed 1, at the defaults and each
preset. A random run is 20 frames, with every action after the tenth. Every observable's bits
and a hash of the snapshot are compared. Firefox's `Math` differs from Node's only in Particle
Lab after its actions (79 of 100 random runs), and WebKit's in much the same runs as Chromium's.

## Accuracy

A million inputs per function, in ranges the engines use and wider ones, against MPFR's
correctly rounded results (through gmpy2). "Wrong" counts results that are not the nearest
double. Every wrong result of A is the double next to the right one. B had none.

| Function | A: wrong | A: largest error, ulp | Node `Math`: wrong | Chromium `Math`: wrong | A differs from Node |
| -------- | -------: | --------------------: | -----------------: | ---------------------: | ------------------: |
| `exp`    |   81,502 |                 0.856 |             81,502 |                      0 |                   0 |
| `expm1`  |   53,141 |                 0.818 |             53,141 |                      0 |                   0 |
| `log`    |   33,725 |                 0.822 |             33,725 |                      0 |                   0 |
| `log1p`  |   38,731 |                 0.787 |             38,731 |                      0 |                   0 |
| `sin`    |   27,495 |                 0.761 |             29,451 |                      0 |               8,934 |
| `cos`    |   27,587 |                 0.757 |             29,647 |                      0 |               8,116 |
| `pow`    |   93,243 |                 0.825 |             93,910 |                    414 |              42,791 |
| `hypot`  |  104,179 |                 0.996 |            285,702 |                285,702 |             299,464 |

- **Same bits everywhere.** A hash over all million results was equal in Node, Node without
  compiled code (`--jitless`), Chromium, Firefox and WebKit, for both candidates and every
  function.
- **`pow` differs from Node's, yet no trace moves for it.** While running, the engines raise to
  the powers −2, −1, 1 and 2 only. For −2, `pow` is called once per set of params, in a unit
  conversion, and about 1 in 20 arguments could round differently. None of the 637 runs showed it.
- **`hypot` is not in any observable.** Particle Lab's speed histogram helper uses it.
- **B's internal checks pass** ([`check-correct.ts`](../../../tools/phase4-exact/check-correct.ts)):
  its fast path's error stayed at least 64 times below the bound its rounding test assumes, its
  slow path agreed with the fast one on 800,000 inputs, and 4,088 exact ties in `pow` went to even.

## The exponent operator

**`x ** 2` is safe.** It equalled `x * x` on all of 1,000,000 inputs in each of Node, Node
without compiled code, Chromium, Firefox and WebKit, as `Math.pow(x, 2)` did. So the engines'
`** 2` need not change, though `x * x` says the same without relying on it.

Other whole powers are not safe. `x ** 3` differed from `x * x * x` on 27 % of inputs in Node and
25 % in Chromium, and never in Firefox or WebKit, which multiply it out. So P4-D1's lint rule, as
the plan words it, is too weak: it forbids `**` only with a non-constant exponent. **It should
forbid `**` with any exponent but 2.** The gallery's build also turns `Math.pow(a, b)` into
`a ** b`, so the check belongs on the source, not the bundle.

## Cost

Nanoseconds per call on inputs like the engines', less the loop's own cost:

| Function | Node `Math` |   A |   B | Chromium `Math` |   A |   B |
| -------- | ----------: | --: | --: | --------------: | --: | --: |
| `exp`    |         4.7 |  20 | 115 |              11 |  18 |  72 |
| `expm1`  |          14 |  24 | 111 |              13 |  20 |  72 |
| `log`    |          10 |  23 | 170 |             7.6 |  21 | 117 |
| `log1p`  |          12 |  29 | 177 |             9.9 |  27 | 121 |
| `sin`    |          15 |  20 | 137 |              16 |  13 |  66 |
| `cos`    |          16 |  21 | 138 |              15 |  14 |  65 |
| `pow`    |          36 |  81 | 286 |              11 |  73 | 208 |
| `hypot`  |          14 | 9.3 |  21 |             8.3 | 8.2 |  16 |

Microseconds per engine call in Node, at the preset where `init` and `observe` take longest.
Every preset and runtime is in [`results.json`](results.json).

| Engine          | `init`: today, A, B | `observe`: today, A, B | `step`: today, A, B |
| --------------- | ------------------- | ---------------------- | ------------------- |
| Heat Grid       | 97, 140, 494        | 22, 72, 410            | 27, 28, 29          |
| Thermal Network | 0.98, 0.92, 0.88    | 0.08, 0.14, 0.56       | 0.16, 0.17, 0.16    |
| Particle Lab    | 45, 50, 97          | 2.5, 3.4, 5.2          | 14, 14, 14          |
| Piston Lab      | 31, 35, 69          | 2.7, 3.4, 5.3          | 8.4, 8.9, 9.1       |
| Quanta Exchange | 375, 1131, 6839     | 0.15, 0.56, 3.6        | 0.03, 0.03, 0.03    |
| Monte Carlo     | 29, 29, 31          | 0.02, 0.02, 0.02       | 122, 122, 126       |

- `init` runs once and `observe` once per frame, against 16,700 µs in a frame at 60 frames/s.
- **The gallery showed 60 frames/s** for every engine, with `Math`, A and B, at the default speed
  and at the fastest, in headless Chromium. At the fastest speed the runtime lowers the steps per
  frame to keep up, and it settled within 6 % of the same number for all three.
- Minified, A is 8.2 kB and B 9.1 kB, both about 4.1 kB gzipped, and they load in 2 and 6 ms. A
  includes the integer arithmetic it uses only for `sin` and `cos` beyond 823,549.

## The engines' tests on each candidate

All engine and package tests ran with the candidate put in place of `Math`'s functions, with no
source changed.

| Engine          | Golden traces | Changed by A | Changed by B |
| --------------- | ------------: | -----------: | -----------: |
| Heat Grid       |            39 |            0 |            6 |
| Thermal Network |            21 |            0 |           12 |
| Particle Lab    |            42 |            3 |           39 |
| Piston Lab      |            36 |            0 |           32 |
| Quanta Exchange |            27 |            0 |           21 |
| Monte Carlo     |            24 |            0 |            0 |

Every claim passed on both. Apart from golden traces, one check failed, on B: Particle Lab's
conformance check that a param changed and changed back leaves the run as it was. Changing `g`
moved the energy ledger in its tenth digit. That residual is a small difference of large
numbers, so the check passes today partly by the luck of its rounding; with `Math` it passed at
12 random seed bases too. If B were chosen it would need the owner's decision, as
[P3-D10](../../phase-3-plan.md) did.

## For step 1, if the answer is yes

- **The list of functions is too short.** The plan names eight. The kernel and equations also
  use `cbrt`, `acos`, `sinh`, `cosh` and `tanh`. No engine reaches them while running, but the
  lint rule would flag them, so step 1 must supply them or exempt them by name.
- **Powers of two need care.** `2 ** k` with a variable `k` is itself approximated, so the
  candidates build powers of two from their bits ([`bits.ts`](../../../tools/phase4-exact/bits.ts)).
- **The bundle test matters.** Step 6's strict browser comparison should include random params,
  since the presets alone hid Heat Grid's difference.

## Baseline

- **Golden traces:** all 189, in each engine's `golden/`, pass at `5285046` on this machine.
- **Browser test** (`pnpm test:browser`, Chromium 158): 12 of 12 pass. The presets that differ
  from Node, and the first frame that does:

  | Engine                 | Presets and first differing frame                                                                |
  | ---------------------- | ------------------------------------------------------------------------------------------------ |
  | Heat Grid, Monte Carlo | none                                                                                             |
  | Thermal Network        | thermometer 6                                                                                    |
  | Quanta Exchange        | two-solids 0, few-quanta 0, unequal-solids 0, ehrenfest-urn 0                                    |
  | Particle Lab           | argon 0, maxwell-boltzmann 3, hot-walls 0, atmosphere 0, lennard-jones 0, condensation 4         |
  | Piston Lab             | adiabatic-compression 19, thermal-walls 27, free-expansion 13, demon 35; none in the other three |

- **thermo-explore at `a75a559`:** 592 tests of its own pass (core 478, runtime 18, ui 96). Its
  merged report, with the `@simengr` packages' tests, has 1610 of 1616 passed, as its CI run on
  that commit also says. Tests and tags are in [`tests.txt`](tests.txt) and [`tags.txt`](tags.txt).
- **Its pages:** 41. 35 of them load 5,615 bytes of JS up front (2,420 gzipped) and up to 1,078,441
  in all (351,771 gzipped). `engine-worker.js` is 100,754 bytes (33,961 gzipped) and `index.js`
  469,100 (152,579). See [`page-js.txt`](page-js.txt) and [`chunks.txt`](chunks.txt).

thermo-explore does not build on Windows as it stands: `Progress.tsx` imports `./progress`, which
a case-insensitive disk confuses with itself, and `build-test-report.ts` builds a path that is
wrong there. The sizes come from a temporary copy with both worked around. They may differ by a
few bytes from a Linux build.

## Method

| File in [`tools/phase4-exact/`](../../../tools/phase4-exact) | What it does                                                            |
| ------------------------------------------------------------ | ----------------------------------------------------------------------- |
| `fdlibm.ts`                                                  | Candidate A                                                             |
| `correct.ts`, `bigfloat.ts`                                  | Candidate B, and the integer arithmetic behind its tables and slow path |
| `reference.py`                                               | The inputs and their correctly rounded results, from MPFR               |
| `spike.ts`, with `in-runtime.ts`, `engines.ts`, `patch.ts`   | The same measurements in Node and each browser                          |
| `gallery-fps.ts`, `check-correct.ts`, `summary.ts`           | The frame rate, B's own checks, and the merge into `results.json`       |

```bash
uv run --no-project --python 3.12 --with gmpy2 python -I tools/phase4-exact/reference.py <ref>
pnpm exec tsx tools/phase4-exact/spike.ts <ref> <out>
pnpm build && pnpm exec tsx tools/phase4-exact/gallery-fps.ts <out>
pnpm exec tsx tools/phase4-exact/check-correct.ts
pnpm exec tsx tools/phase4-exact/summary.ts docs/spikes/phase4-baseline/results.json <out>
```

- **A** is a port of Sun's fdlibm, written out from the published algorithm, not translated
  from a file. Two parts differ: `hypot` uses Dekker's exact squares, and huge angles are reduced
  with integers. Its licence asks only that the notice in the file be kept.
- **B** is not a port of CORE-MATH, whose C needs a fused multiply-add that JavaScript lacks. It
  uses the same method: compute to about 100 bits, test whether the rounding is certain, and if
  not compute again with integers.
- **Candidates replaced `Math`'s functions at run time,** so calls may be slightly slower here
  than imported functions would be.
- **Machine:** Intel Core i9-14900HX, 32 threads, Windows 11; Node 22.23.4 (V8 12.4), Chromium
  158.0.8127.18, Firefox 159.0 and WebKit 26.6 from Playwright. Times are medians of 5 or 7
  batches. The browsers are newer than the ones this repository's Playwright 1.63.0 pins.
