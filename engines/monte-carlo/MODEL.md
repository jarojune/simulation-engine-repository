# Monte Carlo: model card

`@simengr/monte-carlo` 0.1.2 · engine contract 2 · physics review: **approved with notes**
(JRJune, 2026-12-14, version 0.1.0)

Monte Carlo samples spins on a square lattice at a fixed temperature, by the Metropolis
algorithm. Coupled to their neighbours, the spins are the two-dimensional Ising model, which
orders below a critical temperature. Uncoupled, they are the ideal two-state paramagnet. Both
have exact results to compare with: Onsager's and Yang's for the Ising model, the tanh law for
the paramagnet, and complete enumeration for a 4 × 4 lattice.

The manifest ([`src/manifest.ts`](src/manifest.ts)) declares every observable, the inputs, the
snapshot layout, the verified envelope, the measured cost and the references. This card
explains them.

## Equations

$N = L^2$ spins $s_i = \pm 1$ on an $L \times L$ square lattice with periodic boundaries have
the energy

$$E = -J \sum_{\langle ij \rangle} s_i s_j - h \sum_i s_i$$

where $\langle ij \rangle$ runs over the $2N$ nearest-neighbour pairs. $J = 1$ (in units of
the energy scale $\varepsilon$, see [Units](#units)) is the ferromagnetic Ising model (param
`model` = 1); $J = 0$ is the ideal paramagnet (`model` = 0).
$h = \mu B$ is the field term. At temperature $T$ each configuration has the Boltzmann
probability $e^{-E/k_BT}/Z$, and the engine's averages estimate canonical averages.

**Metropolis.** A step picks a spin at random and proposes to flip it. The flip changes the
energy by $\Delta E = 2 s_i \big(J \sum_{j \in \text{nbrs}(i)} s_j + h\big)$ and is accepted
with probability $\min(1, e^{-\Delta E/k_BT})$. The reverse move is proposed equally often,
so detailed balance holds, $\pi(a) P(a \to b) = \pi(b) P(b \to a)$, and the chain's stationary
distribution is the Boltzmann distribution (Metropolis et al. 1953).

**Exact results the claims compare with**, all in the equations package:

- **Paramagnet:** $\langle m \rangle = \tanh(h/k_BT)$ and $\langle e \rangle = -h \tanh(h/k_BT)$
  per spin.
- **Ising, infinite lattice, zero field:** the critical temperature
  $k_BT_c/J = 2/\ln(1 + \sqrt 2) \approx 2.269$ and the energy per spin (Onsager 1944); the
  spontaneous magnetisation $m = (1 - \sinh^{-4}(2J/k_BT))^{1/8}$ below $T_c$ (Yang 1952).
- **Ising, 4 × 4:** the averages from the density of states $g(E, M)$, enumerated over all
  $2^{16}$ configurations.

The observables `m2` and `e2` let a host form the fluctuation formulas. The heat capacity is
$C/(Nk_B) = N(\langle e^2 \rangle - \langle e \rangle^2)/(k_BT)^2$.

**Two susceptibilities.** The linear-response susceptibility per spin of a finite system is
$\chi = N(\langle m^2 \rangle - \langle m \rangle^2)/k_BT$, the response of $\langle m \rangle$
to the field. The claims use instead the **modified (absolute-magnetisation) susceptibility**

$$\chi' = N(\langle m^2 \rangle - \langle |m| \rangle^2)/k_BT.$$

They differ in zero field on a finite lattice. Below $T_c$ the sign of $m$ wanders, so over a
long run $\langle m \rangle \to 0$ and $\chi \to N\langle m^2 \rangle/k_BT$, which grows with
the lattice and does not peak at the transition. $\chi'$ measures the fluctuations of $|m|$
about its mean, the spontaneous magnetisation, and peaks near $T_c$, so it is the estimator for
locating a finite lattice's transition (Newman and Barkema, §3.4). It is not the response to
a field, and not $\chi$ at any lattice size: above $T_c$, where $m$ is close to Gaussian about
zero, $\langle |m| \rangle^2 \approx (2/\pi)\langle m^2 \rangle$, so $\chi' \approx
(1 - 2/\pi)\chi \approx 0.36\chi$. A host that wants the response to a field, for instance with
$h \ne 0$, forms $\chi$ from `m`.

## Discretisation

- **One step is one sweep:** $N$ attempted flips, each at a site drawn uniformly (random
  sequential updating, not a checkerboard). `t` counts sweeps, and the manifest's `timeUnit`
  says so.
- **Acceptance table.** The ten possible acceptance probabilities (spin up or down, neighbour
  sum −4 to 4) are computed once per change of $T$, $h$ or $J$.
- **Running totals.** $E$ and $M$ are updated with each accepted flip. $M$ is an integer and
  exact. $E$ carries the rounding of its flip-by-flip sum when $h$ is not a short binary
  fraction; the `running-totals` claim bounds it. A change of $h$ or $J$ recounts $E$ from the
  spins, which is exact; a change of $T$ alone does not touch $E$.
- **Random numbers:** xoshiro128\*\* from `@simengr/kernel`, seeded through `init`. Each
  attempted flip draws one number for the site, and one more when the flip raises the energy.

## Units

Everything is in **reduced units**. Energies, $h$ and $k_BT$ are in units of one simulation
energy scale, $\varepsilon$, which the model leaves unspecified. In the Ising model the
coupling is that scale, $J = \varepsilon$, so its results read as the usual $k_BT/J$ and $h/J$.
In the paramagnet $J = 0$, and $\varepsilon$ is only the unit in which $h$ and $k_BT$ are
given; nothing in that model sets it. So every observable is a pure number: magnetisation per
spin from −1 to 1, energy per spin in units of $\varepsilon$, fractions, and `t` in sweeps.

Two keys share an id with a registry quantity without meaning it, and the manifest says so
with `keyIsQuantity: false`: `m` is magnetisation per spin, not the particle mass, and `t`
counts sweeps, not seconds.

## Assumptions

- **Classical Ising spins:** each is ±1, with no quantum dynamics.
- **Nearest neighbours on a square lattice,** with one coupling $J \ge 0$ for all of them, and
  a uniform field.
- **Periodic boundaries:** the lattice is a torus, so there are no edges.
- **The canonical ensemble:** the lattice exchanges energy with a heat bath at $T$. Nothing is
  conserved but the number of spins.
- **The dynamics is fictitious.** Metropolis sweeps sample equilibrium; they do not model how
  a real magnet evolves in time. Only equilibrium averages carry claims.

## Inputs and envelope

| Input | Mirrors param | Range    | What it does                                                     |
| ----- | ------------- | -------- | ---------------------------------------------------------------- |
| `kT`  | `kT`          | 0.1 to 8 | The temperature. Changes the acceptance table; the spins stay.   |
| `h`   | `h`           | −2 to 2  | The field. Changes the acceptance table and recounts the energy. |

`model` stays a param: it switches $J$ between 0 and 1, which is a choice of system rather
than a knob. `L` and `start` re-initialise.

**Starts.** `start` = 0, _Random_, sets each spin up or down with probability ½: the
equilibrium state at $k_BT \to \infty$, for any $J$ and $h$. `start` = 1, _All up (ordered)_,
sets every spin up. That is a ground state when $h \ge 0$: the only one when $h > 0$, and one
of two, with all down, when $h = 0$. When $h < 0$ the ground state is all down, and all up is
the ordered state of highest field energy: for the Ising model a metastable state at low
temperature, for the paramagnet the state of maximum energy.

Applying the inputs already in effect changes nothing, so a host may call `applyInputs` before
every step (ADR 0011, phase 3). In thermo-explore, re-applying them recounted the energy and
moved its last bits.

**Envelope:** $k_BT \ge 0.5\,\varepsilon$, for the param and the input, in both models.
Metropolis sampling is correct at any temperature; the bound is about reaching equilibrium,
and its reason is the interacting Ising model ($J = \varepsilon$). Below it almost no flip
against a neighbour is accepted ($e^{-8J/k_BT} < 10^{-6}$), so a lattice that starts random
can stay in domains longer than any run, and its averages are not equilibrium averages.

How far off they are depends on the start and the observable. From all up with $h \ge 0$ the
lattice starts in a ground state and stays near it, so its averages are close to equilibrium
even below the bound. From a random start, $\langle |m| \rangle$ can be far from its equilibrium
value (two stripes give about zero), and $\langle e \rangle$ is raised by the energy of the
domain walls, about $2J$ per spin on a wall. The paramagnet has no neighbours to be trapped by:
for it the bound only marks where its claims ran. The claims ran at $k_BT$ from 0.5 to 4, and
detailed balance from 0.2 to 6. `diagnostics` reports `out-of-envelope` below 0.5. The
envelope's notes say what it cannot bound: how many sweeps equilibrium takes.

## Ledgers

**None.** The canonical ensemble exchanges energy with the bath, so no total is conserved. The
`running-totals` claim checks the bookkeeping instead: after 200 sweeps in a field, the running
$E$ and $M$ equal a fresh count.

The conformance suite requires a param changed in place and back to leave the run bit for bit
as it was. For `h` and `model` it allows $10^{-12}$ relative instead (`recounts`): the recount
of $E$ after the change is exact, while the running total it replaces carries the rounding of
its sum. The spins, and every other observable, stay bit-identical. Making the running total
exact would change the golden traces, which must stay bit for bit as recorded.

## Presets

| Preset          | What it shows                                                                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `ising`         | The default: 64² coupled spins at $k_BT = 2J$ from a random start; domains grow until one wins                                    |
| `near-critical` | From all up (ordered; a ground state, $h = 0$) at $k_BT = 2.27J$, just above $T_c$: the order dissolves into domains of all sizes |
| `hot`           | At $k_BT = 4J$ the spins stay disordered                                                                                          |
| `paramagnet`    | Independent spins ($J = 0$) in a field $h = \varepsilon$ at $k_BT = 2\varepsilon$: $\langle m \rangle = \tanh 0.5 \approx 0.46$   |

## Claims

Each claim is a test tagged `@claim:monte-carlo/<id>`. Its measured error and tolerance go to
`verification/verification.json`, which ships in the package. A statistical claim is designed
to fail by chance in at most 1 run in 1,000 (P3-D9).

| Class        | Claim                       | Statement                                                                                  | Tolerance            | Fails by chance |
| ------------ | --------------------------- | ------------------------------------------------------------------------------------------ | -------------------- | --------------- |
| Analytic     | `detailed-balance`          | Every single-spin move satisfies π(a)P(a→b) = π(b)P(b→a), for any J, $k_BT$ and h          | 1e-12 relative       | never           |
| Conservation | `running-totals`            | After 200 sweeps in a field, the running E and M equal a fresh count                       | 5e-10 J; M exact     | never           |
| Statistical  | `exact-4x4`                 | A 4 × 4 lattice samples the exact ⟨e⟩, ⟨\|m\|⟩ and C at three temperatures, one in a field | 0.015, 0.01 and 10 % | 1 in 1,000      |
| Exact limit  | `paramagnet`                | Independent spins reach ⟨m⟩ = tanh(h/$k_BT$) and ⟨e⟩ = −h tanh(h/$k_BT$)                   | 0.01                 | 1 in 1,000      |
| Exact limit  | `spontaneous-magnetisation` | Well below $T_c$, a 32² lattice's ⟨\|m\|⟩ matches Yang's result                            | 0.02                 | 1 in 1,000      |
| Exact limit  | `onsager-energy`            | Away from $T_c$, the energy per spin follows Onsager's curve                               | 0.02 J               | 1 in 1,000      |
| Exact limit  | `critical-temperature`      | ⟨\|m\|⟩ collapses near $T_c$: it first drops below 0.5 within 0.15 J/$k_B$ of $T_c$        | 0.15 J/$k_B$         | 1 in 1,000      |
| Exact limit  | `critical-peaks`            | The modified susceptibility χ′ and the heat capacity peak within 0.2 J/$k_B$ of $T_c$      | 0.2 J/$k_B$          | 1 in 1,000      |

**How often they fail.** Each statistical claim is designed to fail by chance in at most 1
run in 1,000 (P3-D9). That is a design rate, and these are its grounds.

- **The sweeps pass the gate but bound nothing tighter.** In the step 0 sweep none of the 11
  tests failed at any of 200 random base seeds, and the step 5 sweep found the same
  ([plan, step 5](../../docs/phase-3-plan.md#step-5-the-four-engines-on-contract-v2)). That
  passes P3-D9's gate. But no failure in 400 runs bounds a rate only below 0.75 %
  (95 % confidence), not below 1 in 1,000.
- **The calibration.** The basis is a separate measurement of every comparison the claims make,
  at 1,000 seeds: its scatter, and how many standard deviations its tolerance is
  ([calibration](../../docs/spikes/phase3-monte-carlo-calibration.md)). A normal fit to the
  scatter, and a more cautious exponential fit to the tail nearest the bound, give each claim's
  chance of failing.
- **Multiple comparisons.** A claim fails if any of its comparisons fails, so its rate is at
  most their sum. One comparison dominates each sum.

| Claim                       | Comparisons | Binding comparison     | Tolerance in sd | Rate, normal | Rate, exp. tail |
| --------------------------- | ----------: | ---------------------- | --------------: | ------------ | --------------- |
| `exact-4x4`                 |           9 | ⟨e⟩ at 3.5, h = 0.4    |             3.9 | 9e-5         | 6e-4            |
| `paramagnet`                |           6 | ⟨m⟩ at 4, h = 0.3      |             5.5 | 5e-8         | 7e-6            |
| `spontaneous-magnetisation` |           3 | ⟨\|m\|⟩ at 2.0         |      heavy tail | —            | 4e-5            |
| `onsager-energy`            |           5 | ⟨e⟩ at 2.6             |             4.7 | 2e-6         | 5e-5            |
| `critical-temperature`      |           5 | ⟨\|m\|⟩ < 0.5 at 2.4   |             3.7 | 1e-4         | 3e-4            |
| `critical-peaks`            |           2 | χ′ peak inside 2.1–2.4 |             3.9 | 6e-5         | 2e-4            |

By both fits, every claim is within 1 in 1,000. The tolerances are thermo-explore's, set at one
seed. The calibration only measures what they mean. `exact-4x4`'s were set at about 4 standard
errors, and the closest is 3.9. Two of the claims are decided on the scan's grid of
temperatures, so the calibration follows the quantities that decide them: ⟨|m|⟩ against 0.5,
and the ratio of each peak inside the window to the largest value outside it.

**The shared scan.** The 32² scan runs once per test file, so `spontaneous-magnetisation`,
`onsager-energy`, `critical-temperature` and `critical-peaks` read one run, and their failures
are not independent: one bad run can fail several at once. Together they fail in at most
2e-4 (normal) to 6e-4 (exponential tail) of runs. A nightly failure of more than one of them at
the same base is one event.

**The limit of the evidence.** Both fits extrapolate from 1,000 seeds. A failure mode rarer
than about 1 in 1,000 runs would escape them both. The nightly random-seed runs (P3-D8) watch
for one.

**Independent routes:** `exact-4x4` compares sampling with complete enumeration, which shares
no code with the engine. **Reference-data claims do not apply:** the model is in reduced units
and claims no property of a real material.

The detailed-balance test is property-based (fast-check), seeded by `testSeed`. The tests
also keep their thermo-explore tags (`@concept:ising-model`,
`@concept:paramagnet-and-negative-temperature`), so its Verified panels count them as before.

## Cost

Measured on an Intel Xeon 2.10 GHz cloud VM (4 vCPUs), Linux 6.18, Node 22.23.5, in step 0:
**40–62 ns per spin per sweep**, more at high temperature where more flips are accepted. A 64²
sweep takes 0.17–0.26 ms, a 128² sweep about 0.8 ms. `observe` takes under 0.3 µs and
`snapshot` about 10 µs at 64².

In step 5 the conformance suite found that a sweep allocated about 15 bytes per attempted
flip: V8 did not inline the random-number generator's `next()` into the sweep, so each draw
came back as a boxed number. `@simengr/kernel` now writes `next()` out over local variables,
with the same arithmetic and the same draws, and a sweep allocates nothing. That made sweeps
about a fifth faster; the manifest keeps the step 0 figures until step 10 measures again.

## Known limitations

- **Critical slowing down.** Near $T_c$ single-spin flips decorrelate slowly, and the time
  grows with the lattice. A cluster algorithm (Wolff, Swendsen–Wang) would be far faster
  there; this engine does not have one.
- **Slow ordering from a random start.** Below $T_c$, domains coarsen slowly, and on a periodic
  lattice two stripes of opposite magnetisation can persist for a very long time.
- **Finite lattices.** The transition is rounded off: the peaks of χ′ and C sit near $T_c$, not
  at it, and ⟨|m|⟩ stays above zero above $T_c$. The claims compare with the infinite lattice
  only where finite-size effects are below their tolerances.
- **Ferromagnetic only.** $J$ is 0 or 1: no antiferromagnet, no other lattice, no next-nearest
  neighbours.
- **Snapshots are float32,** so their `m` and `e` are rounded; the observables are not.

## References

From the shared bibliography ([`bibliography/references.ts`](../../bibliography/references.ts)):

- **metropolis-1953**: the Metropolis algorithm, and its detailed balance.
- **newman-barkema** (chs. 2–3): Metropolis sampling of the Ising model, equilibration,
  correlation times, and the modified susceptibility χ′ for finite lattices.
- **ising-1925**: the Ising model.
- **onsager-1944**: the exact energy and critical temperature of the 2D Ising model.
- **yang-1952**: the exact spontaneous magnetisation of the 2D Ising model.
- **schroeder** (§3.3 and §8.2): the two-state paramagnet, and the Ising model by Monte Carlo.

## Physics review

**Reviewed:** 2026-12-14 · `@simengr/monte-carlo` 0.1.0 (contract 2) · JRJune

**Status: Approved with notes.** The Ising and paramagnet equations, the random-sequential
Metropolis sampler, the exact-result comparisons, the claim tolerances and the references are
accepted. Notes:

- Energies use a generic reduced energy scale, with $J$ equal to that scale only for the Ising
  model.
- The low-temperature envelope is an equilibration warning, not a failure of detailed balance.
- The finite-lattice susceptibility reported is the absolute-magnetisation estimator.
- The designed failure rates are acceptance design targets and gates, not empirical upper
  confidence bounds.
