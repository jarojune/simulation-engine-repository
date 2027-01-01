# Particle Lab: model card

`@simengr/particle-lab` 0.2.1 · engine contract 2 · physics review: **approved with notes**
(JRJune, 2026-12-14, version 0.1.0)

Particle Lab is a two-dimensional gas of soft disks in a square box, followed particle by
particle by molecular dynamics. The disks repel, and can also attract (Lennard-Jones). The box
has reflecting, thermal or periodic walls, and gravity can pull the gas towards the floor. The
gas shows the ideal gas law and its second-virial correction, equipartition, the
Maxwell–Boltzmann distribution, the barometric formula, condensation-like clustering below
the Boyle temperature and diffusion, each measured from the particles' motion.

The manifest ([`src/manifest.ts`](src/manifest.ts)) declares every observable, the snapshot
layout, the ledger, the verified envelope, the measured cost and the references. This card
explains them.

## Equations

$N$ disks of diameter $d$ and mass $m$ move in a square of side $L$, under Newton's equations
$m\ddot{\mathbf r}_i = \sum_{j \ne i} \mathbf F(\mathbf r_i - \mathbf r_j) - m g \hat{\mathbf y}$.
Each pair interacts through the Lennard-Jones potential with $\sigma = d$, cut and shifted:

$$u(r) = 4\varepsilon\left[\left(\frac{d}{r}\right)^{12} - \left(\frac{d}{r}\right)^{6}\right] - u_c, \qquad r < r_c$$

- **Repulsion only** (`attraction` = 0, the default): the WCA potential, cut at its minimum
  $r_c = 2^{1/6} d$ and shifted up by $\varepsilon$, so it is purely repulsive and its force
  goes smoothly to zero at the cutoff (Weeks, Chandler and Andersen 1971).
- **Attraction** (`attraction` = 1): the full potential, cut at $r_c = 2.5\,d$ and shifted by
  its value there, so the energy is continuous at the cutoff but the force jumps by about
  $0.04\,\varepsilon/d$.

The energy is $E = \sum_i \tfrac12 m v_i^2 + \sum_{i<j} u(r_{ij}) + \sum_i m g y_i$.

**Walls.** Reflecting walls are elastic mirrors for the particle centres, at $x, y \in [0, L]$.
A thermal wall sends a particle back with a fresh velocity drawn at the wall temperature
$T_w$: the normal component from the flux-weighted distribution
$p(v) \propto v\,e^{-mv^2/2k_BT_w}$, the tangential one from a Gaussian of variance
$k_BT_w/m$, so that walls at $T$ leave a gas at $T$ unchanged on average. The energy the walls
hand over is tallied as heat $Q$. Periodic boundaries have no walls: a particle leaving one
side enters on the other, and gravity is off.

**Measurements.** The pressure (a force per unit length in 2D) is measured two ways:

- **From the walls:** the momentum they receive per unit time per unit length,
  $P = \Delta I / (\Delta t \cdot 4L)$. `impulseSmooth` adds the momentum each particle carries
  towards its next wall hit, in proportion to how far along its path it is, so it grows
  continuously; its difference from the raw impulse is bounded, so the long-run pressure is
  the same.
- **From the virial theorem:** $PA = N k_BT + \tfrac12 \langle \sum_{i<j} \mathbf r_{ij} \cdot
  \mathbf F_{ij} \rangle$, which needs no walls.

**Theory the claims compare with**, from the equations package:

- **The equation of state to second order:** $PA = Nk_BT\,(1 + B_2 N/A)$, with
  $B_2 = d^2 B_2^*(k_BT/\varepsilon)$ for the cut potential: for WCA disks nearly the excluded
  area $\pi d^2/2$; with attraction, negative below the Boyle temperature (about 170 K for
  argon with this cutoff).
- **Maxwell–Boltzmann in 2D:** speeds follow $p(v) = (mv/k_BT)\,e^{-mv^2/2k_BT}$, and each of
  $v_x$ and $v_y$ carries $\tfrac12 k_BT$ per particle.
- **The barometric formula:** an ideal gas in gravity has density
  $n(y) \propto e^{-mgy/k_BT}$. For the disks' second virial term the claim solves the local
  balance $dP/dy = -nmg$ with $P = nk_BT(1 + B_2 n)$, which gives
  $\ln n + 2B_2 n = C - y/H$ with $H = k_BT/mg$.
- **Diffusion:** the mean squared displacement grows as $\langle v^2\rangle t^2$ before the
  first collision. After the ballistic regime, the centre-of-mass-corrected MSD is
  approximately linear, $4Dt$ in 2D (Einstein 1905), over the tested intermediate-time window.
  In the infinite two-dimensional fluid, long-time velocity correlations, which decay as $1/t$
  (Alder and Wainwright 1970), prevent a strictly constant asymptotic diffusion coefficient; a
  finite periodic box cuts off this behaviour and introduces finite-size dependence. The `msd`
  observable is in the laboratory frame: the random start leaves the gas a small net momentum,
  which a periodic box conserves, so it includes the centre of mass's ballistic drift
  $|V_\mathrm{cm}|^2 t^2$, and the `diffusion` claim subtracts it.

## Discretisation

- **Velocity Verlet** (Verlet 1967), which is symplectic: the energy error oscillates rather
  than drifting, and its size falls as $\Delta t^2$ (the `energy-order` claim).
- **The timestep** is 0.004 τ for argon ($\tau = \sigma\sqrt{m/\varepsilon} \approx 2.2$ ps),
  shrunk as $1/\sqrt{T^_}$ above $T^_ = k_BT/\varepsilon = 1$, where collisions are harder.
  Disks of diameter $d$ and mass $m$ move like argon with time stretched by $d\sqrt m$, so the
  step scales by the same factor. The hottest temperature in play sets it: the gas's, the
  thermal walls', and the energy $mgL$ a disk gains falling through the box.
- **Cell lists** find the neighbours, so a step is O(N).
- **Wall crossings** within a step are mirrored, with the overshoot travelled at the new
  speed after the bounce.
- **Random numbers:** xoshiro128\*\* from `@simengr/kernel`, seeded through `init`. `init`
  places the disks on a jittered square lattice of $\lceil\sqrt N\rceil$ sites a side and draws
  their velocities; a step draws numbers only at thermal walls.

## Units

Inside, everything is in **reduced argon units**: $\sigma = 3.405 \times 10^{-10}$ m,
$\varepsilon/k_B = 119.8$ K, $m_{\mathrm{Ar}}$, and $k_B = 1$. Every param, observable and
measurement at the boundary is SI, tied to a quantity of the kernel's registry or declared by
its dimension with its SI unit named (`unit: 'J'`). Pressure is two-dimensional, in N/m. The snapshot is in reduced units, as its
layout says.

Gravity has to be about $10^{12}$ m/s² to fit an atmosphere into a box tens of nanometres
tall; the presets and claims use such values, not 9.81.

## Assumptions

- **Classical point dynamics in 2D:** no quantum effects, no rotation, no third dimension. In
  2D the mean kinetic energy per particle is $k_BT$.
- **Pair forces only,** with one potential for every pair, cut off at $r_c$.
- **Idealised walls:** a reflecting wall is a perfect mirror, a thermal wall a perfect
  thermaliser. Neither has a structure or a potential of its own.
- **One species** per run: all disks share $d$ and $m$.
- **The microcanonical ensemble** with reflecting or periodic walls (energy conserved); a
  heat bath with thermal walls.

## Inputs and envelope

**No inputs.** Every param Particle Lab applies in place (T, L, m, g, walls, Tw, attraction)
sets the timestep, so none can be a per-step knob (ADR 0011, phase 3 amendment). A host
changes them with `reconfigure`, which keeps the run going: T rescales the velocities (an
idealised heater), L rescales the positions and restores the temperature (an idealised
piston), m keeps the temperature, and g, walls and attraction change only the forces. N and
d start a new run, since disks of a new size could overlap.

**Envelope:** 20 to 300 particles of 0.5 to 1.5 σ. `init` puts the disks on a lattice, which
needs a box side of at least $1.05\,d\lceil\sqrt N\rceil$; inside the envelope every box size
in range has room. Outside it they can start overlapping and the run blows up. `diagnostics`
reports `out-of-envelope` for N or d, and `crowded` when the lattice would not fit. The claims
ran with 20 to 400 particles in boxes of 15 to 80 σ, at 30 to 1200 K, with masses from
helium to xenon and diameters from 0.5 to 2 σ.

## Ledgers

**Energy:** $E - E_0 = Q$, with $Q$ the heat from thermal walls. The residual `ledger` is zero
but for the integrator's error. With the purely repulsive WCA disks that error is second order
in the timestep, as the manifest declares. With attraction it is not, since the Lennard-Jones
force jumps at the 2.5 d cutoff (Known limitations); there the bound alone applies, as the
ledger's `note` says. The
manifest bounds it by $5 \times 10^{-3}$ of the kinetic energy `K`: over 40 random runs of 5000
steps, its median was $9 \times 10^{-5}$ of `K` and its largest $2.2 \times 10^{-3}$. Halving
the step shrank it 3 to 7 times, as the conformance suite checks.

A param changed in place that moves the energy (T, L, m, g, walls, attraction) is work done
from outside, not heat, so `reconfigure` moves $E_0$ with it.

The conformance suite requires a param changed in place and back to leave the run bit for bit
as it was. Two behaviours, both recorded in the golden traces, are declared instead:

- **`sets: T`.** Changing T rescales the velocities to it, so changing it back restores the
  temperature exactly but not the velocities' last bits. The suite checks that a change of T
  is accepted both ways and skips the comparison.
- **`resets: msd, tMsd`.** Any change in place restarts the displacement tracking, as the
  action `markOrigin` does, so the two observables restart at 0.

## Presets

| Preset              | What it shows                                                                                             |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| `argon`             | The default: 150 argon atoms at 300 K in a 24 nm box with reflecting walls                                |
| `maxwell-boltzmann` | 300 atoms in a 15 nm box: frequent collisions, so speeds settle into Maxwell–Boltzmann quickly            |
| `hot-walls`         | 100 atoms at 150 K inside walls at 600 K: the gas warms to the wall temperature                           |
| `atmosphere`        | Strong gravity and thermal walls at 300 K: the density falls with height as $e^{-mgy/k_BT}$               |
| `lennard-jones`     | 150 attracting atoms at 100 K in a periodic box: below the Boyle temperature, the pressure is below ideal |
| `condensation`      | Attracting atoms in a small box with walls at 60 K: they gather into clusters                             |

## Claims

Each claim is a test tagged `@claim:particle-lab/<id>`. Its measured error and tolerance go to
`verification/verification.json`, which ships in the package. A statistical claim is designed
to fail by chance in at most 1 run in 1,000 (P3-D9); the rates are estimated from seed sweeps
in the [plan, step 5](../../docs/phase-3-plan.md#step-5-the-four-engines-on-contract-v2).

| Class        | Claim                    | Statement                                                                                                                              | Tolerance                               | Fails by chance |
| ------------ | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | --------------- |
| Conservation | `energy-conservation`    | With reflecting walls, the energy at the end of 20 000 steps is within the bound of its start, at 100, 300 and 1200 K                  | 5e-3 relative                           | 1 in 1,000      |
| Conservation | `timestep-scaling`       | The timestep scales with $d\sqrt m$: hot helium, large disks and small xenon keep their energy, start to end of 10 000 steps           | 5e-3 relative                           | 1 in 1,000      |
| Conservation | `periodic-conservation`  | A periodic box conserves momentum and energy over 10 000 steps                                                                         | 1e-9 (momentum), 1e-3 relative (energy) | never           |
| Conservation | `gravity-energy`         | In gravity with reflecting walls, the energy including $mgy$ holds, start to end of 20 000 steps                                       | 2e-3 relative                           | 1 in 1,000      |
| Conservation | `lj-energy`              | With attraction, the energy holds against the kinetic energy, start to end of 20 000 steps                                             | 2e-3 of K                               | 1 in 1,000      |
| Conservation | `first-law`              | With thermal walls heating the gas, $\Delta E = Q$; cooling walls take heat out                                                        | 1e-2 of Q                               | 1 in 1,000      |
| Convergence  | `energy-order`           | The energy error falls as $\Delta t^2$ with WCA disks (median of five replicas' estimates over 0.25 τ)                                 | order 2 ± 0.1                           | 1 in 1,000      |
| Analytic     | `smoothed-impulse`       | The smoothed impulse stays within the momentum in flight of the raw impulse                                                            | the bound itself                        | never           |
| Exact limit  | `thermal-walls`          | Walls at 450 K bring a 150 K gas to their temperature (four runs of 200 000 steps)                                                     | 4 %                                     | 1 in 1,000      |
| Exact limit  | `ideal-gas-pressure`     | The wall pressure matches $PA = Nk_BT(1 + B_2N/A)$                                                                                     | 4 standard errors + ½ %                 | 1 in 1,000      |
| Exact limit  | `pressure-temperature`   | P ∝ T at fixed N and A, as the B₂ theory predicts (150 K and 600 K)                                                                    | 2 %                                     | 1 in 1,000      |
| Exact limit  | `pressure-area`          | P ∝ 1/A at fixed N and T (50 σ and 75 σ boxes)                                                                                         | 2 %                                     | 1 in 1,000      |
| Exact limit  | `pressure-mass`          | The pressure does not depend on the mass (helium against xenon)                                                                        | 1 %                                     | 1 in 1,000      |
| Exact limit  | `second-virial`          | Disks of 2 σ raise the pressure as $B_2 \propto d^2$ predicts                                                                          | 1.5 %                                   | 1 in 1,000      |
| Exact limit  | `virial-periodic`        | Without walls, the virial pressure matches the B₂ theory                                                                               | 1.5 %                                   | 1 in 1,000      |
| Exact limit  | `kinetic-pressure`       | The kinetic part of the pressure is $Nm\langle v_x^2\rangle/A = Nk_BT/A$                                                               | 3 %                                     | 1 in 1,000      |
| Exact limit  | `barometric`             | With thermal walls in gravity, the density profile follows the barometric formula with B₂                                              | 0.015 L (mean height)                   | 1 in 1,000      |
| Exact limit  | `boyle-temperature`      | With attraction, $Z = PA/Nk_BT$ is below 1 at 90 K and above it at 400 K, as B₂ predicts                                               | 2 %                                     | 1 in 1,000      |
| Statistical  | `equipartition`          | $v_x$ and $v_y$ carry equal shares of the kinetic energy                                                                               | 4 standard errors + ½ %                 | 1 in 1,000      |
| Statistical  | `maxwell-boltzmann`      | From equal speeds, or a hot left half, collisions relax the speeds to 2D Maxwell–Boltzmann (a shape check; see below)                  | KS p > 0.001                            | 1 in 1,000 each |
| Statistical  | `maxwell-boltzmann-mass` | Helium's speeds follow its own Maxwell–Boltzmann distribution, not argon's                                                             | KS p > 0.001                            | 1 in 1,000      |
| Routes       | `pressure-routes`        | The wall pressure, raw and smoothed, equals the virial pressure                                                                        | 1 %                                     | 1 in 1,000      |
| Qualitative  | `condensation`           | Cold walls gather attracting disks into clusters, three times as many neighbours as without: condensation-like clustering of 150 disks | ratio > 3                               | 1 in 1,000      |
| Exact limit  | `diffusion`              | The mean squared displacement is ballistic at first and, about the centre of mass, linear from 20 to 61 τ (12 runs)                    | slope ratio ± 0.3                       | 1 in 1,000      |
| Exact limit  | `msd-walls`              | Inside walls the displacement saturates at $L^2/3$: four-run averages at 76 τ and 152 τ                                                | ± 0.08 $L^2$                            | 1 in 1,000      |

**How often they fail.** Fourteen of these tests failed at some of the 200 random seeds of
the step 0 sweep. Step 5 changed them under P3-D10: longer runs, independent replicas,
smoothed rather than raw wall impulse, a profile with the second virial term instead of the
ideal one, and tolerances from the measured spread. The plan lists each change with its
evidence, and the claims still pass at their original seeds.

The second sweep's probes found one more: over 4000 seeds `first-law` passed thermo-explore's
5e-3 of Q in 12, about 3 runs in 1,000, from the same rare hard collisions as
`energy-conservation`, and none passed 8.6e-3. Its tolerance is now 1e-2 of Q, as Piston Lab's
`first-law` has (P3-D10, accepted by the owner on 2026-12-14).

**What the rates mean.** "Fails by chance" is a design target checked by seed sweeps (P3-D9):
an engineering estimate, extrapolated from a few hundred to a few thousand seeds by a normal or
exponential tail, not a demonstrated statistical upper bound.

**Start to end.** The energy claims (`energy-conservation`, `timestep-scaling`,
`gravity-energy`, `lj-energy`, `periodic-conservation`) compare the energy at the end of the
run with its start; they do not bound it throughout. A sweep of 600 seeds recorded the largest
excursion every 10 steps as well. With WCA disks it was about twice the start-to-end error at
the median and much the same in the tail, since a hard collision's jump persists: for
`energy-conservation` the largest of the 1800 runs was 4.9e-3 start to end and 5.1e-3 at its
worst moment. Under gravity the largest excursion was 1.9e-3, and with attraction 5.1e-4 of K,
both within their tolerance of 2e-3.

**Maxwell–Boltzmann p-values are shape diagnostics.** The two claims pool six snapshots of 300
speeds, which are correlated within and between snapshots, and compare them with the
distribution at the snapshots' mean temperature, measured from the same speeds. Their KS
p-values are therefore conservative checks of shape, not exactly calibrated probabilities: over
400 seeds their median was 0.70, not the 0.5 a calibrated test gives.

**Independent routes:** `pressure-routes` compares the wall pressure with the virial
pressure, which share no code beyond the particles' motion. **Reference-data claims do not
apply:** the gas is two-dimensional, and argon sets only the units; no real 2D gas has
measured properties to compare with.

The tests also keep their thermo-explore tags (`@concept:…`, `@eq:…`), so its Verified panels
count them as before.

## Cost

Measured on an Intel Xeon 2.10 GHz cloud VM (4 vCPUs), Linux 6.18, Node 22.23.5, in step 0:
**80–90 ns per particle per step**, so a 150-particle step takes about 13 µs. Attraction, with
its longer cutoff, costs more in a dense box. `observe` is O(N); `snapshot` copies four numbers
per particle.

In step 5 the conformance suite found that a step allocated about 16 bytes per particle: V8
did not always inline the boundary function into `step`, so the coordinate it returned was
boxed. It now writes the coordinate into the state's array, with the same arithmetic and the
same numbers, and a step allocates nothing.

## Known limitations

- **Wall-pressure error bars are too large.** Raw wall impulse arrives in hits, so the block
  means of the pressure are anti-correlated and their error bars come out 2–3 times too large
  (P3-D4; [phase 0 spike](../../docs/spikes/phase0.md)). That errs on the safe side;
  `impulseSmooth` mostly removes it.
- **The second-virial theory is a dilute-gas theory.** At the densest setups (300 disks in
  45 σ) the measured pressure is a few per cent above it. That is the theory's limit, not the
  engine's, and the claims that compare with it run where it holds.
- **With attraction the energy error is not second order.** The Lennard-Jones force jumps at
  the cutoff, so each crossing adds an error of first order in the step. The energy still
  holds to $2 \times 10^{-3}$ of the kinetic energy (`lj-energy`), but `energy-order` runs with
  repulsion only.
- **Rare hard collisions.** At the highest temperatures and densities an unusually hard
  collision can jump the energy by about $10^{-3}$, which is why the energy tolerances are
  $5 \times 10^{-3}$ rather than thermo-explore's $2 \times 10^{-3}$.
- **`msd` includes the centre of mass's drift.** The random start leaves a small net momentum,
  conserved in a periodic box, so the laboratory-frame displacement grows by
  $|V_\mathrm{cm}|^2 t^2$ on top of diffusion: about 10 % of `msd` after 60 τ in the
  `diffusion` setup, and up to 39 % (600 seeds). The claim subtracts it; a host measuring
  diffusion from `msd` should too. The engine keeps the net momentum (a decision of
  2026-12-14), so the golden traces are unchanged.
- **Clustering, not a phase transition.** `condensation` shows condensation-like clustering of
  150 disks in a small box, a qualitative finite-size result, not a measured coexistence.
- **The lattice start.** The disks start on a lattice with random velocities, not in
  equilibrium; the claims let them settle for thousands of steps first.
- **Changing d** starts a new run.
- **Snapshots are float32;** the observables are not.

## References

From the shared bibliography ([`bibliography/references.ts`](../../bibliography/references.ts)):

- **alder-wainwright-1959**: molecular dynamics, a gas followed particle by particle.
- **verlet-1967**: the integration scheme, here in its velocity form.
- **wca-1971**: the purely repulsive WCA potential of the disks.
- **lennard-jones-1924**: the Lennard-Jones potential, for attraction.
- **maxwell-1860**: the Maxwell speed distribution.
- **frenkel-smit**: molecular dynamics in practice: cell lists, the virial pressure, thermal
  walls.
- **allen-tildesley**: molecular dynamics of simple liquids and gases.
- **schroeder** (§1.2–1.3, §6.1 and §6.4): the ideal gas, equipartition, the Boltzmann factor
  and the Maxwell distribution.
- **alder-wainwright-1970**: the long-time tail of the velocity autocorrelation function,
  which in 2D prevents a strictly constant diffusion coefficient.
- **einstein-1905**: diffusion, with the mean squared displacement linear in time.

## Physics review

**Reviewed:** 2026-12-14 · `@simengr/particle-lab` 0.1.0 (contract 2) · JRJune

**Status: Approved with notes.** The WCA and shifted-cut Lennard-Jones models, velocity-Verlet
dynamics, thermal walls, the virial and wall-pressure routes, the energy accounting and the
tolerances changed under P3-D10 are accepted. Notes:

- The energy-conservation claims compare the end of each stated run with its start.
- Second-order ledger behaviour applies to WCA mode. Attractive mode carries the documented
  energy bound, because its force is discontinuous at the cutoff.
- The `diffusion` claim uses the centre-of-mass-corrected displacement over the stated finite
  window, while the public `msd` observable stays in the laboratory frame and includes the
  centre of mass's drift.
- The Maxwell–Boltzmann p-values are conservative shape diagnostics, and condensation is a
  qualitative finite-size clustering result.

**Since the review (2026-12-28): the kernel's exact maths** (phase 4, step 1; P4-D1). `sin` and
`cos` now come from the kernel, not from `Math`, so the starting velocities of the equal-speeds
action differ in the last bit. That moved 3 of the 42 golden traces, the ones that use the action.
No claim's tolerance, seed or statement changed, and every claim passes ([the numbers, old and
new](../../docs/spikes/phase4-exact-maths.md)). JRJune confirmed the
measured values and the 200-seed sweep on 2026-12-28 (P4-D9's light re-check).
