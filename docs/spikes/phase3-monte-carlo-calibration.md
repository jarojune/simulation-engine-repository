# Monte Carlo: the calibration basis of its statistical claims

The physics review of Monte Carlo (JRJune, comment on PR #30, 2026-12-14, point 2) asked for
the basis of each claim's designed failure rate of 1 in 1,000 (P3-D9), including its multiple
comparisons and the 32 × 32 scan that four claims share. Two sweeps of 200 random seeds with
no failure pass P3-D9's gate, but they bound a rate only below 0.75 % (95 % confidence). They
do not show 1 in 1,000.

This measures each comparison's scatter instead, and extrapolates it to the tolerance.

## Method

[`tools/phase3-mc-calibration.ts`](../../tools/phase3-mc-calibration.ts) repeats every
measurement the six statistical claims make, at 1,000 seeds. It uses the same lattices,
temperatures, fields and sweep counts as
[`monte-carlo.test.ts`](../../engines/monte-carlo/src/monte-carlo.test.ts). As in the tests,
one generator per test runs its cases in turn. For each comparison it records the signed
error, or the value that the assertion bounds.

```sh
pnpm exec tsx tools/phase3-mc-calibration.ts run --from 1 --to 250 --out part0.jsonl   # ×4
pnpm exec tsx tools/phase3-mc-calibration.ts analyse part*.jsonl
```

The statistics are shared with Quanta Exchange's calibration, in
[`tools/calibration-stats.ts`](../../tools/calibration-stats.ts).

It ran on 2026-12-14 at `49e42e4` plus this branch's label changes, which change no number. It
used four processes on the Intel Xeon 2.10 GHz cloud VM (4 vCPUs) and Node 22.23.5.

**Two extrapolations** give each comparison's chance of failing:

- **Normal:** P(fail) from the mean and standard deviation over the 1,000 seeds. It fits the
  bulk. Where the binding comparisons were checked, it matched: skewness within ±0.25, and
  0–3 values beyond 3 sd on the bound's side, where a normal gives 1.4.
- **Exponential tail:** an exponential fitted to the 30 values nearest the bound (the top
  3 %), extended to the bound. It is heavier than a normal tail, so it is the cautious
  estimate.

**The critical claims are decided on a grid of 14 temperatures,** so their measured values
move in steps. Each is written as continuous quantities that decide the outcome:

- `critical-temperature` passes when four things hold:
  - ⟨|m|⟩ > 0.85 at 2.0;
  - ⟨|m|⟩ < 0.3 at 2.6;
  - ⟨|m|⟩ < 0.1 at 3.5;
  - the first temperature with ⟨|m|⟩ < 0.5 is 2.2–2.4. That is, ⟨|m|⟩ ≥ 0.5 at every point
    up to 2.1, and ⟨|m|⟩ < 0.5 at 2.4 at the latest.
- `critical-peaks` passes when each peak falls at 2.1–2.4, the grid points within 0.2 J/$k_B$
  of $T_c$. Its margin is ln(largest value inside that window ÷ largest value outside it),
  which must stay above 0.

## Results, comparison by comparison

Errors are measured minus exact, in the claim's own units. "z" is the distance from the mean
to the nearer bound, in standard deviations.

| Claim                       | Comparison                    | Mean    | sd     | Worst of 1,000 | Bound  |    z | Normal  | Exp. tail |
| --------------------------- | ----------------------------- | ------- | ------ | -------------- | ------ | ---: | ------- | --------- |
| `exact-4x4`                 | ⟨e⟩ at 1.5                    | −2.0e-5 | 6.9e-4 | 0.0021         | ±0.015 | 21.5 | < 1e-20 | —         |
|                             | ⟨\|m\|⟩ at 1.5                | 7e-6    | 2.3e-4 | 7.5e-4         | ±0.01  | 43.0 | < 1e-20 | —         |
|                             | C, relative, at 1.5           | −3.8e-4 | 0.018  | 0.052          | ±0.1   |  5.7 | 1.3e-8  | 3.0e-6    |
|                             | ⟨e⟩ at 2.5                    | −1.8e-4 | 0.0028 | 0.0096         | ±0.015 |  5.2 | 1.4e-7  | 4.0e-5    |
|                             | ⟨\|m\|⟩ at 2.5                | 7e-5    | 0.0014 | 0.0047         | ±0.01  |  7.2 | 4.9e-13 | —         |
|                             | C, relative, at 2.5           | 3e-5    | 0.0038 | 0.013          | ±0.1   | 26.6 | < 1e-20 | —         |
|                             | ⟨e⟩ at 3.5, h = 0.4           | −7.9e-5 | 0.0038 | 0.0134         | ±0.015 |  3.9 | 9.3e-5  | 5.2e-4    |
|                             | ⟨\|m\|⟩ at 3.5, h = 0.4       | 4.5e-5  | 0.0015 | 0.0051         | ±0.01  |  6.6 | 3.0e-11 | —         |
|                             | C, relative, at 3.5, h = 0.4  | 1.1e-4  | 0.0031 | 0.011          | ±0.1   | 32.5 | < 1e-20 | —         |
| `paramagnet`                | ⟨m⟩ at 1, h = 0.5             | 7e-5    | 0.0017 | 0.0057         | ±0.01  |  5.8 | 7.2e-9  | 2.9e-6    |
|                             | ⟨e⟩ at 1, h = 0.5             | −3.6e-5 | 8.6e-4 | 0.0028         | ±0.01  | 11.5 | < 1e-20 | —         |
|                             | ⟨m⟩ and ⟨e⟩ at 0.5, h = 1     | ±9e-6   | 5.9e-4 | 0.0020         | ±0.01  | 16.9 | < 1e-20 | —         |
|                             | ⟨m⟩ at 4, h = 0.3             | −2.5e-5 | 0.0018 | 0.0060         | ±0.01  |  5.5 | 4.2e-8  | 4.1e-6    |
|                             | ⟨e⟩ at 4, h = 0.3             | 8e-6    | 5.5e-4 | 0.0018         | ±0.01  | 18.3 | < 1e-20 | —         |
| `spontaneous-magnetisation` | ⟨\|m\|⟩ at 1.5                | 6e-6    | 2.0e-4 | 7.0e-4         | ±0.02  | 98.1 | < 1e-20 | —         |
|                             | ⟨\|m\|⟩ at 1.8                | 1.2e-5  | 6.7e-4 | 0.0022         | ±0.02  | 29.8 | < 1e-20 | —         |
|                             | ⟨\|m\|⟩ at 2.0                | −4.6e-5 | 0.0022 | 0.0138         | ±0.02  |  9.0 | 1.6e-19 | 3.7e-5    |
| `onsager-energy`            | ⟨e⟩ at 1.5                    | −1.1e-5 | 6.5e-4 | 0.0022         | ±0.02  | 31.0 | < 1e-20 | —         |
|                             | ⟨e⟩ at 2.0                    | 9.5e-5  | 0.0030 | 0.0103         | ±0.02  |  6.7 | 1.3e-11 | 2.5e-6    |
|                             | ⟨e⟩ at 2.6                    | −2.6e-4 | 0.0042 | 0.0139         | ±0.02  |  4.7 | 2.2e-6  | 4.7e-5    |
|                             | ⟨e⟩ at 3.0                    | 4.4e-5  | 0.0024 | 0.0087         | ±0.02  |  8.4 | 4.5e-17 | —         |
|                             | ⟨e⟩ at 3.5                    | 2.2e-5  | 0.0016 | 0.0053         | ±0.02  | 12.2 | < 1e-20 | —         |
| `critical-temperature`      | ⟨\|m\|⟩ at 2.0                | 0.9113  | 0.0022 | 0.8975 (low)   | > 0.85 | 27.7 | < 1e-20 | —         |
|                             | ⟨\|m\|⟩ at 2.6                | 0.152   | 0.013  | 0.199          | < 0.3  | 11.0 | < 1e-20 | —         |
|                             | ⟨\|m\|⟩ at 3.5                | 0.062   | 0.0019 | 0.068          | < 0.1  | 19.9 | < 1e-20 | —         |
|                             | lowest ⟨\|m\|⟩ up to 2.1      | 0.869   | 0.0059 | 0.833          | ≥ 0.5  | 63.0 | < 1e-20 | —         |
|                             | ⟨\|m\|⟩ at 2.4                | 0.319   | 0.049  | 0.474          | < 0.5  |  3.7 | 9.7e-5  | 3.0e-4    |
| `critical-peaks`            | χ′ margin (ln inside/outside) | 1.00    | 0.26   | 0.263          | > 0    |  3.9 | 5.9e-5  | 2.2e-4    |
|                             | C margin (ln inside/outside)  | 0.78    | 0.13   | 0.346          | > 0    |  6.0 | 1.3e-9  | 7.5e-7    |

No comparison failed at any of the 1,000 seeds. The exponential tail is given where the normal
estimate is above 1e-12. Below that, both are negligible.

**A heavy tail:** ⟨|m|⟩ at 2.0 in the scan, which both `spontaneous-magnetisation` and
`critical-temperature` use. Its skewness is −1.0, with 13 values beyond 3 sd below the mean
where a normal gives 1.4. A few runs dip, probably when a large domain forms during the heat
from 1.8. So its normal estimate is meaningless, and the exponential tail, 3.7e-5, is the one
to use. The lowest of 1,000 is 0.69 of the tolerance.

## Results, claim by claim

A claim fails when any of its comparisons fails. Its rate is at most the sum of theirs (the
union bound). That is how its **multiple comparisons** are counted: 9 for `exact-4x4`, 6 for
`paramagnet`, 3, 5, 5 and 2 for the four scan claims. In each claim one comparison dominates
the sum.

| Claim                       | Comparisons | Binding comparison | Tolerance in sd | Normal | Exp. tail | Designed |
| --------------------------- | ----------: | ------------------ | --------------: | ------ | --------- | -------- |
| `exact-4x4`                 |           9 | ⟨e⟩ at 3.5         |             3.9 | 9.3e-5 | 5.6e-4    | 1e-3     |
| `paramagnet`                |           6 | ⟨m⟩ at 4           |             5.5 | 5e-8   | 7e-6      | 1e-3     |
| `spontaneous-magnetisation` |           3 | ⟨\|m\|⟩ at 2.0     |    (heavy tail) | —      | 3.7e-5    | 1e-3     |
| `onsager-energy`            |           5 | ⟨e⟩ at 2.6         |             4.7 | 2.2e-6 | 5.0e-5    | 1e-3     |
| `critical-temperature`      |           5 | ⟨\|m\|⟩ at 2.4     |             3.7 | 9.7e-5 | 3.0e-4    | 1e-3     |
| `critical-peaks`            |           2 | χ′ margin          |             3.9 | 5.9e-5 | 2.2e-4    | 1e-3     |

**Each claim is within its designed rate of 1 in 1,000 by both extrapolations.** The closest
is `exact-4x4` on the cautious estimate, 5.6e-4. That fits the test's own comment: its
tolerances were set at about 4 standard errors, measured over ten seeds, and ⟨e⟩ at 3.5 is
3.9.

**The shared 32 × 32 scan.** `spontaneous-magnetisation`, `onsager-energy`,
`critical-temperature` and `critical-peaks` read one run per test file, so their failures are
not independent:

- One bad run, such as a domain that lingers, can fail several of them at once.
- By the union bound, the scan fails any of its claims in at most 1.6e-4 of runs (normal) or
  about 6e-4 (exponential tail). That is still under 1 in 1,000 for the four together.
- The nightly tally counts claims separately, so one bad scan could show as up to four failures
  at the same base. Read them as one event.

**The whole engine:** about 2.5e-4 of runs (normal) or 1.2e-3 (exponential tail) fail some
statistical claim.

## What this does not show

- **Both estimates extrapolate.** 1,000 seeds see the bulk and the shoulder of each
  distribution, not the far tail. A mechanism rarer than about 1 in 1,000 runs (a stuck stripe,
  say) could add failures that neither fit sees. The nightly runs (P3-D8) are the check on that.
- **The tolerances are unchanged.** They are thermo-explore's, set at one seed. This only
  measures what they mean.
