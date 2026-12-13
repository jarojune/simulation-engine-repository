# Phase 3 physics review: a guide for the reviewer

This guide is for the physics review of Monte Carlo and Quanta Exchange, the first two of the
four engines of the [phase 3 plan](phase-3-plan.md) (decision P3-D12). Particle Lab and Piston
Lab follow in a second guide, or a second part of this one, when they land. It lists what to
read, in a suggested order, the points that need a physicist's judgment, the references, and
how to record the sign-off.

P3-D12 reviews each engine **as it lands**, before its first release. So the links below are to
files in this repository, not to release tags, and the version reviewed is the 0.1.0 that step
8 will publish. If anything the review covers changes before then, I will say so on the pull
request and in this guide.

## What the sign-off covers

The same as in phase 2 (ADR 0019), with two additions for stochastic engines:

- **each model card:** the equations, discretisation, assumptions, units, envelope and known
  limitations;
- **each claim:** the statement is correct physics, and the test measures what the claim says;
- **each tolerance:** it is tight enough to mean something and loose enough to be honest;
- **each designed failure rate** (new): a statistical claim says how often it may fail by
  chance, at most 1 in 1,000 (P3-D9). Is the stated rate right for the test?
- **each change made under P3-D10** (new): a test changed because it passed only at its seed.
  Here there is one, Quanta Exchange's `reservoir-boltzmann`. Is the change sound, and does
  the claim still test what it says?
- **the references:** each supports what it is cited for.

Both engines skip **reference-data** claims, since both work in reduced or arbitrary units and
claim no property of a real material. The reviewer accepts or rejects that reason.

Everything else (conformance, golden traces, packaging) is checked by machine and is not part
of this review.

## Where to read

| What                                    | Monte Carlo                                                            | Quanta Exchange                                                                                                                        |
| --------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| **Model card** (start here)             | [MODEL.md](../engines/monte-carlo/MODEL.md)                            | [MODEL.md](../engines/quanta-exchange/MODEL.md)                                                                                        |
| The engine                              | [monte-carlo.ts](../engines/monte-carlo/src/monte-carlo.ts)            | [quanta-exchange.ts](../engines/quanta-exchange/src/quanta-exchange.ts)                                                                |
| Manifest (envelope, inputs, references) | [manifest.ts](../engines/monte-carlo/src/manifest.ts)                  | [manifest.ts](../engines/quanta-exchange/src/manifest.ts)                                                                              |
| Claim tests (moved from thermo-explore) | [monte-carlo.test.ts](../engines/monte-carlo/src/monte-carlo.test.ts)  | [quanta-exchange.test.ts](../engines/quanta-exchange/src/quanta-exchange.test.ts)                                                      |
| Exact results the claims compare with   | [stat-mech.ts](../packages/equations/src/models/stat-mech.ts)          | [einstein-solid.ts](../packages/equations/src/models/einstein-solid.ts), [stat-mech.ts](../packages/equations/src/models/stat-mech.ts) |
| Seed sweeps and the P3-D10 evidence     | [plan, step 5](phase-3-plan.md#step-5-the-four-engines-on-contract-v2) | same section                                                                                                                           |
| Bibliography (full entries)             | [references.ts](../bibliography/references.ts)                         | same file                                                                                                                              |

To find a claim's test, search the test files for `@claim:monte-carlo/<id>` or
`@claim:quanta-exchange/<id>`.

## A suggested order

For each engine, read the model card from top to bottom with the cited references open. Then
work through the claims table against the tests.

1. **Equations.** For Monte Carlo: the Ising energy with its field term, the Metropolis
   acceptance and its detailed balance, and the exact results (tanh law, Onsager, Yang, the 4 × 4
   enumeration). For Quanta Exchange: $\Omega(N, q)$, $P(q_A)$, the Stirling temperature
   $k_BT/\varepsilon = 1/\ln(1 + N/q)$, the reservoir limit with $x = q_B/(q_B + N_B)$, and the
   Ehrenfest urn's binomial and its mean $(N/2)(1 + (1 - 2/N)^t)$.
2. **The dynamics.** Both are fictitious and only sample equilibrium. Is each one's stationary
   distribution what the card says? Monte Carlo: random sequential single-spin Metropolis.
   Quanta Exchange: a symmetric hop between oscillators, an empty pick moving nothing.
3. **Assumptions and envelope.** Monte Carlo's envelope is $k_BT \ge 0.5\,J$, set by how long
   a random start takes to order, not by the sampling. Quanta Exchange has no ranges. Are both
   right?
4. **Claims.** For each one, check that the statement is correct physics, the test checks it
   against the right exact result, and the tolerance and failure rate are justified (tables
   below).
5. **Known limitations.** Is anything missing that a user should be warned about?
6. **References.** Does each source support what it is cited for, at the locator given?

## Claims, measured errors and tolerances

"Fixed seed" is the measured error at the test's own seed, the one thermo-explore used. "Worst
of 200" is the largest over the step 5 sweep, which ran every test at 200 random base seeds:
it shows how close to its tolerance a claim comes by chance. "Headroom" is the tolerance
divided by that worst case. A claim measured as a fraction of its tolerance has tolerance 1.

Every tolerance below is thermo-explore's, unchanged, except `reservoir-boltzmann`'s (see
"Changed under P3-D10" below).

**Monte Carlo** (8 claims, all passed at every seed):

| Claim                       | Class        | Fixed seed        | Worst of 200      | Tolerance      | Headroom |
| --------------------------- | ------------ | ----------------- | ----------------- | -------------- | -------: |
| `detailed-balance`          | Analytic     | 5.3e-15 relative  | 1.4e-14 relative  | 1e-12 relative |      70× |
| `running-totals`            | Conservation | 1.5e-12 J         | 2.8e-12 J         | 5e-10 J        |     180× |
| `exact-4x4`                 | Statistical  | 0.34 of tolerance | 0.60 of tolerance | 1              |     1.7× |
| `paramagnet`                | Exact limit  | 0.0026            | 0.0069            | 0.01           |     1.4× |
| `spontaneous-magnetisation` | Exact limit  | 0.0011            | 0.0067            | 0.02           |       3× |
| `onsager-energy`            | Exact limit  | 0.0017 J          | 0.0125 J          | 0.02 J         |     1.6× |
| `critical-temperature`      | Exact limit  | 0.081 J/k_B       | 0.131 J/k_B       | 0.15 J/k_B     |     1.1× |
| `critical-peaks`            | Exact limit  | 0.081 J/k_B       | 0.169 J/k_B       | 0.2 J/k_B      |     1.2× |

**Quanta Exchange** (10 claims, all passed at every seed):

| Claim                 | Class        | Fixed seed        | Worst of 200         | Tolerance | Headroom |
| --------------------- | ------------ | ----------------- | -------------------- | --------- | -------: |
| `quanta-conservation` | Conservation | pass/fail         | pass                 | exact     |        — |
| `separated-solids`    | Conservation | pass/fail         | pass                 | exact     |        — |
| `boltzmann-entropy`   | Analytic     | 1.8e-15 in ln Ω   | 1.8e-14 in ln Ω      | 5e-10     |  28 000× |
| `equal-temperatures`  | Analytic     | 0.82 of tolerance | same (no randomness) | 1         |     1.2× |
| `fluctuation-scaling` | Analytic     | 0.24 in the ratio | same (no randomness) | 0.5       |     2.1× |
| `equal-likelihood`    | Statistical  | 0.28 of tolerance | 0.58 of tolerance    | 1         |     1.7× |
| `second-law`          | Statistical  | deficit 4.7       | deficit 9.8          | 15        |     1.5× |
| `reservoir-boltzmann` | Statistical  | smallest p 0.50   | smallest p 0.0052    | p > 0.001 |        — |
| `ehrenfest-mean`      | Exact limit  | 0.31 balls        | 0.49 balls           | 0.9 balls |     1.8× |
| `ehrenfest-binomial`  | Exact limit  | 0.0029 in P(N_L)  | 0.0043 in P(N_L)     | 0.01      |     2.3× |

For `reservoir-boltzmann` the claim records $-\log_{10}$ of the smaller p-value of its two χ²
tests (against Boltzmann and against exact counting), against a tolerance of 3. A calibrated
test has p uniform on (0, 1), so headroom is not meaningful: what matters is how often p falls
below 0.001, which is the designed failure rate. Over the sweep's 400 runs (200 bases, two
values of $N_A$) the smaller p fell below 0.05 in 23, below 0.01 in 2 and below 0.001 in none.

## Changed under P3-D10: `reservoir-boltzmann`

This is the one test changed in these two engines, and the change to look at most closely.

**What it claims.** One oscillator (and, separately, three) exchanging quanta with a solid of
1000 holds $q_A$ quanta with the Boltzmann probability $g(q_A)\,x^{q_A}(1 - x)^{N_A}$. The test
compares a histogram of $q_A$ with that distribution by χ², and also with the exact
$P(q_A)$ from counting, of which Boltzmann is the reservoir limit.

**What was wrong.** thermo-explore sampled $q_A$ once per $M = N_A + N_B$ hop attempts, 20 000
times, and treated the samples as independent. They are not. Measured on the engine, the
autocorrelation of $q_A$ is 0.80 at lag $M$, 0.18 at $10M$, 0.044 at $20M$ and 0.010 at $30M$,
and the integrated autocorrelation time is about $5.7M$. χ² with correlated samples
understates the variance, so the test rejected the right distribution far too often:

| Sampling                            | Seeds of 200 with p < 0.001 (N_A = 1, N_A = 3) | KS test of the 200 p-values against uniform |
| ----------------------------------- | ---------------------------------------------- | ------------------------------------------- |
| Before: one per $M$, 20 000 samples | 116 and 92                                     | p = 3.5e-115 and 1.6e-90                    |
| After: one per $30M$, 2000 samples  | 0 and 1                                        | p = 0.75 and 0.46                           |

(The counts are for either of the two χ² tests; step 0's sweep, which mixed the base seed in
differently, found 113 and 80.) With one sample per $30M$ the samples are effectively
independent, and since the old ones carried about one independent sample per $5.7M$, 2000
thinned samples hold about as much information as the 20 000 did. The p-values are now
uniform, which is what a calibrated test must show.

**The power check.** The test also showed that χ² rejects a reservoir 10 % colder, by
computing p for a random histogram against the colder Boltzmann distribution and requiring
p < 1e-10. With 2000 independent samples a random histogram does not always reach that: the
median p over 200 seeds was 1e-8 and the worst 0.033 for $N_A = 1$. The check now uses the
expected histogram, $2000\,P(q_A)$, which is what "the test has the power to tell them apart"
means, and requires p < 1e-6. It gives 1.6e-7 for $N_A = 1$ and 9e-24 for $N_A = 3$.

**What did not change.** The statement, the two reference distributions, $N_B = 1000$,
$q = 1000$, the α of 0.001 and the seed, 11: the test still passes at it. The burn-in is now
$20M$ hop attempts.

**The designed failure rate** is two tests at α = 0.001 each, nearly always agreeing, so at
most 1 in 500, which the claim states. P3-D9 asks for at most 1 in 1,000 by default; a claim may
state its own rate, as this one does. Is 1 in 500 acceptable, or should α be halved?

## Points that need a physicist's judgment

These are questions, not findings. Each is your call.

**Both engines**

- **Small headroom on some statistical claims.** Monte Carlo's `critical-temperature` (1.1×)
  and `critical-peaks` (1.2×), and `paramagnet` (1.4×), come closest to their tolerances at
  some seed of 200. None failed. A sweep of 200 cannot show a rate of 1 in 1,000, only that the
  rate is not much above 1 in 100. Do the tolerances look like they come from standard errors,
  or from one lucky seed? The critical claims' measured values come from a scan on a grid of
  temperatures, so they move in steps.
- **Reference-data claims are skipped**, since neither engine claims a property of a real
  material. Do you accept that reason?
- **The dynamics is fictitious.** Both cards say only equilibrium averages carry claims, and
  that time counts sweeps or hop attempts. Is that clear enough for a user who wants to read
  relaxation times off a plot?

**Monte Carlo**

- **The envelope** ($k_BT \ge 0.5\,J$) is about equilibration, not about the sampling, which is
  correct at any temperature. Is "out of envelope" the right word for "your averages may not
  be equilibrium averages yet"?
- **The 32² scan runs once per test file,** so `spontaneous-magnetisation`, `onsager-energy`,
  `critical-temperature` and `critical-peaks` share one seed and one run. Their failures are
  not independent. Does that matter for how their rates are stated?
- **`exact-4x4`** compares with complete enumeration, the strongest test here. Are its three
  temperatures and one field case enough?
- **The susceptibility** uses $\langle m^2 \rangle - \langle |m| \rangle^2$, the usual finite
  lattice choice (Newman and Barkema). Is that what the card should recommend to hosts?
- **The recounts allowance.** A change of $h$ or $J$ recounts the energy from the spins, which
  is exact, while the running total it replaces carries rounding. So changing `h` and back
  moves the last bits of $E$ (allowed: 1e-12 relative). Not physics, but worth knowing.

**Quanta Exchange**

- **The Stirling temperatures.** `TA` and `TB` use $k_BT/\varepsilon = 1/\ln(1 + N/q)$, which
  is exact only for large solids. `equal-temperatures` allows 3 %, or 0.3 % for thousands of
  oscillators, and uses 82 % of that. Should the card warn more strongly about small solids,
  or should the engine report the exact finite-difference temperature?
- **`equal-temperatures` and `fluctuation-scaling` test the counts, not the dynamics:** they
  use the exact distribution from `@simengr/equations`, with no random numbers. Should they be
  classed as analytic claims of the equations package instead?
- **`second-law`'s tolerance** is a deficit in ln Ω below 15, with a typical worst of 4–10. Is
  that "within fluctuations of the maximum"? The fluctuation of ln Ω about its peak is of
  order 1 per degree of freedom that matters.
- **The empty pick.** A step that picks an empty oscillator moves nothing, so time runs slow
  when quanta are few. The stationary distribution is unaffected. Is that stated clearly
  enough?
- **No ledger.** $q_B$ is computed as $q - q_A$, so a ledger would close by construction, and
  `quanta-conservation` checks the oscillators instead. Do you accept that?

**References**

- **`yang-1952`** is new: C. N. Yang, "The spontaneous magnetization of a two-dimensional Ising
  model", _Phys. Rev._ 85, 808–816 (1952). Its DOI, 10.1103/PhysRev.85.808, has not been
  checked against Crossref from here, so it is marked `needsChecking` (ADR 0018). Is it the
  right source for Monte Carlo's spontaneous magnetisation?
- **`newman-barkema`** is cited for chapters 2–3, and `schroeder` for §3.3 and §8.2 (Monte
  Carlo) and §§2.2–2.4, 3.1 and 6.1 (Quanta Exchange). Are the locators right?
- **The Ehrenfest urn** is cited to `kac-1947`, which solved it, not to Ehrenfest's 1907 paper,
  which has no DOI. Is that acceptable, or should the 1907 paper be added as a book-style entry?

## References

The full entries are in [`bibliography/references.ts`](../bibliography/references.ts). Links
are given where the bibliography has a DOI. The DOIs other than Yang's were checked against
Crossref in thermo-explore.

| Key                    | Source                                                                                                                                              | Cited for                                                              | Link                                                                                 |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `metropolis-1953`      | N. Metropolis, A. W. Rosenbluth, M. N. Rosenbluth, A. H. Teller, E. Teller, _J. Chem. Phys._ 21, 1087–1092 (1953)                                   | Monte Carlo: the algorithm and its detailed balance                    | [doi:10.1063/1.1699114](https://doi.org/10.1063/1.1699114)                           |
| `newman-barkema`       | M. E. J. Newman, G. T. Barkema, _Monte Carlo Methods in Statistical Physics_, Oxford University Press, 1999                                         | Monte Carlo chs. 2–3 (Metropolis Ising, equilibration, susceptibility) | book                                                                                 |
| `ising-1925`           | E. Ising, "Beitrag zur Theorie des Ferromagnetismus", _Z. Phys._ 31, 253–258 (1925)                                                                 | Monte Carlo: the Ising model                                           | [doi:10.1007/BF02980577](https://doi.org/10.1007/BF02980577)                         |
| `onsager-1944`         | L. Onsager, "Crystal statistics. I.", _Phys. Rev._ 65, 117–149 (1944)                                                                               | Monte Carlo: exact energy and $T_c$                                    | [doi:10.1103/PhysRev.65.117](https://doi.org/10.1103/PhysRev.65.117)                 |
| `yang-1952`            | C. N. Yang, _Phys. Rev._ 85, 808–816 (1952)                                                                                                         | Monte Carlo: exact spontaneous magnetisation                           | [doi:10.1103/PhysRev.85.808](https://doi.org/10.1103/PhysRev.85.808) (to check)      |
| `schroeder`            | D. V. Schroeder, _An Introduction to Thermal Physics_, Addison Wesley Longman, 2000 (Oxford University Press, 2021)                                 | both engines (sections above)                                          | book                                                                                 |
| `moore-schroeder-1997` | T. A. Moore, D. V. Schroeder, "A different approach to introducing statistical mechanics", _Am. J. Phys._ 65, 26–36 (1997)                          | Quanta Exchange: Einstein solids exchanging quanta, by computer        | [doi:10.1119/1.18490](https://doi.org/10.1119/1.18490)                               |
| `einstein-1907`        | A. Einstein, "Die Plancksche Theorie der Strahlung und die Theorie der spezifischen Wärme", _Ann. Phys._ 327 (old numbering 22), 180–190 (1907)     | Quanta Exchange: the Einstein solid                                    | [doi:10.1002/andp.19063270110](https://doi.org/10.1002/andp.19063270110)             |
| `boltzmann-1877`       | L. Boltzmann, _Wiener Berichte_ 76, 373–435 (1877), cited in the English translation by K. Sharp and F. Matschinsky, _Entropy_ 17, 1971–2009 (2015) | Quanta Exchange: $S = k_B \ln \Omega$                                  | [doi:10.3390/e17041971](https://doi.org/10.3390/e17041971) (free)                    |
| `kac-1947`             | M. Kac, "Random walk and the theory of Brownian motion", _Am. Math. Monthly_ 54, 369–391 (1947)                                                     | Quanta Exchange: the Ehrenfest urn's exact solution                    | [doi:10.1080/00029890.1947.11990189](https://doi.org/10.1080/00029890.1947.11990189) |

## Recording the outcome

Tell me in chat or in a comment on the pull request. For each engine, the outcome is one of
three:

- **Approved.**
- **Approved with notes:** notes to record, with no change needed before the release.
- **Changes needed:** say which claims, tolerances or text.

Step 10 writes the sign-off into each model card's "Physics review" section and its header
line, for example:

> Reviewed by JRJune on <date>, version 0.1.0. Approved. Notes: …

Before the first release, any change is free: a tolerance, a claim or the card's text changes
in this repository with no release of its own. A change that alters a golden trace still needs
the step 0 recording updated, with the reason, since thermo-explore must not notice the move.

## Running the claims yourself (optional)

From a checkout of this repository, with Node 22 and pnpm 10:

```bash
pnpm install
```

```bash
pnpm --filter @simengr/monte-carlo test
```

```bash
pnpm --filter @simengr/quanta-exchange test
```

Each run prints its claims summary and writes `verification/verification.json`. To run with
random seeds, as the sweep did, set a base:

```bash
SIMENGR_SEEDS=random SIMENGR_SEED_BASE=42 pnpm --filter @simengr/quanta-exchange test
```
