# Piston Lab: model card

`@simengr/piston-lab` 0.1.1 · engine contract 2 · physics review: **approved with notes**
(JRJune, 2026-12-14, version 0.1.0)

Piston Lab is Particle Lab's gas in a cylinder: soft disks under a piston, with walls that
insulate or conduct heat, and a partition that can insulate, conduct, be removed, or hold a
door kept by Maxwell's demon. It shows the first law collision by collision: the piston's
work $W$ and the walls' heat $Q$ are tallied as they happen, and the gas's energy changes by
their sum. On top of that come adiabatic and isothermal compression, the zeroth law, free
expansion, mixing, the irreversibility of a fast cycle, and the entropy bookkeeping of the
demon.

The manifest ([`src/manifest.ts`](src/manifest.ts)) declares every observable, the inputs, the
snapshot layout, the ledger, the verified envelope, the measured cost and the references. This
card explains them.

## Equations

$N$ disks of diameter $\sigma$ move in a rectangle 60 σ wide, between a floor at $y = 0$ and a
piston at height $Y$, under Newton's equations. Each pair interacts through the WCA potential,
the repulsive core of Lennard-Jones cut at its minimum $2^{1/6}\sigma$ and shifted up by
$\varepsilon$ (Weeks, Chandler and Andersen 1971), as in Particle Lab. The energy of the gas is
$E = \sum_i \tfrac12 m_i v_i^2 + \sum_{i<j} u(r_{ij})$.

**The piston** is a horizontal wall that glides towards its target height $H$ at speed $u$,
then stops. A particle that hits it reflects in the piston's frame,
$v_y \to 2U - v_y$, where $U$ is the piston's velocity in that step. That changes the
particle's kinetic energy by $-U\,\Delta p$, with $\Delta p$ the momentum delivered to the
piston, and the engine tallies it as the work $W$ done on the gas. The pressure on the piston
is the momentum it receives per unit time per unit length of piston.

**The fixed walls** (left, right, floor) reflect, or are thermal at $T_w$: a particle leaves
with a fresh velocity drawn at $T_w$ (the normal component flux-weighted), and the energy the
walls hand over is tallied as the heat $Q$.

**The partition** at $x = 30\,\sigma$ is one of:

- **insulating:** a reflecting wall;
- **conducting:** a thin wall with a heat capacity of $40\,k_B$ and a temperature
  $T_p = E_p/40k_B$ of its own. A particle that hits it leaves with a velocity drawn at $T_p$,
  and the partition's energy $E_p$ changes by the opposite amount, so heat passes from the
  hotter chamber to the colder one through it;
- **a door kept by Maxwell's demon:** for every particle that arrives, the demon records one
  bit, fast or slow (kinetic energy above or below $k_BT_d$). It lets fast ones through from
  the left and slow ones from the right, and the rest bounce. The door opens only when the
  particle touches no neighbour on either side, so the cut forces add no energy, and it does
  no work.

The action `removePartition` takes the partition away, for free expansion and mixing. Pairs
on opposite sides of a standing partition do not interact, and since the partition reflects
particle centres, two disks can sit almost on top of each other across it. Switching their
repulsion on at once would add an energy that is neither heat nor work, and can be huge: in
the mixing preset after 4000 steps, 12 of 200 seeds would have jumped by up to 690 times the
gas's energy. So the partition goes only once no pair across it is within the force cutoff:
at once in most runs, otherwise at the end of the first step at which none is. Over 200 seeds
of dense cylinders (200 disks under a piston at 30 σ), 27 to 35 % of removals waited, for at
most 1441 steps (about 2 τ). While it waits the partition still stands and acts.

**The first law** is the ledger: $\Delta(E + E_p) = Q + W$, exactly but for the integrator's
error.

**Theory the claims compare with:**

- **Adiabatic compression of a 2D ideal gas:** with two degrees of freedom per particle,
  $\gamma = 2$, so $T \times A$ stays constant, and halving the area doubles the temperature.
  The disks' own area and the piston's finite speed raise the measured ratio a little, so the
  claim is a finite-speed, finite-area comparison, not a precision ideal-gas result.
- **Isothermal compression:** $W = Nk_BT \ln(A_1/A_2)$ for a quasistatic ideal gas, with the
  heat $-W$ leaving through the walls. At finite density the quasistatic work of WCA disks
  stays a few per cent above it, and the claim's band allows for that.
- **The work integral:** the work equals $-\int P\,dA$, with $P$ from the same hits. The two
  sums use the same impulses and step velocities, so this is an identity that checks the
  bookkeeping, not an independent route.
- **Free expansion and mixing:** no work and no heat; the gas, or each gas, ends evenly
  spread over the cylinder.
- **The demon and Landauer's principle:** the gas's entropy falls, but erasing the demon's
  records produces entropy (Szilard 1929; Landauer 1961; Bennett 1982). `Sdemon`,
  $N_{\text{bits}}k_B \ln 2$, is the cost of erasing them as independent, maximally uncertain
  full bits. The least cost is their Shannon entropy, lower if they are biased or correlated.
  In the demon preset a record is fast 57 % of the time (48 to 66 % over 100 seeds), so it
  carries 0.985 bits on average (smallest 0.928), and estimates from blocks of up to four
  records agree to within 1 %: the gas loses 3.6 to 7.3 times less entropy than the records'
  Shannon entropy over those seeds, so the claim holds at the least cost too. The gas's
  entropy change is the ideal-gas one, $\Delta S = \Delta \sum_s N_s k_B [\ln T_s +
  \ln(A_s/N_s)]$ over the two chambers: an educational estimate that ignores the disks'
  excluded area and their interactions.

## Discretisation

- **Velocity Verlet** (Verlet 1967), with cell lists, as in Particle Lab. The energy error is
  second order in the step (the `energy-order` claim).
- **The timestep** is $0.003\,\tau\sqrt{m^\star/2T^\star}$ for the lightest species ($m^\star$
  in units of $m_{\mathrm{Ar}}$) and the hottest temperature at the start ($T^\star$, at least
  1): the gas's, either chamber's, and the walls'. That is Particle Lab's step with a factor
  of two in temperature to spare. A compression can heat the gas more than that, and a fast
  piston can meet a cold gas harder than its temperature suggests. Measured over 30 seeds
  with 200 disks compressed from 100 σ: to 30 σ at 300 m/s from 100 K (heating the gas 8
  times, by a piston whose $mu^2/k_B$ is 430 K) and to 20 σ (13 times), the energy error
  stayed within $2.1 \times 10^{-3}$ of $W$, against $2.5 \times 10^{-3}$ in the claims' own
  compression (60 to 30 σ at 40 m/s). The error grows with the run's length, not with the
  heating: a compression at 10 m/s, 1.4 million steps long, reached $5.7 \times 10^{-3}$ of
  $W$.
- **The piston** moves at $u$ until it is within $u\,\Delta t$ of its target. In the last step
  it moves the rest of the way, $H - Y$, at the average velocity $(H - Y)/\Delta t$ that lands
  it exactly on the target, slower than $u$. That approximates moving at $u$ and stopping
  partway through the step; the work tallied uses that average velocity, so the ledger is
  unaffected.
- **Wall crossings** within a step are mirrored, with the overshoot travelled at the new
  speed, as in Particle Lab.
- **Random numbers:** xoshiro128\*\* from `@simengr/kernel`, seeded through `init`, which
  places the disks on a jittered lattice in their chambers and draws their velocities. A step
  draws numbers only at thermal walls and at a conducting partition.

## Units

Inside, everything is in **reduced argon units** ($\sigma = 3.405 \times 10^{-10}$ m,
$\varepsilon/k_B = 119.8$ K, $m_{\mathrm{Ar}}$, $k_B = 1$). Every param, input, observable and
measurement at the boundary is SI, tied to a quantity of the kernel's registry or declared by
its dimension with its SI unit named (`unit: 'J'`): the pressure is two-dimensional (N/m), the entropies are in J/K, and `bits` is
a count of bits. The snapshot is in reduced units, as its layout says.

## Assumptions

- **Classical point dynamics in 2D,** with WCA pair forces, as in Particle Lab.
- **Idealised walls and piston:** the piston has no mass and moves as told, whatever the gas
  pushes; the walls are perfect mirrors or perfect thermalisers.
- **The conducting partition** is a single heat capacity at one temperature, with no
  structure.
- **The demon's memory is counted, not simulated:** `Sdemon`, $N_{\text{bits}} k_B \ln 2$, is
  the cost of erasing its records as full bits, an upper bound on the least cost (see
  Equations).
- **Up to two species,** one per chamber, of the same diameter; the masses may differ.

## Inputs and envelope

| Input | Mirrors param | Range        | What it does                                                                    |
| ----- | ------------- | ------------ | ------------------------------------------------------------------------------- |
| `H`   | `H`           | 20 to 100 σ  | The piston's target height; it glides there at speed `u`                        |
| `u`   | `u`           | 1 to 300 m/s | The piston's speed                                                              |
| `Td`  | `Td`          | 30 to 1200 K | The demon's threshold: a particle is fast above $k_BT_d$; only the door uses it |

None of them sets the timestep, so a host may change them before any step. Applying the
inputs already in effect changes nothing. `reconfigure` also applies the walls and their
temperature in place, which set the timestep; the other params start a new run.

**Envelope:** 20 to 200 particles, starting at 100 to 900 K (each chamber, and the walls),
with the piston between 30 and 100 σ: where the claims ran, widened a little. `H` may go down
to 20 σ, where no claim has run. `diagnostics` reports
`out-of-envelope` for the params and for the input `H`, read back from the state. The claims
ran with 60 to 200 particles at 150 to 600 K, the piston between 30 and 100 σ moving at 10
to 300 m/s, and a small gas of 4 for reproducibility.

A piston much faster than the particles (above about 300 m/s for argon at 300 K) leaves a gap
the gas cannot follow, and the work then depends on $u$, as the `irreversibility` claim
shows.

## Ledgers

**First law:** $\Delta(E + E_p) = Q + W$. The residual `ledger` is zero but for the
integrator's error, second order in the step. The manifest bounds it by $2 \times 10^{-3}$ of
the gas's energy `E`: over 40 random runs of 5000 steps, its median was $1.5 \times 10^{-5}$ of
`E` and its largest $3.2 \times 10^{-4}$. Halving the step shrank it 3 to 4 times, as the
conformance suite checks.

**Over long runs the residual wanders.** Each hit on a thermal surface (the walls, or the
conducting partition) re-emits the particle partway through a step, and leaves an error of
second order in the step that does not cancel. These add up like a random walk, with no drift:
with a conducting partition, the residual's median grows from $4 \times 10^{-5}$ of `E` after
50 000 steps to $4.4 \times 10^{-4}$ after 500 000, and its largest in 200 seeds was
$4.5 \times 10^{-3}$. The bound above holds for runs of thousands of steps, not millions. The
ledger's `note` in the manifest says so, with the scales the long claims use: $10^{-2}$ of `E`
for the zeroth law's 500 000 steps, $5 \times 10^{-3}$ of the work in an insulated compression,
and $10^{-2}$ of $|Q| + |W|$ with thermal walls.

**Removing the partition keeps the ledger closed.** The partition goes only once no pair
across it is within the force cutoff (see Equations), so no interaction switches on. Until the
physics review this was not so: the ledger stepped by the potential of the pairs that the
partition had separated, which this card called "a few $k_BT$ at most" but could be hundreds
of times the gas's energy. The golden traces are unchanged, since none of their removals met
such a pair.

Two observables can be undefined, and the manifest says when (`nanWhen`, ADR 0011, phase 3
amendment): `TL` and `TR` when their chamber holds no particle, as while a gas that started in
the left chamber is kept there, and `Tp` when no conducting partition stands. Both are
recorded in the golden traces as NaN.

## Presets

| Preset                  | What it shows                                                                                 |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| `insulated`             | The default: 120 argon atoms at 300 K under a piston at 60 σ                                  |
| `adiabatic-compression` | The piston at 100 σ, ready to move at 300 m/s: lower H, and the insulated gas heats           |
| `thermal-walls`         | As above, with walls at 450 K: heat flows through them while the piston works                 |
| `conducting-partition`  | 600 K on the left, 150 K on the right, and a conducting partition: they reach one temperature |
| `free-expansion`        | The gas behind an insulating partition; remove it, and the gas fills the cylinder             |
| `mixing`                | Argon on the left and helium on the right; remove the partition, and they spread evenly       |
| `demon`                 | 200 atoms and the demon's door: the right warms, the left cools, and every record has a cost  |

## Claims

Each claim is a test tagged `@claim:piston-lab/<id>`. Its measured error and tolerance go to
`verification/verification.json`, which ships in the package. A statistical claim is designed
to fail by chance in at most 1 run in 1,000 (P3-D9); the rates are estimated from seed sweeps
in the [plan, step 5](../../docs/phase-3-plan.md#step-5-the-four-engines-on-contract-v2).

| Class        | Claim                 | Statement                                                                                                                                                               | Tolerance             | Fails by chance |
| ------------ | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | --------------- |
| Conservation | `insulated-first-law` | In an insulated cylinder, the gas's energy changes by the piston's work, $\Delta E = W$, $Q = 0$                                                                        | 5e-3 of W             | 1 in 1,000      |
| Conservation | `first-law`           | With thermal walls, through a compression and an expansion, $\Delta E = Q + W$                                                                                          | 1e-2 of \|Q\| + \|W\| | 1 in 1,000      |
| Convergence  | `energy-order`        | The energy error falls as $\Delta t^2$ (16 replicas pooled)                                                                                                             | order 2 ± 0.3         | 1 in 1,000      |
| Analytic     | `piston-work`         | The work tallied hit by hit equals $-\int P\,dA$, with P from the hits' momentum: an identity checking the bookkeeping                                                  | 1e-9 relative         | never           |
| Exact limit  | `adiabatic`           | Halving the area of the insulated gas doubles T ($T \times A$ constant, $\gamma = 2$) within a finite-speed, finite-area band, mean of six compressions                 | 1.9 to 2.2            | 1 in 1,000      |
| Exact limit  | `isothermal`          | With thermal walls, slow compression does $W$ a few per cent above $Nk_BT\ln 2$, as WCA disks should, and the heat leaves (6 slow, 8 fast runs)                         | 0.97 to 1.15          | 1 in 1,000      |
| Exact limit  | `zeroth-law`          | An insulating partition keeps a hot and a cold gas apart; a conducting one brings them, and the partition, to one temperature (8 runs)                                  | 10 %                  | 1 in 1,000      |
| Exact limit  | `free-expansion`      | Without the partition the gas fills the cylinder, with no work, no heat and T nearly unchanged                                                                          | ½ ± 0.08 on the left  | 1 in 1,000      |
| Exact limit  | `mixing`              | Two gases of equal mass, told apart by colour, both spread evenly once the partition goes (averaged over 150 000 steps; the preset makes B helium)                      | ½ ± 0.12 on the left  | 1 in 1,000      |
| Qualitative  | `irreversibility`     | A fast cycle leaves net work in the gas; a slow one (nearly) none                                                                                                       | 0.15 Nk_BT            | 1 in 1,000      |
| Qualitative  | `demon-sorts`         | The demon's door warms the right and cools the left by over 150 K, with no work or heat                                                                                 | 150 K                 | 1 in 1,000      |
| Exact limit  | `demon-second-law`    | The gas loses entropy, but less than $N_{\text{bits}}k_B\ln 2$, the cost of erasing the records as full bits (and less than their Shannon entropy, measured separately) | the bound itself      | never           |

**How often they fail.** Six of these tests failed at some of the 200 random seeds of the
step 0 sweep. Step 5 changed them under P3-D10, and the plan lists each change with its
evidence; the claims still pass at their original seeds.

The second sweep's probes found one more: averaged over 50 000 steps, `mixing`'s share
spread by 0.040 between seeds and passed 0.12 in 7 of 2100, about 3 runs in 1,000. It now
averages over 150 000 steps, where the spread is 0.026 and 0.12 is 4.7 standard deviations
(P3-D10, accepted by the owner on 2026-12-14).

**What the rates mean.** "Fails by chance" is a design target checked by seed sweeps (P3-D9):
an engineering estimate and a gate, extrapolated from a few hundred to a few thousand seeds by
a normal or exponential tail, not a demonstrated upper bound.

**Independent routes do not apply here.** `piston-work` was listed as one until the physics
review: it compares the work from the energy each hit transfers with the work from the
pressure each hit's momentum gives, but both use the same impulses and step velocities, so at
one-step sampling they agree identically. It is now an analytic check of the bookkeeping.
The gas's own pressure routes (wall impulse against the virial theorem) are Particle Lab's
`pressure-routes`: the gas and the force loop are the same. **Statistical claims about
distributions** (speeds against Maxwell–Boltzmann) are Particle Lab's: the gas is the same,
and this engine's claims are about processes. **Reference-data claims do not apply:** the gas
is two-dimensional, and argon sets only the units.

The tests also keep their thermo-explore tags (`@concept:…`), so its Verified panels count
them as before.

## Cost

Measured on an Intel Xeon 2.10 GHz cloud VM (4 vCPUs), Linux 6.18, Node 22.23.5, in step 0:
**75–80 ns per particle per step** from 120 to 400 particles, with or without walls,
partition or demon, so the default 120-particle step takes about 9 µs. A tiny gas costs more
per particle (122–164 ns at 4), where the fixed cost of a step dominates. `observe` takes
3–4 µs; `snapshot` copies five numbers per particle.

In step 5 the conformance suite found that a step allocated memory in the fixed walls'
function, as in Particle Lab: a coordinate returned from a call V8 did not inline was boxed.
The function now writes the coordinate into the state's array, with the same arithmetic and
the same numbers, and a step allocates nothing.

## Known limitations

- **Removing the partition can wait,** for up to about 1500 steps in a dense cylinder, until
  no pair across it interacts (see Equations).
- **The first-law residual wanders over long runs** with thermal walls or a conducting
  partition, by up to a few $10^{-3}$ of the energy over 500 000 steps (see Ledgers).
- **A fast piston leaves a gap** the gas cannot follow, so the work depends on its speed.
- **Adiabatic compression at a finite speed varies between runs:** at 40 m/s, $T_2/T_1$
  spreads by 0.058 between seeds, against 0.003 within one run. The claim averages six.
- **The entropy is the ideal gas's.** `dSgas` ignores the disks' own area and their
  interactions: a clearly qualified educational estimate. The demon's claim holds by a wide
  margin, even against the records' Shannon entropy, so this does not decide it.
- **The conducting partition is a toy:** a heat capacity of $40\,k_B$, with no thickness or
  conduction time.
- **TL, TR and Tp can be NaN** (see Ledgers).
- **Snapshots are float32,** and carry velocities scaled by $\sqrt m$; the observables are
  not rounded.

## References

From the shared bibliography ([`bibliography/references.ts`](../../bibliography/references.ts)):

- **schroeder** (§1.1, §1.4–1.6, §2.6 and §3.2): the zeroth and first laws, heat and work,
  quasistatic processes, free expansion and the entropy of mixing.
- **joule-1850**: the first law; work and heat are both energy.
- **maxwell-1871**: the demon.
- **szilard-1929**: the entropy cost of the information a demon gathers, one bit at a time.
- **landauer-1961**: erasing a bit produces at least $k_B \ln 2$ of entropy.
- **bennett-1982**: why erasure, not measurement, saves the second law.
- **leff-rex**: Maxwell's demon, its history and its exorcism.
- **wca-1971**: the purely repulsive WCA potential of the disks.
- **verlet-1967**: the integration scheme, here in its velocity form.

## Physics review

**Reviewed:** 2026-12-14 · `@simengr/piston-lab` 0.1.0 (contract 2) · JRJune

**Status: Approved with notes.** The WCA gas dynamics, the moving-piston collision rule, the
signs of heat and work, the conducting-partition exchange, the finite-rate process claims and
the tolerances changed under P3-D10 are accepted. Notes:

- The energy of removing the partition is accounted for explicitly in the final model and its
  ledger.
- The piston-work check is an analytic bookkeeping identity, built on the same collision
  impulses, not an independent pressure route.
- Mixing verifies both species.
- `Sdemon` is the conditional cost of erasing uncompressed full-bit records independently, not
  the least cost of a biased or correlated record sequence.
- The verified timestep envelope is limited to the compression and piston-speed paths that the
  final tests support.
