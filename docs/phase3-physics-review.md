# Phase 3 physics review: a guide for the reviewer

This guide is for the physics review of the four engines of the
[phase 3 plan](phase-3-plan.md) (decision P3-D12): Monte Carlo and Quanta Exchange first, then
Particle Lab and Piston Lab in [part 2](#part-2-particle-lab-and-piston-lab). It lists what to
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
3. **Assumptions and envelope.** Monte Carlo's envelope is $k_BT \ge 0.5\,\varepsilon$, set by
   how long a random start takes to order, not by the sampling. Quanta Exchange has no ranges.
   Are both right?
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

**Quanta Exchange** (10 claims, all passed at every seed; an 11th, `hop-symmetry`, was added
after the review, see below):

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

**The sensitivity check** (called the power check until the review). The test also showed
that χ² rejects a reservoir 10 % colder, by
computing p for a random histogram against the colder Boltzmann distribution and requiring
p < 1e-10. With 2000 independent samples a random histogram does not always reach that: the
median p over 200 seeds was 1e-8 and the worst 0.033 for $N_A = 1$. The check now uses the
expected histogram, $2000\,P(q_A)$, and requires p < 1e-6. That shows the expected
separation, not a full power calculation: the probability that a random histogram rejects the
colder reservoir. It gives 1.6e-7 for $N_A = 1$ and 9e-24 for $N_A = 3$.

**What did not change.** The statement, the two reference distributions, $N_B = 1000$,
$q = 1000$, the α of 0.001 and the seed, 11: the test still passes at it. The burn-in is now
$20M$ hop attempts.

**The designed failure rate** is two tests at α = 0.001 each, nearly always agreeing, so at
most 1 in 500, which the claim states. P3-D9 asks for at most 1 in 1,000 by default; a claim may
state its own rate, as this one does. Is 1 in 500 acceptable, or should α be halved?

**Answered:** JRJune accepted 1 in 500 on 2026-12-14 (comment on PR #38). α stays at 0.001.

## Points that need a physicist's judgment

These are questions, not findings. Each is your call.

**Both engines**

- **Small headroom on some statistical claims.** Monte Carlo's `critical-temperature` (1.1×)
  and `critical-peaks` (1.2×), and `paramagnet` (1.4×), come closest to their tolerances at
  some seed of 200. None failed. A sweep of 200 cannot show a rate of 1 in 1,000, only that the
  rate is not much above 1 in 100. Do the tolerances look like they come from standard errors,
  or from one lucky seed? The critical claims' measured values come from a scan on a grid of
  temperatures, so they move in steps. (For Monte Carlo the
  [calibration](spikes/phase3-monte-carlo-calibration.md) now answers this: each tolerance in
  standard deviations, at 1,000 seeds.)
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
- **The susceptibility** (now named the modified susceptibility χ′, see below) uses
  $\langle m^2 \rangle - \langle |m| \rangle^2$, the usual finite lattice choice (Newman and
  Barkema). Is that what the card should recommend to hosts?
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
Crossref in thermo-explore; Yang's was checked on 2026-12-14 (`pnpm check:references`).

| Key                    | Source                                                                                                                                              | Cited for                                                              | Link                                                                                 |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `metropolis-1953`      | N. Metropolis, A. W. Rosenbluth, M. N. Rosenbluth, A. H. Teller, E. Teller, _J. Chem. Phys._ 21, 1087–1092 (1953)                                   | Monte Carlo: the algorithm and its detailed balance                    | [doi:10.1063/1.1699114](https://doi.org/10.1063/1.1699114)                           |
| `newman-barkema`       | M. E. J. Newman, G. T. Barkema, _Monte Carlo Methods in Statistical Physics_, Oxford University Press, 1999                                         | Monte Carlo chs. 2–3 (Metropolis Ising, equilibration, susceptibility) | book                                                                                 |
| `ising-1925`           | E. Ising, "Beitrag zur Theorie des Ferromagnetismus", _Z. Phys._ 31, 253–258 (1925)                                                                 | Monte Carlo: the Ising model                                           | [doi:10.1007/BF02980577](https://doi.org/10.1007/BF02980577)                         |
| `onsager-1944`         | L. Onsager, "Crystal statistics. I.", _Phys. Rev._ 65, 117–149 (1944)                                                                               | Monte Carlo: exact energy and $T_c$                                    | [doi:10.1103/PhysRev.65.117](https://doi.org/10.1103/PhysRev.65.117)                 |
| `yang-1952`            | C. N. Yang, _Phys. Rev._ 85, 808–816 (1952)                                                                                                         | Monte Carlo: exact spontaneous magnetisation                           | [doi:10.1103/PhysRev.85.808](https://doi.org/10.1103/PhysRev.85.808)                 |
| `schroeder`            | D. V. Schroeder, _An Introduction to Thermal Physics_, Addison Wesley Longman, 2000 (Oxford University Press, 2021)                                 | both engines (sections above)                                          | book                                                                                 |
| `moore-schroeder-1997` | T. A. Moore, D. V. Schroeder, "A different approach to introducing statistical mechanics", _Am. J. Phys._ 65, 26–36 (1997)                          | Quanta Exchange: Einstein solids exchanging quanta, by computer        | [doi:10.1119/1.18490](https://doi.org/10.1119/1.18490)                               |
| `einstein-1907`        | A. Einstein, "Die Plancksche Theorie der Strahlung und die Theorie der spezifischen Wärme", _Ann. Phys._ 327 (old numbering 22), 180–190 (1907)     | Quanta Exchange: the Einstein solid                                    | [doi:10.1002/andp.19063270110](https://doi.org/10.1002/andp.19063270110)             |
| `boltzmann-1877`       | L. Boltzmann, _Wiener Berichte_ 76, 373–435 (1877), cited in the English translation by K. Sharp and F. Matschinsky, _Entropy_ 17, 1971–2009 (2015) | Quanta Exchange: $S = k_B \ln \Omega$                                  | [doi:10.3390/e17041971](https://doi.org/10.3390/e17041971) (free)                    |
| `kac-1947`             | M. Kac, "Random walk and the theory of Brownian motion", _Am. Math. Monthly_ 54, 369–391 (1947)                                                     | Quanta Exchange: the Ehrenfest urn's exact solution                    | [doi:10.1080/00029890.1947.11990189](https://doi.org/10.1080/00029890.1947.11990189) |

## Monte Carlo: changes after the first review comments

JRJune reviewed Monte Carlo on 2026-12-14 (comment on PR #30) and asked for four changes. All
four change text and labels only. No number, tolerance, seed, assertion or golden trace
changed.

1. **Energy units and the envelope.** Energies, $h$ and $k_BT$ are now in units of a
   simulation energy scale $\varepsilon$, with $J = \varepsilon$ only in the Ising model. Before,
   the paramagnet's $h$ and $k_BT$ were "in units of $J$", where $J = 0$. The envelope's
   domain-trapping reason is now stated as the Ising model's, and how far off the averages are
   depends on the start and the observable. The changes are in the model card (Units,
   Envelope), the manifest's descriptions and envelope notes, and the params' symbols
   ($k_BT/\varepsilon$, $\mu B/\varepsilon$).
2. **The failure rate.** The cards no longer say that two clean sweeps of 200 bound the rate.
   They pass P3-D9's gate, and they bound it only below 0.75 %. 1 in 1,000 is the designed
   rate. Its basis is now measured: every comparison's scatter at 1,000 seeds, with the
   multiple comparisons and the shared scan counted
   ([calibration](spikes/phase3-monte-carlo-calibration.md)). Every claim is within 1 in 1,000
   by a normal and a more cautious exponential-tail extrapolation. The closest is `exact-4x4`
   at 6e-4 on the cautious one. Quanta Exchange's card had the same wrong sentence, and at the
   owner's request it has the same calibration
   ([calibration](spikes/phase3-quanta-exchange-calibration.md)). Its four 1-in-1,000 claims
   are within 6e-5 by both fits. `reservoir-boltzmann`'s tests each failed once in 1,000, as
   α = 0.001 predicts, so its claim fails in about 2 runs in 1,000 across its two tests.
3. **The modified susceptibility.** The claims'
   $\chi' = N(\langle m^2 \rangle - \langle |m| \rangle^2)/k_BT$ is now named the modified
   (absolute-magnetisation) susceptibility. The card says why it locates a finite lattice's
   peak, and how it differs from the linear-response
   $\chi = N(\langle m^2 \rangle - \langle m \rangle^2)/k_BT$: it is about $0.36\chi$ above
   $T_c$, and not the response to a field. `critical-peaks`'s test is now titled "the modified
   susceptibility χ′ and the heat capacity peak near T_c". Its statement is otherwise unchanged.
4. **The all-up start** is now "All up (ordered)". It was "All up (absolutely cold)". The card
   says it is a ground state when $h \ge 0$ (one of two at $h = 0$), and that when $h < 0$ the
   ground state is all down. The `allUp` action's comment says the same.

## Quanta Exchange: changes after the first review comments

JRJune reviewed Quanta Exchange on 2026-12-14 (comment on PR #30) and asked for five changes.
None changes the engine's code or numbers, a tolerance, a seed or a golden trace. One adds a
claim, and three test titles changed with their claims' statements.

1. **`equal-likelihood` is narrowed.** Its histogram of $q_A$ checks the macrostate
   distribution that equal microstate probabilities imply, not the frequency of each occupancy
   vector. Its statement now says so. A new analytic claim, `hop-symmetry`, covers the
   microstate level. It drives the engine's own `step` through every draw it can make, with a
   scripted random-number generator, for every microstate of two small solids (touching and
   separated, $N_A = 2$, $N_B = 3$, $q = 3$: 35 microstates) and an urn of 4 balls (16). It
   checks three things, exactly, in integer arithmetic:
   - the transition matrix is symmetric, so the uniform distribution is stationary;
   - it is irreducible within what the dynamics conserves, so that stationary distribution is
     unique;
   - the urn changes parity every step.

   A deliberately biased hop fails it. It cannot fail by chance.

2. **`ehrenfest-binomial` is qualified.** The urn has period 2. The claim is now "the
   stationary, time-averaged N_L distribution is binomial". The card explains that the
   distribution at a fixed time does not converge, and that the test's odd sampling interval
   alternates parity. `hop-symmetry` checks the period.
3. **`TA` and `TB` are relabelled** "Temperature of A (Stirling estimate)" and "… of B". The
   card says they are not exact finite-system temperatures, gives the finite-difference form
   for comparison, and calls 0 at $q = 0$ a limiting convention. Known limitations now gives
   measured gaps at the most probable split: 10 % for solids of 10 and 30 oscillators sharing
   40 quanta, 53 % for 5 and 20 sharing 10, and 1 % for 100 and 300 sharing 400.
4. **The verification range is corrected.** The card and the manifest said the claims ran up
   to 2000 oscillators. They now keep two sets of inputs apart:
   - the engine's runs: up to 1000 oscillators, 1000 quanta and 50 balls, within the params'
     limits;
   - the analytic claims' inputs: up to $N_A = 2000$, $N_B = 3000$ and $q = 6000$, which
     evaluate `@simengr/equations`, not the engine.
5. **The power check is renamed the sensitivity check.** It shows the expected separation
   from a reservoir 10 % colder, not a full power calculation. The change is in the test's
   comment, the card, this guide and the plan.

## Part 2: Particle Lab and Piston Lab

The two molecular dynamics engines: soft disks in a box, and the same disks in a cylinder under
a piston. The sign-off covers the same things as part 1. These engines have far more changes
under P3-D10 (20 tests) and two new claims, so the evidence in the plan matters more here.

### Where to read

| What                                    | Particle Lab                                                                                                                                                                                                                                                       | Piston Lab                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| **Model card** (start here)             | [MODEL.md](../engines/particle-lab/MODEL.md)                                                                                                                                                                                                                       | [MODEL.md](../engines/piston-lab/MODEL.md)                         |
| The engine                              | [particle-lab.ts](../engines/particle-lab/src/particle-lab.ts)                                                                                                                                                                                                     | [piston-lab.ts](../engines/piston-lab/src/piston-lab.ts)           |
| Manifest (envelope, ledger, references) | [manifest.ts](../engines/particle-lab/src/manifest.ts)                                                                                                                                                                                                             | [manifest.ts](../engines/piston-lab/src/manifest.ts)               |
| Claim tests                             | [particle-lab.test.ts](../engines/particle-lab/src/particle-lab.test.ts)                                                                                                                                                                                           | [piston-lab.test.ts](../engines/piston-lab/src/piston-lab.test.ts) |
| Theory the claims compare with          | [virial.ts](../packages/equations/src/models/virial.ts), [real-gas.ts](../packages/equations/src/models/real-gas.ts), [stat-mech.ts](../packages/equations/src/models/stat-mech.ts), [maxwell-boltzmann.ts](../packages/equations/src/models/maxwell-boltzmann.ts) | the tests themselves (ideal-gas results)                           |
| Seed sweeps and the P3-D10 evidence     | [plan, step 5](phase-3-plan.md#step-5-the-four-engines-on-contract-v2)                                                                                                                                                                                             | same section                                                       |

To find a claim's test, search the test files for `@claim:particle-lab/<id>` or
`@claim:piston-lab/<id>`.

### A suggested order

1. **Equations.** The WCA and cut Lennard-Jones potentials; velocity Verlet; the thermal wall's
   flux-weighted emission; the two pressure routes (wall impulse, virial); the second virial
   coefficient of the cut potential; the piston's reflection in its own frame, which makes the
   work exact hit by hit; the conducting partition; the demon's door.
2. **Discretisation.** The timestep and how it scales with $d\sqrt m$ and the hottest
   temperature in play: for argon in the box, 0.004 τ at 120 K and below and 0.0025 τ at
   300 K; in the cylinder, 0.0021 τ and 0.0013 τ. Is it small enough for the claims'
   tolerances? `energy-order` is the new check that the error behaves as velocity Verlet's
   should.
3. **Ledgers.** Particle Lab's $E - E_0 = Q$ and Piston Lab's $\Delta(E + E_p) = Q + W$, with
   their bounds, and the one step the cylinder's ledger takes when the partition is removed.
4. **Claims**, against the tables below and the plan's P3-D10 table.
5. **Known limitations** and **references**, as in part 1.

### Claims, measured errors and tolerances

"Fixed seed" and "Worst of 200" are as in part 1; the sweep is the second one, run on both
engines' claim tests at base seeds 1–200. Where a claim's tolerance depends on the run (four
standard errors plus an allowance), its values are given as fractions of that tolerance.

**Particle Lab** (25 claims, all passed at every seed):

| Claim                    | Class        | Fixed seed         | Worst of 200       | Tolerance                      | Headroom |
| ------------------------ | ------------ | ------------------ | ------------------ | ------------------------------ | -------: |
| `energy-conservation`    | Conservation | 1.3e-3 relative    | 3.5e-3 relative    | 5e-3 relative                  |     1.4× |
| `timestep-scaling`       | Conservation | 3.4e-4 relative    | 3.7e-3 relative    | 5e-3 relative                  |     1.4× |
| `periodic-conservation`  | Conservation | 0.029 of tolerance | —                  | 1 (1e-9 momentum, 1e-3 energy) |        — |
| `gravity-energy`         | Conservation | 3.5e-4 relative    | 8.8e-4 relative    | 2e-3 relative                  |     2.3× |
| `lj-energy`              | Conservation | 7.1e-5 of K        | 1.5e-4 of K        | 2e-3 of K                      |      13× |
| `first-law`              | Conservation | 1.6e-3 of Q        | 4.9e-3 of Q        | 1e-2 of Q                      |     2.0× |
| `energy-order`           | Convergence  | 0.021 in the order | 0.072 in the order | 0.1                            |     1.4× |
| `smoothed-impulse`       | Analytic     | pass/fail          | pass               | the bound                      |        — |
| `thermal-walls`          | Exact limit  | 0.0092             | 0.021              | 0.04                           |     1.9× |
| `ideal-gas-pressure`     | Exact limit  | 0.16 of tolerance  | 0.60 of tolerance  | 1                              |     1.7× |
| `pressure-temperature`   | Exact limit  | 0.0005             | 0.0095             | 0.02                           |     2.1× |
| `pressure-area`          | Exact limit  | 0.0033             | 0.0133             | 0.02                           |     1.5× |
| `pressure-mass`          | Exact limit  | 0.0001             | 0.0056             | 0.01                           |     1.8× |
| `second-virial`          | Exact limit  | 0.0055             | 0.0103             | 0.015                          |     1.5× |
| `virial-periodic`        | Exact limit  | 0.0027             | 0.0071             | 0.015                          |     2.1× |
| `kinetic-pressure`       | Exact limit  | 0.0046             | 0.0218             | 0.03                           |     1.4× |
| `barometric`             | Exact limit  | 0.0043 L           | 0.0117 L           | 0.015 L                        |     1.3× |
| `boyle-temperature`      | Exact limit  | 0.0098             | 0.0154             | 0.02                           |     1.3× |
| `diffusion`              | Exact limit  | 0.091 in the ratio | 0.13 in the ratio† | 0.3                            |     2.3× |
| `msd-walls`              | Exact limit  | 0.012 L²           | 0.057 L²†          | 0.08 L²                        |     1.4× |
| `equipartition`          | Statistical  | 0.09 of tolerance  | 0.66 of tolerance  | 1                              |     1.5× |
| `maxwell-boltzmann`      | Statistical  | smallest p 0.11    | smallest p 0.013†  | p > 0.001                      |        — |
| `maxwell-boltzmann-mass` | Statistical  | p 0.48             | p 0.066†           | p > 0.001                      |        — |
| `pressure-routes`        | Routes       | 0.0004             | 0.0062             | 0.01                           |     1.6× |
| `condensation`           | Qualitative  | 0.70 (ratio 4.3)   | 0.89 (ratio 3.4)   | 1 (ratio 3)                    |     1.1× |

† Changed after the first review comments (below): the fixed-seed value is the changed test's,
and the worst is from the new sweeps (diffusion: 50 groups of 12 runs; `msd-walls`: 100 groups
of four; Maxwell–Boltzmann: 400 seeds), not the base seeds 1–200. `periodic-conservation` now
records the larger of its two errors as a fraction of its tolerance; the sweep recorded only
momentum (1.5e-13 at worst).

For `condensation` the claim records 3 over the neighbour ratio, so that larger is worse. The
two Maxwell–Boltzmann claims record $-\log_{10}$ of the Kolmogorov–Smirnov p-value, as part 1's
`reservoir-boltzmann` does; over the sweep p fell below 0.05 in 3 of the first claim's 400 tests
(two starts per seed) and 1 of the second's 200, and below 0.001 in none.

**Piston Lab** (12 claims; every claim's measurement was within its tolerance at every seed, and
one other check failed once, below):

| Claim                 | Class        | Fixed seed            | Worst of 200          | Tolerance           | Headroom |
| --------------------- | ------------ | --------------------- | --------------------- | ------------------- | -------: |
| `insulated-first-law` | Conservation | 1.8e-4 of W           | 2.8e-3 of W           | 5e-3 of W           |     1.8× |
| `first-law`           | Conservation | 4.8e-4 of \|Q\|+\|W\| | 8.0e-3 of \|Q\|+\|W\| | 1e-2 of \|Q\|+\|W\| |     1.3× |
| `energy-order`        | Convergence  | 0.020 in the order    | 0.29 in the order     | 0.3                 |    1.04× |
| `piston-work`         | Analytic     | 5.9e-12 relative      | 1.1e-11 relative      | 1e-9 relative       |      88× |
| `adiabatic`           | Exact limit  | 0.051 in T₂/T₁        | 0.116 in T₂/T₁        | 0.15 (1.9 to 2.2)   |     1.3× |
| `isothermal`          | Exact limit  | 0.032 of the ideal W  | 0.057 of the ideal W  | 0.09 (0.97 to 1.15) |     1.6× |
| `zeroth-law`          | Exact limit  | 0.031                 | 0.090                 | 0.1                 |     1.1× |
| `free-expansion`      | Exact limit  | 0.036 of the gas      | 0.073 of the gas      | 0.08                |    1.09× |
| `mixing`              | Exact limit  | 0.022 of the gas      | 0.076 of the gas      | 0.12                |     1.6× |
| `demon-second-law`    | Exact limit  | pass/fail             | pass                  | the bound           |        — |
| `irreversibility`     | Qualitative  | 0.022 Nk_BT           | 0.095 Nk_BT           | 0.15 Nk_BT          |     1.6× |
| `demon-sorts`         | Qualitative  | 0.43 (ΔT 352 K)       | 0.57 (ΔT 265 K)       | 1 (ΔT 150 K)        |     1.8× |

`adiabatic` and `isothermal` record their distance from the middle of their band (2.05 and
1.06). `demon-sorts` records 150 K over the temperature difference, so that larger is worse.

The one failure was not a claim's own measurement: at base 84, `demon-sorts`'s bound on the
energy ledger (3e-3 of the gas's energy, thermo-explore's) saw 3.3e-3. A probe of 4000 more seeds
puts that at about 1 run in 2,000, so the bound is unchanged.

Four claims came within 10 % of their tolerance, and probes over thousands of seeds followed
(the plan, step 5, has the numbers). Two fail by chance about 3 times in 1,000, more than
P3-D9's 1 in 1,000: Particle Lab's `first-law` (rare hard collisions, as in
`energy-conservation`) and Piston Lab's `mixing` (one run's share spreads by 0.040, so 0.12 is
3.0 sd). Both were thermo-explore's tests, unchanged. The owner agreed on 2026-12-14 to change
both under P3-D10: `first-law`'s tolerance is now 1e-2 of Q, as Piston Lab's `first-law` has,
and `mixing` averages over 150 000 steps instead of 50 000. The tables above show both as
changed: `first-law`'s worst case is the same run's, against the new tolerance, and `mixing`'s
values come from a sweep of the changed test at the same 200 bases. `free-expansion` (about
5e-4) and Piston Lab's `energy-order` (about 2e-4) are within their rates.

### Changed under P3-D10

The plan lists all 20 changed tests with what the sweep found and the estimated failure rate.
Most run longer, average independent runs or measure better, and keep their limits. Look hardest
at the nine changed limits, in bold in the plan's table, since each loosens or tightens a claim,
and at a tenth, Particle Lab's `first-law`, changed after the second sweep. Eight are below; the
other two are `equipartition` (3 → 4 standard errors + 0.005, since a
ten-block error bar is itself noisy) and the zeroth-law ledger check (0.5 % of the heat passed →
1 % of the gas's energy, since the residual wanders over a long run):

- **`energy-conservation` and `timestep-scaling`: 2e-3 → 5e-3.** Velocity Verlet's error does
  not drift, but an unusually hard collision can jump it: over 1000 seeds, 6 and 31 runs passed
  2e-3, the largest 3.0e-3 and 4.5e-3, mostly with large 2 σ disks. Is 5e-3 an honest bound
  for "conserves energy", given that `energy-order` now checks the error's scaling separately?
- **`kinetic-pressure`: 1 % → 3 %.** $Nm\langle v_x^2\rangle/A$ over $Nk_BT/A$ spreads by
  0.85 % per run, and averaging longer helps little (0.45 % at four times the length), since
  walls preserve each particle's $v_x^2$ and only collisions exchange it with $v_y^2$. Is 3 %
  still a meaningful check of the kinetic part, or should the test run longer at 2 %?
- **`barometric`: the comparison changed, and the ratio limit 4.5 → 4.** thermo-explore
  compared with the ideal barometric formula. The disks crowd the floor ($B_2 n \approx 0.07$),
  so the measured mean height sits at 0.352 L against the ideal 0.343 L. The claim now
  compares with the profile from hydrostatic balance with the second virial term, which the
  sweep matches to 0.001 L; the ideal profile is checked to be within 0.015 L of it. With
  $B_2$, the bottom-to-top density ratio is 5.3, not the ideal 5.75. Is the local-density
  profile the right reference?
- **`insulated-first-law`: 2e-3 → 5e-3**, and **`first-law` (thermal walls): 5e-3 → 1e-2,**
  for the same reason as energy conservation. The absolute check `toBeCloseTo(W, 21)` is gone:
  it demanded 5e-22 J, about 1e-3 of the work, which the relative check already covers.
- **Particle Lab's `first-law` (thermal walls): 5e-3 → 1e-2 of Q,** after the second sweep:
  over 4000 seeds 12 runs passed 5e-3, about 3 in 1,000, and none passed 8.6e-3, from the
  same hard collisions as `energy-conservation`. Piston Lab's `mixing` changed too, but keeps
  its limit: it averages three times longer, so 0.12 is 4.7 standard deviations, not 3.0.
- **`piston-work`: 1 % → 1e-9.** Sampling the pressure every step instead of every 20 makes
  the work integral exact up to rounding, so the claim is now an identity: it checks that the
  work tallied from energy equals the work from momentum. Is that still worth stating as an
  independent route, or is it now bookkeeping? **Answered:** bookkeeping; it is now an analytic
  claim (JRJune, 2026-12-14).

### Points that need a physicist's judgment

**Both engines**

- **Two dimensions, argon units.** Everything is 2D, with argon's σ, ε and mass setting the
  scale. Both cards say reference-data claims do not apply, since no real 2D gas has measured
  properties. Do you accept that?
- **The rates are estimates.** Each changed test's failure rate comes from the spread of its
  measurement over 200–1000 seeds, extrapolated to 1 in 1,000 by a normal or exponential tail.
  Some tests average 4–16 independent runs to reach it, which makes them slower (Piston Lab's
  suite takes about a minute). Is the trade right?
- **`energy-order`** (new, both engines): the r.m.s. energy fluctuation over 100 steps at
  $\Delta t$, 200 at $\Delta t/2$ and 400 at $\Delta t/4$: 0.25 τ in Particle Lab's run at
  300 K, 0.13 τ in Piston Lab's (this guide said 0.4 τ until the first review comments).
  Particle Lab takes the median of five replicas' estimates, because a rare hard collision
  throws one replica off; Piston Lab pools 16 replicas' variances, because many short runs see
  no hard collision at all. Are these fair estimators of the order? **Answered for Particle
  Lab:** JRJune accepted the median of five on 2026-12-14, with the duration corrected.

**Particle Lab**

- **The Lennard-Jones cutoff.** The potential is shifted but the force is not, so the force
  jumps by about $0.04\,\varepsilon/d$ at 2.5 d and the energy error is not second order with
  attraction. The card names it as a limitation. Should the engine use a force-shifted
  potential instead? That would change the golden traces. **Answered:** not required before
  release (JRJune, 2026-12-14): the cut defines a documented model, and the B₂ theory uses the
  same potential.
- **The second-virial theory** is the reference for six pressure claims. At the densest setup
  (300 disks in 45 σ) the measured pressure is 2.9 % above it, which the card attributes to
  the third virial term. Is that the right reading?
- **`diffusion`'s +8 %.** The late slope runs about 8 % above the early one, which the test
  attributes to the 2D long-time tail. Is the claim's tolerance (0.3) too loose to say anything
  beyond "linear, not ballistic"? **Answered:** the +8 % was mostly the centre of mass's
  drift; see
  [the changes after the first review comments](#particle-lab-changes-after-the-first-review-comments).
- **`condensation`** is qualitative: three times as many neighbours with attraction as without.
  Is there a quantitative claim worth making instead? **Answered:** it stays qualitative, called
  condensation-like clustering of 150 disks (JRJune, 2026-12-14).

**Piston Lab**

- **Adiabatic compression at 40 m/s.** $T_2/T_1$ averages 2.09, against 2 for a 2D ideal gas,
  and spreads by 0.058 between runs. The card attributes the excess to the disks' own area and
  the finite speed. Is the band 1.9–2.2 right, and is six compressions enough? **Answered:**
  accepted as a finite-speed, finite-area comparison, not a precision ideal-gas result.
- **Isothermal compression** averages six slow and eight fast compressions; the slow
  work sits about 5 % above $Nk_BT\ln 2$. Is the band 0.97–1.15 right? **Answered:** accepted;
  the wording no longer implies exact ideal convergence.
- **The zeroth law** averages $T_L - T_R$ over eight conducting runs, since two gases of 40
  fluctuate slowly and widely. Is the 10 % limit meaningful at that size? **Answered:**
  accepted, with a check that the partition reaches the gases' temperature too.
- **The demon's entropy** uses the ideal-gas entropy of each chamber. The second-law claim holds
  by a wide margin, so the approximation does not decide it. Is that acceptable? **Answered:**
  acceptable as a qualified educational estimate, after the erasure cost was corrected.
- **Removing the partition** steps the first-law ledger by the potential energy of pairs that
  could not interact before. Should that energy be booked as work instead? **Answered:** the
  step could be huge, so the partition now waits until no pair across it interacts; see
  [the changes after the review](#piston-lab-changes-after-the-review-comments).

**References**

- Fourteen entries come from thermo-explore, where their DOIs were checked against Crossref.
  One was added at the second review comments, `alder-wainwright-1970`, and passed that check
  on 2026-12-14. Are `frenkel-smit` and `allen-tildesley` (cited without locators) the right
  textbooks, and is `schroeder` at the right sections for each engine?

### References (part 2)

| Key                     | Source                                                                                                                 | Cited for                                         | Link                                                                       |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------- |
| `alder-wainwright-1959` | B. J. Alder, T. E. Wainwright, "Studies in molecular dynamics. I. General method", _J. Chem. Phys._ 31, 459–466 (1959) | Particle Lab: molecular dynamics                  | [doi:10.1063/1.1730376](https://doi.org/10.1063/1.1730376)                 |
| `verlet-1967`           | L. Verlet, "Computer 'experiments' on classical fluids. I.", _Phys. Rev._ 159, 98–103 (1967)                           | both: the integrator                              | [doi:10.1103/PhysRev.159.98](https://doi.org/10.1103/PhysRev.159.98)       |
| `wca-1971`              | J. D. Weeks, D. Chandler, H. C. Andersen, _J. Chem. Phys._ 54, 5237–5247 (1971)                                        | both: the WCA potential                           | [doi:10.1063/1.1674820](https://doi.org/10.1063/1.1674820)                 |
| `lennard-jones-1924`    | J. E. Lennard-Jones, _Proc. R. Soc. Lond. A_ 106, 463–477 (1924)                                                       | Particle Lab: the Lennard-Jones potential         | [doi:10.1098/rspa.1924.0082](https://doi.org/10.1098/rspa.1924.0082)       |
| `maxwell-1860`          | J. C. Maxwell, "Illustrations of the dynamical theory of gases. Part I.", _Phil. Mag._ 19, 19–32 (1860)                | Particle Lab: the speed distribution              | [doi:10.1080/14786446008642818](https://doi.org/10.1080/14786446008642818) |
| `alder-wainwright-1970` | B. J. Alder, T. E. Wainwright, "Decay of the velocity autocorrelation function", _Phys. Rev. A_ 1, 18–21 (1970)        | Particle Lab: the 2D long-time tail               | [doi:10.1103/PhysRevA.1.18](https://doi.org/10.1103/PhysRevA.1.18)         |
| `einstein-1905`         | A. Einstein, _Ann. Phys._ 322, 549–560 (1905)                                                                          | Particle Lab: diffusion                           | [doi:10.1002/andp.19053220806](https://doi.org/10.1002/andp.19053220806)   |
| `frenkel-smit`          | D. Frenkel, B. Smit, _Understanding Molecular Simulation_, 2nd ed., Academic Press, 2002                               | Particle Lab: cell lists, virial, thermal walls   | book                                                                       |
| `allen-tildesley`       | M. P. Allen, D. J. Tildesley, _Computer Simulation of Liquids_, 2nd ed., Oxford University Press, 2017                 | Particle Lab: molecular dynamics of simple fluids | book                                                                       |
| `joule-1850`            | J. P. Joule, "On the mechanical equivalent of heat", _Phil. Trans. R. Soc. Lond._ 140, 61–82 (1850)                    | Piston Lab: the first law                         | [doi:10.1098/rstl.1850.0004](https://doi.org/10.1098/rstl.1850.0004)       |
| `maxwell-1871`          | J. C. Maxwell, _Theory of Heat_, Longmans, Green, London, 1871                                                         | Piston Lab: the demon                             | book                                                                       |
| `szilard-1929`          | L. Szilard, _Z. Phys._ 53, 840–856 (1929)                                                                              | Piston Lab: the entropy cost of information       | [doi:10.1007/BF01341281](https://doi.org/10.1007/BF01341281)               |
| `landauer-1961`         | R. Landauer, "Irreversibility and heat generation in the computing process", _IBM J. Res. Dev._ 5, 183–191 (1961)      | Piston Lab: the cost of erasure                   | [doi:10.1147/rd.53.0183](https://doi.org/10.1147/rd.53.0183)               |
| `bennett-1982`          | C. H. Bennett, "The thermodynamics of computation — a review", _Int. J. Theor. Phys._ 21, 905–940 (1982)               | Piston Lab: why erasure saves the second law      | [doi:10.1007/BF02084158](https://doi.org/10.1007/BF02084158)               |
| `leff-rex`              | H. S. Leff, A. F. Rex, _Maxwell's Demon 2_, Institute of Physics Publishing, 2003                                      | Piston Lab: the demon's history and exorcism      | book                                                                       |

### Particle Lab: changes after the first review comments

JRJune reviewed Particle Lab on 2026-12-14 (comment on PR #33): six findings, judgments on the
P3-D10 changes, and notes. None changes the engine's code or numbers, or a golden trace. Two
claims' tests changed at the owner's request, with new evidence below; the rest is text.

1. **`diffusion` now measures about the centre of mass.** The random start leaves the gas a
   small net momentum, which a periodic box conserves, so the laboratory-frame `msd` carries a
   ballistic term $|V_\mathrm{cm}|^2 t^2$. The test now subtracts the mean displacement's
   square. Over 600 seeds this moved one run's late/early slope ratio from +7.5 % to
   +1.4 ± 0.9 %: the "+8 % long-time tail" was mostly the drift. A 12-run average spreads by
   0.058, so the unchanged tolerance of 0.3 is 5 sd. The claim is stated for its window, 20 to
   61 τ, and the card and the test say it is not strict asymptotic linearity: in an infinite
   2D fluid the velocity correlations' $1/t$ tail prevents a constant $D$, and the finite
   periodic box cuts it off (wording from the second review comments, below). The `msd` observable is unchanged (changing it would change the golden
   traces); its description now says it includes the drift.
2. **`msd-walls` checks a band at two times.** Four runs are measured at 30 000 and 60 000
   steps (76 and 152 τ), and both averages must lie within 0.08 $L^2$ of $L^2/3$; a frozen gas
   gives 0. Over 400 seeds one run's value averaged 0.331 $L^2$ at 30 000 steps and 0.334 $L^2$
   at 60 000, spreading by 0.034 and 0.031 $L^2$; init's lattice start predicts 0.331 $L^2$.
   A four-run average spreads by 0.019 $L^2$, so 0.08 is more than 4 sd (normal tail: below
   1 in 10,000). At its seeds the claim measures 0.012.
3. **The ledger's order 2 is restricted to WCA disks** in a manifest note (since the second
   comments, the ledger's own `note`) and the card. With
   attraction the force jumps at the cutoff and only the bound of 5e-3 of K applies. The
   contract has no per-mode order, so the declared tolerance itself is unchanged.
4. **`periodic-conservation` records both quantities:** the larger of the momentum error over
   1e-9 and the energy error over 1e-3, against 1. The card's table gives both tolerances.
5. **The stale energy note** in the manifest now gives 5e-3, with the seed evidence.
6. **`energy-order`'s duration is corrected:** 100 steps at 0.0025 τ, so 0.25 τ at 300 K, in
   the test, the plan and this guide (Piston Lab's is 0.13 τ). The steps are unchanged.

From the notes:

- **Maxwell–Boltzmann:** the card calls the KS p-values conservative shape diagnostics.
  They now use the snapshots' mean temperature, not the last snapshot's: over 400 seeds
  the smallest p rose from 0.0075 to 0.013, and none fell below 0.01 (one did before).
- **Hot-left start:** the test now checks before relaxation that the left half is at least
  1.5 times as hot as the right (three times by construction). A KS test cannot reject that
  start: a mixture of 1.5 T and 0.5 T halves is too close to one Maxwellian for 300 speeds
  (median p 0.04 over 400 seeds). The ratio was 2.98 ± 0.32, smallest 2.15.
- **Start-to-end energy claims:** their statements now say start to end. A sweep of 600 seeds
  also recorded the largest excursion. Recording it instead would have failed
  `energy-conservation` once (5.1e-3 at its worst moment, 4.9e-3 at its end); gravity's and
  attraction's excursions stayed within 2e-3 (1.9e-3 and 5.1e-4 of K). **Decided:** JRJune
  concurred on 2026-12-14 that the claims stay start to end.
- **The initial net momentum** stays: JRJune decided on 2026-12-14 not to remove it in the
  engine, so `msd` stays in the laboratory frame and the `diffusion` claim corrects for it.
- **`condensation`** is called condensation-like clustering of 150 disks.
- **Rates** are called engineering estimates and P3-D9 gates in the card, not demonstrated
  bounds.

**Accepted under P3-D10 (2026-12-14):** the 5e-3 energy and timestep bounds; `first-law`'s
1e-2 of Q; the smoothed wall impulse as the principal pressure estimator; the 3 % kinetic
pressure; four standard errors + 0.005 for equipartition; the second-virial barometric profile;
four thermal-wall replicas; the longer Boyle run; ten-snapshot condensation averaging; and the
median-of-five `energy-order` estimator, with its duration corrected. The 12-run diffusion
average was judged insufficient alone, hence point 1. A force-shifted attractive potential is
not required before release.

### Particle Lab: second review comments

JRJune reviewed the changes above on 2026-12-14 (comment on PR #39). That review re-checked
the claims whose tests changed after the first comments (`diffusion`, `msd-walls`,
`maxwell-boltzmann` and `maxwell-boltzmann-mass`), so they need no further review before the
sign-off. It asked for two things:

1. **The diffusion text** no longer presents the infinite-system $\ln t$ growth as the finite
   simulation's behaviour. The card uses the recommended wording: the
   centre-of-mass-corrected MSD is approximately linear over the tested window; in the infinite
   2D fluid the long-time correlations prevent a strictly constant asymptotic $D$, and a
   finite periodic box cuts this off and introduces finite-size dependence. The test's comment
   says the same. A new reference supports it: `alder-wainwright-1970`, B. J. Alder and
   T. E. Wainwright, "Decay of the velocity autocorrelation function", _Phys. Rev. A_ 1, 18–21
   (1970), [doi:10.1103/PhysRevA.1.18](https://doi.org/10.1103/PhysRevA.1.18). It is marked
   `needsChecking` until `pnpm check:references` checks it against Crossref.
2. **The ledger's order 2 stays unconditional** in the manifest, as a recorded limitation,
   provided the qualifying note is shown with the ledger. The gallery's datasheet now says,
   under the ledgers table, that the tolerances hold within the verified envelope and that its
   notes qualify them, with a link. Hosts read the manifest itself, so JRJune also accepted
   (2026-12-14) an optional `note` on a ledger, added to contract v2 in a follow-up (ADR 0011,
   amendment after the physics review). Particle Lab's qualification is now its energy
   ledger's note, and the gallery shows it in the ledger's row.

### Piston Lab: changes after the review comments

JRJune reviewed Piston Lab on 2026-12-14 (comment on PR #33): six findings, judgments on the
P3-D10 changes, and notes. One finding changed the engine; the golden traces still reproduce
bit for bit.

1. **Removing the partition no longer injects energy.** The partition reflects particle
   centres, so two disks can sit almost on top of each other across it; switching their
   repulsion on at once added an energy that was neither heat nor work. Measured over 200
   seeds, it was not "a few $k_BT$" as the card said: in the mixing preset after 4000 steps, 12
   removals jumped the energy by up to 690 times the gas's energy, and in dense cylinders (200
   disks under a piston at 30 σ) more than a quarter did, by far more. Of the options the
   review gave, the engine now prevents interacting pairs at removal: `removePartition` opens
   the partition at once if no pair across it is within the force cutoff (identical to the old
   behaviour), and otherwise at the end of the first step at which none is. 27 to 35 % of
   removals in dense cylinders waited, for at most 1441 steps (about 2 τ); afterwards the
   ledger was within $1.2 \times 10^{-3}$ of E. A new test removes the partition with such a
   pair present and checks the ledger through it. None of the golden traces' removals met such
   a pair, so they are unchanged. This changes the engine's numbers in the runs that would have
   jumped, so `free-expansion` and `mixing` are flagged for review again.
2. **`Sdemon` is the full-bit erasure cost.** Its label, description and the card now say it
   erases each record as an independent, maximally uncertain bit, an upper bound on the least
   cost. The records' Shannon entropy was measured with an instrumented copy of the engine (100
   seeds of the demon claim): a record is fast 57 % of the time, carrying 0.985 bits on average
   (smallest 0.928), and blocks of up to four records agree within 1 %, so correlations are
   small. The gas loses 3.6 to 7.3 times less entropy than that, so the claim holds at the
   least cost too. The key `Sdemon` is unchanged, as the golden traces record it.
3. **The timestep envelope was tested, not narrowed.** Over 30 seeds of 200 disks compressed
   from 100 σ: to 30 σ at 300 m/s from 100 K (8 times hotter, a piston with $mu^2/k_B$ of
   430 K) and to 20 σ (13 times), the energy error stayed within $2.1 \times 10^{-3}$ of $W$,
   as in the claims' own compression ($2.5 \times 10^{-3}$). It grows with the run's length
   instead: a compression at 10 m/s lasting 1.4 million steps reached $5.7 \times 10^{-3}$ of
   $W$. The card and the manifest now say so, rather than that the step has room for the
   heating.
4. **`piston-work` is an analytic claim,** an identity that checks the bookkeeping. Piston
   Lab now names independent routes as a class that does not apply, with the reason; the gas's
   pressure routes are Particle Lab's `pressure-routes`.
5. **`mixing` checks both species.** It measures the larger of gas A's and gas B's share of the
   left half, against the unchanged 0.12. Over 119 seeds each share's deviation from ½ spreads by
   0.027 (gas A) and 0.026 (gas B), and the larger reached 0.071, so 0.12 is over 4 spreads away
   for each. The masses stay equal (the gases are told
   apart by colour); the card says so, and that the preset makes B helium.
6. **The ledger declares its scales** in its `note` (ADR 0011's amendment): the bound of
   $2 \times 10^{-3}$ of E holds for runs of thousands of steps; long runs with thermal
   surfaces wander, and the claims over them allow $10^{-2}$ of E, $5 \times 10^{-3}$ of the
   work or $10^{-2}$ of $|Q| + |W|$. Removal now keeps the ledger closed (point 1).

From the notes:

- **`zeroth-law`** also checks that the partition's temperature, averaged over the eight runs,
  matches the gases'. One run's time-averaged $T_p$ sits 1.2 % above the gases' mean, spreading by
  3.7 % (81 seeds, skewed upwards); the eight-run average spreads by 1.3 %, and the test allows
  6 %. The tolerance is new, so the review may want to check it.
- **The piston's last step** is documented: it moves at the average velocity that lands it on
  the target, not at $u$ and then stopping.
- **Isothermal wording:** the quasistatic work of WCA disks stays a few per cent above
  $Nk_BT \ln 2$; the claim's statement and the test say so.
- **"T times A"** is written out in the adiabatic claim and the card.
- **`Qpart`** is described as what it records: energy taken from the left gas, which includes
  energy stored in the partition during a transient.
- **The ideal-gas entropy** is called an educational estimate; the rates, engineering
  estimates and gates.

**Accepted under P3-D10 (2026-12-14):** the insulated first law's 5e-3 of W and the thermal
first law's 1e-2 of $|Q| + |W|$; the pooled 16-replica `energy-order` estimator (its small
headroom, 1.04×, to be watched in the nightly runs); the 1e-9 `piston-work` check, now
reclassified; six adiabatic compressions and the 1.9–2.2 band; six slow and eight fast
isothermal compressions and the 0.97–1.15 band; eight conducting runs for the zeroth law; the
150 000-step `mixing` average, now checking both species. `free-expansion`'s tolerance was
acceptable only once the removal energy was accounted for, which point 1 does.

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
