# Quanta Exchange: the calibration basis of its statistical claims

The physics review of Monte Carlo asked for the basis of each claim's designed failure rate
(JRJune, comment on PR #30, 2026-12-14, point 2). On 2026-12-14 the owner asked for the same
for Quanta Exchange. Its five statistical claims are designed to fail by chance in at most
1 run in 1,000, except `reservoir-boltzmann`, which states 1 in 500 (P3-D9). Two sweeps of 200
seeds with no failure pass P3-D9's gate, but bound a rate only below 0.75 % (95 % confidence).

This measures each comparison's scatter and extrapolates it to its tolerance, as
[Monte Carlo's calibration](phase3-monte-carlo-calibration.md) does.

## Method

[`tools/phase3-qx-calibration.ts`](../../tools/phase3-qx-calibration.ts) repeats every
comparison the five claims make, at 1,000 seeds. It uses the same sizes, step counts and
samples as [`quanta-exchange.test.ts`](../../engines/quanta-exchange/src/quanta-exchange.test.ts).
The statistics are shared with Monte Carlo's, in
[`tools/calibration-stats.ts`](../../tools/calibration-stats.ts):

- a **normal** extrapolation from each comparison's mean and standard deviation;
- an **exponential tail** fitted to the 30 values nearest each bound, the cautious one;
- the **union bound** over a claim's comparisons.

```sh
pnpm exec tsx tools/phase3-qx-calibration.ts run --from 1 --to 250 --out part0.jsonl   # ×4
pnpm exec tsx tools/phase3-qx-calibration.ts analyse part*.jsonl
```

It ran on 2026-12-14 at this branch, whose Quanta Exchange code is `main`'s at `49e42e4`. It
used four processes on the Intel Xeon 2.10 GHz cloud VM (4 vCPUs) and Node 22.23.5.

`reservoir-boltzmann` is a χ² test at α = 0.001, so it is checked differently. A calibrated
test has p-values uniform on (0, 1) and fails at α. The tool counts small p-values against
that, and measures each list's Kolmogorov–Smirnov distance from uniform.

## Results

No comparison of the four claims below failed at any of the 1,000 seeds. "z" is the distance
from the mean to the nearer bound, in standard deviations.

| Claim                | Comparisons | Binding comparison  | sd                | Worst of 1,000    | Bound |   z | Normal | Exp. tail |
| -------------------- | ----------: | ------------------- | ----------------- | ----------------- | ----- | --: | ------ | --------- |
| `equal-likelihood`   |           7 | P(q_A = 6)          | 0.18 of tolerance | 0.68 of tolerance | ±1    | 5.2 | 5e-7   | 6e-5      |
| `second-law`         |           1 | largest deficit     | 1.25 (mean 4.09)  | 10.2              | < 15  | 8.8 | 1e-18  | 7e-6      |
| `ehrenfest-mean`     |           3 | mean N_L at t = 120 | 0.17 balls        | 0.51 balls        | ±0.9  | 5.2 | 2e-7   | 5e-6      |
| `ehrenfest-binomial` |          11 | P(N_L = 3)          | 0.0011            | 0.0048 (N_L = 4)  | ±0.01 | 8.2 | 5e-16  | 2e-8      |

The rates are per claim, summed over its comparisons. Each comparison in more detail:

- **`equal-likelihood`.** Each bin's tolerance is 10σ + 1e-4, with σ the binomial error of
  200 000 independent samples. Its scatter is 0.15–0.19 of the tolerance, so 1.5–1.9σ.
  Samples 5 steps apart are correlated, and that roughly doubles the error. That is the
  "doubled" in the test's comment, which allows 5 of these larger standard deviations. The
  seven bins fail together in 5e-7 (normal) to 6e-5 (exponential tail) of runs. Skewness is
  within ±0.16.
- **`second-law`.** The largest of 200 deficits is a maximum, so it is skewed (1.0). The
  exponential tail, 7e-6, is the estimate to use. There is an analytic check:
  - Near equilibrium, P(q_A) ∝ Ω, so the ln Ω deficit is $z^2/2$ for a normal $z$.
  - One check exceeds 15 with probability P(|z| > √30) = 4.3e-8.
  - 200 checks exceed it in at most 8.6e-6 of runs, the same order as the exponential tail.
  - The test also asserts that ln Ω rises from block to block while its deficit is above 20.
    That applied in only 52 of 1,000 runs, because the deficit is usually below 20 by the
    first check. When it applied, the smallest rise was 138 (mean 146.5, sd 2.6), so it
    cannot fail by chance.
- **`ehrenfest-mean`.** The test's comment puts the standard error of a mean of 400 runs at
  about 0.18 balls, and measured, it is 0.16–0.17 at t = 40 and 120. So 0.9 balls is 5.2
  standard deviations, against the comment's "5σ". At t = 10 the scatter is 0.075, since the
  urn is still far from equilibrium.
- **`ehrenfest-binomial`.** 0.01 in P(N_L) is at least 8 standard deviations in every bin.
  It is the safest claim here.

**`reservoir-boltzmann`** (two tests, N_A = 1 and 3, each with two χ² tests at α = 0.001):

| N_A | Reference     | p < 0.1 (100) | p < 0.01 (10) | p < 0.001 (1) | Smallest p | KS distance (5 % critical: 0.043) |
| --: | ------------- | ------------: | ------------: | ------------: | ---------- | --------------------------------: |
|   1 | Boltzmann     |           111 |            11 |             1 | 4.5e-4     |                             0.032 |
|   1 | exact         |           109 |            13 |             1 | 4.3e-4     |                             0.032 |
|   1 | either failed |           113 |            13 |             1 |            |                                   |
|   3 | Boltzmann     |           116 |            17 |             1 | 7.0e-4     |                             0.022 |
|   3 | exact         |           120 |            18 |             1 | 6.0e-4     |                             0.025 |
|   3 | either failed |           121 |            18 |             1 |            |                                   |

The figures in brackets are what uniform p-values give in 1,000 runs. What the table shows:

- Each test failed once in 1,000, at seed 352 for N_A = 1 and seed 460 for N_A = 3. Uniform
  p-values give 1.
- The two references failed together both times. At p < 0.01 they disagree in only 2 runs
  of 13 and 1 of 18.
- So each test's rate is close to α, about 1.1e-3 by the counts at 0.01, within its stated
  1 in 500.
- **The claim as a whole spans the two tests,** so it fails in about 2 runs in 1,000. The
  nightly tally counts each test against its own rate, so that is the rate it checks.
- The p-values pass the KS test against uniform.
- **A slight excess of small p-values at N_A = 3:** 17 and 18 below 0.01, where 10 are
  expected. That is a Poisson tail probability of 0.03 and 0.01 for each count alone. At
  0.001 it is 1 against 1. Two causes are possible:
  - the remaining correlation of 0.01 between samples;
  - χ²'s approximation in the bins it pools, which need an expected count of 5.

  Either would raise the rate a little above α. Nothing here shows it above 1 in 500 per
  test.

## What this does not show

- **Both extrapolations extend 1,000 seeds** to rates of 1e-5 and below. A failure mode
  rarer than about 1 in 1,000 runs would escape them both. The nightly runs (P3-D8) watch for
  one.
- **The tolerances are unchanged.** They are thermo-explore's, except `reservoir-boltzmann`'s
  sampling, changed under P3-D10 in step 5. This only measures what they mean.
