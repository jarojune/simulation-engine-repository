# Monte Carlo: model card

`@simengr/monte-carlo` 0.1.0 · engine contract 2 · physics review: **pending** (JRJune, P3-D12)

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

where $\langle ij \rangle$ runs over the $2N$ nearest-neighbour pairs. $J = 1$ is the
ferromagnetic Ising model (param `model` = 1); $J = 0$ is the ideal paramagnet (`model` = 0).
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

The observables `m2` and `e2` let a host form the fluctuation formulas: the heat capacity
$C/(Nk_B) = N(\langle e^2 \rangle - \langle e \rangle^2)/(k_BT)^2$ and the susceptibility per
spin $\chi = N(\langle m^2 \rangle - \langle |m| \rangle^2)/k_BT$, with $|m|$ because on a
finite lattice the sign of $m$ wanders (Newman and Barkema, §3.4).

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

Everything is in **reduced units**. Energies, $h$ and $k_BT$ are in units of $J$ (of an
arbitrary energy unit for the paramagnet, where $J = 0$). So every observable is a pure number:
magnetisation per spin from −1 to 1, energy per spin in units of $J$, fractions, and `t` in
sweeps.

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

Applying the inputs already in effect changes nothing, so a host may call `applyInputs` before
every step (ADR 0011, phase 3). In thermo-explore, re-applying them recounted the energy and
moved its last bits.

**Envelope:** $k_BT \ge 0.5\,J$, for the param and the input. Metropolis sampling is correct at
any temperature, but below 0.5 almost no flip against a neighbour is accepted
($e^{-8J/k_BT} < 10^{-6}$), so a lattice that starts random stays in domains longer than any
run, and its averages are not equilibrium averages. The claims ran at $k_BT$ from 0.5 to 4,
and detailed balance from 0.2 to 6. `diagnostics` reports `out-of-envelope` below 0.5. The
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

| Preset          | What it shows                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------- |
| `ising`         | The default: 64² coupled spins at $k_BT = 2J$ from a random start; domains grow until one wins    |
| `near-critical` | From all up at $k_BT = 2.27J$, just above $T_c$: the order dissolves into domains of all sizes    |
| `hot`           | At $k_BT = 4J$ the spins stay disordered                                                          |
| `paramagnet`    | Independent spins in a field $h = J$ at $k_BT = 2J$: $\langle m \rangle = \tanh 0.5 \approx 0.46$ |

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
| Exact limit  | `critical-peaks`            | The susceptibility and the heat capacity peak within 0.2 J/$k_B$ of $T_c$                  | 0.2 J/$k_B$          | 1 in 1,000      |

**How often they fail.** The tolerances are thermo-explore's, set at one seed. In the step 0
sweep, none of the 11 tests failed at any of 200 random base seeds, and the step 5 sweep of
the claims as they are here found the same
([plan, step 5](../../docs/phase-3-plan.md#step-5-the-four-engines-on-contract-v2)). That
bounds each rate well below what P3-D9 tolerates, though no sweep of this size can show 1 in
1,000. The 32² scan runs once per test file, so its four claims share their seed.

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
- **Finite lattices.** The transition is rounded off: the peaks of χ and C sit near $T_c$, not
  at it, and ⟨|m|⟩ stays above zero above $T_c$. The claims compare with the infinite lattice
  only where finite-size effects are below their tolerances.
- **Ferromagnetic only.** $J$ is 0 or 1: no antiferromagnet, no other lattice, no next-nearest
  neighbours.
- **Snapshots are float32,** so their `m` and `e` are rounded; the observables are not.

## References

From the shared bibliography ([`bibliography/references.ts`](../../bibliography/references.ts)):

- **metropolis-1953**: the Metropolis algorithm, and its detailed balance.
- **newman-barkema** (chs. 2–3): Metropolis sampling of the Ising model, equilibration,
  correlation times, and the finite-lattice susceptibility.
- **ising-1925**: the Ising model.
- **onsager-1944**: the exact energy and critical temperature of the 2D Ising model.
- **yang-1952**: the exact spontaneous magnetisation of the 2D Ising model.
- **schroeder** (§3.3 and §8.2): the two-state paramagnet, and the Ising model by Monte Carlo.

## Physics review

Not yet reviewed. JRJune reviews Monte Carlo and Quanta Exchange as they land (P3-D12), with
the [review guide](../../docs/phase3-physics-review.md), and step 10 records the sign-off here:
the date, the version reviewed and any notes.
