# Quanta Exchange: model card

`@simengr/quanta-exchange` 0.1.0 · engine contract 2 · physics review: **pending** (JRJune,
P3-D12)

Quanta Exchange is entropy as counting. Two Einstein solids share a fixed number of energy
quanta, which hop at random from oscillator to oscillator. Every arrangement of the quanta is
equally likely in the long run, so the split between the solids drifts to the one with the
most arrangements and fluctuates about it: that is where the two temperatures are equal. The
Ehrenfest urn tells the same story with balls. Everything the engine reports can be counted
exactly, and the claims compare the random dynamics with those counts.

The manifest ([`src/manifest.ts`](src/manifest.ts)) declares every observable, the inputs, the
snapshot layout, the envelope, the measured cost and the references. This card explains them.

## Equations

**Einstein solids.** A solid of $N$ quantum oscillators holding $q$ identical quanta of size
$\varepsilon$ has energy $q\varepsilon$ (above its ground state) and

$$\Omega(N, q) = \binom{q + N - 1}{q}$$

microstates. Solids A and B sharing $q$ quanta, $q_A$ in A, have
$\Omega_A(q_A)\,\Omega_B(q - q_A)$ microstates, and the entropy is
$S = k_B \ln(\Omega_A \Omega_B)$. If every microstate of the whole is equally likely, the
macrostate $q_A$ has the probability

$$P(q_A) = \frac{\Omega(N_A, q_A)\,\Omega(N_B, q - q_A)}{\Omega(N_A + N_B, q)}$$

and the most probable $q_A$ is where $\partial \ln\Omega_A/\partial q_A = \partial \ln \Omega_B / \partial q_B$:
equal temperatures. For a large solid Stirling's approximation gives
$k_BT/\varepsilon = 1/\ln(1 + N/q)$, which the engine reports as `TA` and `TB`.

**A small solid and a reservoir.** For $N_A \ll N_B$, $P(q_A)$ tends to the Boltzmann
distribution $g(q_A)\,x^{q_A}(1 - x)^{N_A}$, with $g(q_A) = \Omega(N_A, q_A)$ and the reservoir's
Boltzmann factor $x = e^{-\varepsilon/k_BT} = q_B/(q_B + N_B)$.

**The Ehrenfest urn.** $N$ balls in two urns; each step one ball, chosen at random, changes
urn. In the long run each of the $2^N$ assignments is equally likely, so $N_L$, the balls on
the left, is binomial: $P(N_L) = \binom{N}{N_L}/2^N$. From all on the left, the mean decays as
$\langle N_L \rangle_t = N/2 + (N/2)(1 - 2/N)^t$ (Kac 1947).

## Discretisation

- **One step is one hop attempt.** It picks an oscillator uniformly from all $N_A + N_B$. If
  that oscillator holds a quantum, one quantum moves to an oscillator picked uniformly: from
  both solids when they touch, from the same solid when they are separated. A pick of an empty
  oscillator moves nothing. The hop $i \to j$ and its reverse are equally likely, so the
  dynamics is symmetric and the uniform distribution over microstates is stationary.
- **Urn mode:** each step moves one ball, chosen uniformly, to the other urn.
- `t` counts steps, and the manifest's `timeUnit` says so: hop attempts, not seconds.
- **Exact counts.** ln Ω comes from log-factorials (`@simengr/equations`), and the
  equilibrium distribution of $q_A$ from the multiplicities, computed once at `init`.
- **Random numbers:** xoshiro128\*\* from `@simengr/kernel`. `init` scatters the quanta over each
  solid with every arrangement equally likely (Floyd's algorithm on stars and bars).

## Units

Quanta, oscillators, balls, $\ln\Omega$ and the share in A are pure numbers. The entropy `S` is
in J/K and the temperatures `TA` and `TB` in K, from the size of one quantum, `eps`, in J (the
param's display unit is eV). `pNow` is a probability. `t` counts hop attempts: it shares an id
with the registry's time but not its meaning, and the manifest says so with
`keyIsQuantity: false`.

## Assumptions

- **Einstein solids:** independent quantum oscillators, all of one frequency, so every quantum
  has the same size.
- **Weak coupling:** the solids exchange quanta but no interaction energy.
- **The fundamental assumption is built in:** symmetric hops make every microstate equally
  likely in the long run. The claims test the consequences, not the assumption itself.
- **The temperatures are Stirling's,** exact only for large solids (see the envelope).
- **The dynamics is fictitious.** Hop attempts are a sampling clock, not physical time.

## Inputs and envelope

| Input     | Mirrors param | Range           | What it does                                                              |
| --------- | ------------- | --------------- | ------------------------------------------------------------------------- |
| `contact` | `contact`     | 0 or 1          | 1 lets quanta hop between the solids; 0 keeps each solid's quanta its own |
| `eps`     | `eps`         | 0.001 to 0.1 eV | The size of a quantum: sets the temperature scale, nothing else           |

`contact` is either/or. A value between 0 and 1 rounds to the nearer, as clamping the param
does. Neither input changes the timestep, and applying them twice changes nothing. In urn mode
neither has any effect.

**Envelope: no ranges.** Every count is exact for any size in range. The claims ran with solids
of 1 to 2000 oscillators, up to 6000 quanta, and urns of 10 and 50 balls. The notes say what
the envelope cannot bound: how long equilibrium takes, which grows with the system, and how
far Stirling's temperatures are from exact for small solids. The engine has no `diagnostics`:
nothing it does can leave a verified range.

## Ledgers

**None declared.** The conserved total is the number of quanta, $q_A + q_B = q$, and the
engine computes $q_B$ as $q - q_A$, so a ledger would close by construction. The
`quanta-conservation` claim checks the oscillators themselves instead: their quanta add up to
$q$, A's to $q_A$, and none is negative.

## Presets

| Preset           | What it shows                                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------------- |
| `two-solids`     | The default: 40 and 40 oscillators, all 80 quanta in A; ln Ω climbs to its peak                     |
| `few-quanta`     | 4 quanta between the same solids: the split fluctuates wildly                                       |
| `unequal-solids` | 300 against 1000 oscillators, 2000 quanta: A settles near 300/1300 of them, at the same temperature |
| `reservoir`      | One oscillator against 1000: its energy follows the Boltzmann distribution                          |
| `ehrenfest-urn`  | 100 balls, all on the left: the left urn empties towards 50 and hovers there                        |

## Claims

Each claim is a test tagged `@claim:quanta-exchange/<id>`. Its measured error and tolerance go
to `verification/verification.json`, which ships in the package. A statistical claim is
designed to fail by chance at the rate in the last column (P3-D9).

| Class        | Claim                 | Statement                                                                                    | Tolerance               | Fails by chance |
| ------------ | --------------------- | -------------------------------------------------------------------------------------------- | ----------------------- | --------------- |
| Conservation | `quanta-conservation` | Hops conserve quanta: the oscillators' add up to q, A's to q_A, none negative                | exact                   | never           |
| Conservation | `separated-solids`    | Separated solids keep their own quanta                                                       | exact                   | never           |
| Analytic     | `boltzmann-entropy`   | S = k_B ln Ω, ln Ω adds over the parts, and ln Ω_A is the exact count                        | 5e-10 in ln Ω           | never           |
| Analytic     | `equal-temperatures`  | The most probable split has equal Stirling temperatures                                      | 3 %; 0.3 % at thousands | never           |
| Analytic     | `fluctuation-scaling` | The relative width of P(q_A) shrinks as 1/√N: tenfold from N = 10 to 1000                    | 0.5 in the ratio        | never           |
| Statistical  | `equal-likelihood`    | Every microstate is equally likely: the q_A histogram of a small pair matches exact counting | 10σ + 1e-4 per bin      | 1 in 1,000      |
| Statistical  | `second-law`          | From all in A, ln Ω climbs to its maximum and stays within fluctuations of it                | deficit < 15            | 1 in 1,000      |
| Statistical  | `reservoir-boltzmann` | One or three oscillators against 1000 pass χ² against Boltzmann and against exact counting   | p > 0.001 each          | 1 in 500        |
| Exact limit  | `ehrenfest-mean`      | The urn's mean over 400 runs decays as (N/2)(1 − 2/N)^t                                      | 0.9 balls (5σ)          | 1 in 1,000      |
| Exact limit  | `ehrenfest-binomial`  | The urn's long-run N_L is binomial                                                           | 0.01 in P(N_L)          | 1 in 1,000      |

**Changed under P3-D10.** In thermo-explore, `reservoir-boltzmann` took one sample of $q_A$ per
$M = N_A + N_B$ hop attempts, 20 000 of them, as if independent. They are not: successive
samples are correlated, 0.80 at that spacing, and the integrated autocorrelation time is about
5.7 M. χ² assumes independence, so the test rejected the right answer at 116 and 92 of 200
seeds. It now takes one sample per 30 M (correlation 0.01), 2000 of them, which carry as much
information as the 20 000 did. Over 200 seeds its p-values are uniform, as they must be for a
calibrated test. Its check that a reservoir 10 % colder is rejected now uses the expected
histogram, since with independent samples a random one of 2000 does not always reject it. It
still passes at its original seed, 11. The evidence is in the
[plan, step 5](../../docs/phase-3-plan.md#step-5-the-four-engines-on-contract-v2). Its failure
rate is two tests at α = 0.001 that nearly always agree, so at most 1 in 500 per test. Measured
at 1,000 seeds, each test failed once, both references together, and its p-values are uniform:
about 1.1 in 1,000 per test, and so about 2 in 1,000 for the claim's two tests together
([calibration](../../docs/spikes/phase3-quanta-exchange-calibration.md)).

**How often the others fail.** Each is designed to fail by chance in at most 1 run in 1,000
(P3-D9). That is a design rate, and these are its grounds.

- **The sweeps pass the gate but bound nothing tighter.** In the step 0 sweep none of the
  other 11 tests failed at any of 200 random base seeds, and the step 5 sweep found the same.
  That passes P3-D9's gate, but no failure in 400 runs bounds a rate only below 0.75 %
  (95 % confidence).
- **The calibration.** The basis is a separate measurement of every comparison the claims make,
  at 1,000 seeds: its scatter, and how many standard deviations its tolerance is
  ([calibration](../../docs/spikes/phase3-quanta-exchange-calibration.md)). A normal fit, and a
  more cautious exponential fit to the tail nearest the bound, give each claim's chance of
  failing.
- **Multiple comparisons.** A claim fails if any of its comparisons fails, so its rate is at
  most their sum.

| Claim                | Comparisons | Binding comparison      | Tolerance in sd | Rate, normal | Rate, exp. tail |
| -------------------- | ----------: | ----------------------- | --------------: | ------------ | --------------- |
| `equal-likelihood`   |           7 | P(q_A = 6)              |             5.2 | 5e-7         | 6e-5            |
| `second-law`         |           1 | largest of 200 deficits |             8.8 | 1e-18        | 7e-6            |
| `ehrenfest-mean`     |           3 | mean N_L at t = 120     |             5.2 | 2e-7         | 5e-6            |
| `ehrenfest-binomial` |          11 | P(N_L = 3)              |             8.2 | 5e-16        | 2e-8            |

By both fits, every claim is well within 1 in 1,000. The tolerances are thermo-explore's, and
the calibration only measures what they mean. Two of them are explained in more detail:

- `equal-likelihood`'s "10σ + 1e-4" is about 5 standard deviations, since samples 5 steps
  apart are correlated and the error is about twice the binomial σ.
- `second-law`'s deficit of 15 has an analytic check. Near equilibrium a deficit is $z^2/2$ for
  a normal $z$, so 200 checks exceed 15 in at most 8.6e-6 of runs.

The fits extrapolate from 1,000 seeds: a failure mode rarer than about 1 in 1,000 runs would
escape them both. The nightly random-seed runs (P3-D8) watch for one.

**Independent routes:** `boltzmann-entropy` computes ln Ω two ways, from log-factorials and from
exact big-integer counts, and `equal-likelihood` compares the dynamics with exact counting.
**Reference-data claims do not apply:** the engine claims no property of a real solid; the
quantum's size is whatever the host sets.

The tests also keep their thermo-explore tags (`@concept:entropy-as-counting`,
`@concept:entropy-and-irreversibility`, `@concept:boltzmann-distribution`, `@eq:…`), so its
Verified panels count them as before.

## Cost

Measured on an Intel Xeon 2.10 GHz cloud VM (4 vCPUs), Linux 6.18, Node 22.23.5, in step 0:
**52–55 ns per hop attempt** between solids and **41–42 ns per draw** in the urn, whatever the
size. `observe` and `snapshot` each take under 0.3 µs. The equilibrium distribution is
computed once, at `init`.

## Known limitations

- **Stirling temperatures.** `TA` and `TB` are the large-solid formula. For tens of
  oscillators, or a solid with few quanta, they are a rough guide; at zero quanta they are
  reported as 0.
- **One quantum size for both solids.** Solids of different stiffness, with different quanta,
  need a model change.
- **Equilibration takes time.** The engine reports no correlation time; a host averaging over
  time should allow many times $N_A + N_B$ hop attempts per independent sample, as the
  reservoir claim does.

## References

From the shared bibliography ([`bibliography/references.ts`](../../bibliography/references.ts)):

- **schroeder** (§§2.2–2.4, 3.1 and 6.1): the Einstein solid, interacting solids and the most
  probable macrostate, temperature from ∂S/∂U, and the Boltzmann factor.
- **moore-schroeder-1997**: Einstein solids exchanging energy, counted exactly and simulated.
- **einstein-1907**: the Einstein model of a solid.
- **boltzmann-1877**: S = k ln Ω, and the equal likelihood of microstates.
- **kac-1947**: the Ehrenfest urn, its binomial equilibrium and the decay of its mean.

## Physics review

Not yet reviewed. JRJune reviews Monte Carlo and Quanta Exchange as they land (P3-D12), with
the [review guide](../../docs/phase3-physics-review.md), and step 10 records the sign-off here:
the date, the version reviewed and any notes.
