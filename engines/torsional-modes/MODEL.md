# Torsional Modes: model card

`@simengr/torsional-modes` 0.1.0 · engine contract 2 · physics review: **pending**

Torsional Modes computes how a shaft line twists: rotors in a row, joined by elastic shafts and by
gears. It gives the line's natural frequencies and mode shapes, the running speeds at which torques
that come round with its turning meet them (the critical speeds), and the torque those set swinging
in each shaft. A host describes the line, sets the running speed and changes it at will.

It is step 4 of the [phase 6 plan](../../docs/phase-6-plan.md), and the first engine without time
([ADR 0031](../../docs/adr/0031-steady-engines.md)): a step evaluates the line for the speed and
damping in effect, and repeating it changes nothing but the clock.

The manifest ([`src/manifest.ts`](src/manifest.ts)) declares every observable and result, the line's
schema and four examples, the ledger, the input, the snapshot layout, the verified envelope, the
measured cost and the references. This card explains them.

## Equations

**The line.** Inertia $i$ has moment of inertia $J_i$ and turns at $g_i$ times the speed of the
first inertia in the model, as the gears between them fix. A gear of ratio $n$ holds
$\omega_{from} = n\,\omega_{to}$; $n$ is negative when its wheels turn opposite ways. A spring of
stiffness $k$ between $a$ and $b$ carries the torque $k(\theta_a - \theta_b)$.

**Referred to the first inertia,** $\theta_i = g_i q$, where $q$ is the same for inertias a gear
joins. Each rigid group $G$ then has the inertia $M_G = \sum J_i g_i^2$, and each spring the
stiffness $k g_s^2$:

$$M\ddot q + C\dot q + Kq = f$$

- **Natural frequencies and modes:** $K\varphi_k = \omega_k^2 M\varphi_k$. The line is free at both
  ends, so it also turns as a whole, at $\omega = 0$. That mode twists nothing and is left out of
  every result. There remains one mode for each spring.
- **Orders.** An order is a torque $T\sin wt$ on one inertia, with a fixed number $e$ of cycles in
  each turn **of that inertia**. At a running speed $\Omega$ of the first inertia,
  $w = e\,|g|\,\Omega$.
- **Critical speeds:** $\Omega = \omega_k / (e\,|g|)$, one for each order and mode.
- **Damping** is one ratio $\zeta$ for every mode: $C$ is the matrix for which
  $\varphi_j^{\mathsf T}C\varphi_k$ is $2\zeta\omega_k$ when $j = k$ and zero otherwise, with
  $\varphi_k^{\mathsf T}M\varphi_k = 1$.
- **The forced response** is then a sum over modes. For a torque $T$ on inertia $a$, spring $s$
  twists by

$$\sum_k \frac{g_a\varphi_{ka}\,(\Delta\varphi_k)_s\;T}{\omega_k^2 - w^2 + 2i\zeta\omega_k w}$$

whose size is the amplitude. Each order is taken alone. `springTorques` **adds the amplitudes of all
the orders**: the most the vibratory torque can reach whatever their phases, which the model does
not hold.

With two inertias, $\omega^2 = k(1/J_1 + 1/J_2)$. At a critical speed the one-spring line's twist is
$1/2\zeta$ times what the same torque does at low speed.

## Discretisation

None: the line is lumped as the host describes it, so there is no mesh and no timestep to refine.

- **Modes** come from the kernel's `generalizedEigen` (a Cholesky factor of $M$, then Jacobi
  rotations), once, in `init`. They depend on the line alone.
- **The error in $\omega^2$ is absolute**, at most the eigensolver's stated resolution,
  $8\sqrt n\,2^{-52}$ times the largest $\omega^2$, for $n$ rigid groups. So a line with one very
  stiff spring beside a very soft one loses digits in its low modes. `diagnostics` reports
  `poorly-resolved-mode` when that is more than 10⁻⁶ of the first mode's $\omega^2$, and
  `unresolved-mode`, an error, when it swallows a mode.
- **A spring's twist in a mode** is the difference of two angles, which loses digits across a stiff
  spring. It also follows from $\omega^2$ times the inertia-weighted angles on one side of the
  spring, over its stiffness. The engine takes whichever sums the smaller torques.
- **Signs.** A mode's sign is arbitrary. The eigensolver's rule fixes it ([build
  notes](../../docs/spikes/eigensolver.md), section 2): of the rigid groups, each weighed by
  $\sqrt{M_G}$, the first within 0.1 % of the largest is positive, in the first inertia's sense of
  turning.
- **Reproducible on every host.** Only +, −, ×, ÷ and √ are used, which IEEE 754 fixes.

## Units

Everything is SI: kg·m², N·m/rad, N·m, rad, rad/s and W. Speeds are `angvel` and frequencies
`omega`, both in rad/s: 100 rad/s is 955 turns a minute, and 15.9 Hz. Inertias and stiffnesses in
the model are **at their own shaft's speed**, not referred. So are the twists, the torques and the
angles of a mode shape. Torque amplitudes are half of peak to peak.

## Assumptions

- **Rigid rotors on springs without inertia.** A shaft's own inertia has to be shared out among the
  inertias at its ends. That is good while the highest frequency of interest is well below the
  shaft's own first: a long plain shaft needs several inertias along it.
- **Rigid gear teeth, always in mesh.** No give in the teeth, no backlash and no error of
  transmission. A real mesh's give lowers the frequencies, and a lightly loaded gear that rattles is
  not linear.
- **Linear springs.** Rubber couplings stiffen with load and lose more than one $\zeta$ can say.
- **One damping ratio for every mode.** It is a guess the host makes, not a result. Away from a
  critical speed it hardly matters; at one, the torque goes as $1/\zeta$.
- **Free at both ends,** turning at a steady mean speed. Nothing else holds the line.
- **Twist only,** with no coupling to bending or to movement along the shaft.

## Inputs and envelope

| Input   | Mirrors param | What it does                                         |
| ------- | ------------- | ---------------------------------------------------- |
| `speed` | `speed`       | Running speed of the first inertia, 0 to 5,000 rad/s |

Every param changes in place. `dampingRatio` is 0.001 to 0.2. `rangeLow` and `rangeHigh` are the
ends of the speeds the line is meant to run at, in either order. `margin` is how close to a critical
speed counts as too close, as a fraction of that critical speed.

**The model** is a shaft line: `inertias`, `springs`, `gears` and `orders`, each with an `id`. The
first inertia sets what "running speed" means, and may be anywhere along the line. `checkLine`
refuses, with the element at fault: an id used twice, a name that is no inertia, a spring or gear
from an inertia to itself, a loop, a branch (an inertia with more than two springs and gears), and
an inertia joined to nothing.

**Results**, in double precision, with $n_s$ springs and so $n_s$ modes:

| Result             | Length           | What it is                                                                      |
| ------------------ | ---------------- | ------------------------------------------------------------------------------- |
| `speedRatios`      | inertias         | Speed over the first inertia's, sign included                                   |
| `frequencies`      | $n_s$            | rad/s, in increasing order, without damping                                     |
| `modeShapes`       | $n_s$ × inertias | One mode after another: mode k at inertia i is k × inertias + i. Largest size 1 |
| `criticalSpeeds`   | orders × $n_s$   | rad/s, of the first inertia: order j and mode k is j × $n_s$ + k                |
| `orderFrequencies` | orders           | rad/s, at the running speed                                                     |
| `orderTorques`     | orders × $n_s$   | N·m, the amplitude in spring s under order j alone: j × $n_s$ + s               |
| `springTorques`    | $n_s$            | N·m, the orders' amplitudes added up                                            |
| `springTwists`     | $n_s$            | rad, the same                                                                   |

All are in step with the settings in effect from `init` on, before any step too.

**A critical speed is listed whether or not its order excites its mode.** An order that acts at a
node of the mode, where the mode shape is 0, does nothing there. `orderTorques` at that speed shows
how much it matters.

**Envelope.** Inertias from 10⁻³ to 10⁴ kg·m² and stiffnesses from 10 to 10⁹ N·m/rad, in lines of 2
to 50 inertias. The random lines of the claims span 10⁻² to 10² kg·m², 10³ to 10⁶ N·m/rad and gear
ratios from 0.2 to 5. What limits the accuracy is the spread within one line, which
`poorly-resolved-mode` watches. No claim compares the engine with measurements of a real machine.

`diagnostics` reports `near-critical-speed` (the running speed is within the margin of one),
`critical-speed-in-range` (information: which ones the operating range meets),
`poorly-resolved-mode`, `unresolved-mode`, `out-of-envelope` and `ledger-drift`.

## Ledgers

| Ledger | Balance                                                  | Residual       | Bound                           |
| ------ | -------------------------------------------------------- | -------------- | ------------------------------- |
| power  | Σ ½ T w \|θ\| sin(lag) = Σ ζ ω_k w² \|q_k\|², each order | `powerBalance` | 10⁻¹² of `powerLost` (rounding) |

Over a cycle, the mean power an order puts in where it acts is what the damping of every mode takes
out. Each order is taken alone and the powers are added, which is exact when no two orders swing at
the same frequency. All the terms are positive, so nothing cancels, and the sums' rounding is at
most about a unit for each of 50 orders × 49 modes: 5 × 10⁻¹³.

**No ledger covers the frequencies or the mode shapes.** Nothing flows or is conserved in them.
Their orthogonality and Holzer's method check them instead (Claims).

## Presets

| Preset               | What it shows                                                                                |
| -------------------- | -------------------------------------------------------------------------------------------- |
| `pump-clear`         | A motor and pump running clear of both critical speeds: no warnings                          |
| `engine-at-critical` | An engine and generator 5 % above the speed at which the second order meets the coupling     |
| `geared-compressor`  | A gear that speeds up four times: one mode, met at two running speeds by two "once a turn"s  |
| `ship-propeller`     | Two gears in a row, and a four-bladed propeller whose order meets a mode at the top of range |

The lines are illustrations. Their numbers are made up, of a size such machines have.

## Claims

Each claim is a test tagged `@claim:torsional-modes/<id>`. Its measured error and tolerance go to
`verification/verification.json`, which ships in the package. Each tolerance's error analysis is
beside its test; [the build notes](../../docs/spikes/torsional-modes.md) list the margins.
"Resolution" is the eigensolver's, above. ρ is the error it allows in a mode's shape: the resolution
over the smallest distance between two ω², + 10⁻¹³. J is the inertia the order acts on, M the whole
line's and m that on the lighter side of the spring, all referred to the first inertia.

| Class              | Claim                 | Statement                                                                                                                                                                 | Tolerance                                                                         |
| ------------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Analytic           | `closed-forms`        | The frequencies of 900 random lines of two inertias, a spring and a gear pair, and three inertias with a gear pair in the middle                                          | The resolution in ω², + 20 units of rounding                                      |
| Analytic           | `one-spring-response` | The twist of 300 random geared lines with one spring, from no speed through resonance to ten times it, ζ 0.001 to 0.2                                                     | 50 units of rounding, over ζ                                                      |
| Analytic           | `critical-speeds`     | A spring's torque peaks at √(1 − 2ζ²) of the critical speed, for orders on either side of a gear                                                                          | 10⁻⁷ ζ relative: what comparing amplitudes can resolve                            |
| Exact limit        | `static-twist`        | At no speed each spring carries the torque that speeds up the inertias beyond it; at a thousandth of ω₁ the response is within (w/ω₁)² + 2ζw/ω₁ of that; 200 random lines | 1.01 × that of the modes' parts, sizes added, + 2 T ρ √(m/J) for each mode        |
| Conservation       | `power`               | The orders put in the power the damping takes out, on every example and 200 random lines, at every critical speed and between                                             | 440 units of rounding                                                             |
| Conservation       | `orthogonality`       | Every two modes are orthogonal in the inertias, the line turning as a whole among them, on 200 random lines                                                               | Cosine 10⁻¹³; with the whole line, + resolution / ω²                              |
| Independent routes | `holzer`              | Holzer's method, which carries angle and torque from inertia to inertia, finds every frequency and no other, on 200 random lines of up to 20 inertias                     | Twice the resolution in ω²                                                        |
| Independent routes | `equations-of-motion` | The response balances the torques on each side of every spring, worked out from the line as described and not from the matrices, on 200 random lines                      | 2 T ρ √(M/J) (w² + ω²)/\|ω² − w² + 2iζωw\| for each mode, + 200 units of rounding |
| Independent routes | `ross`                | Every frequency of the four example lines, against ROSS's shaft and disc elements with the gear ratios imposed                                                            | Twice the resolution in ω²                                                        |
| Independent routes | `driveline-ringing`   | The modes and frequencies give the motion that Driveline steps through in time, for three lines let go from a twist, one of them geared, over 2,000 steps                 | 8 units of rounding a step                                                        |
| Independent routes | `driveline-response`  | The twist's swing and lag are those Driveline settles to under a swinging torque, for two lines with one spring, below, near and above resonance                          | 10⁻¹⁰ relative                                                                    |

**Driveline's timestep does not blur its two claims.** Its midpoint rule turns a mode by
$2\arctan(\omega h/2)$ a step instead of $\omega h$, exactly, so the comparison allows for that and
only rounding is left.

**Convergence claims do not apply:** there is no mesh, timestep or iteration count to refine.
**Statistical claims do not apply:** the engine draws no random numbers. **Reference-data claims do
not apply:** the engine holds no data about real machines; the line is whatever the host describes.

## Cost

Measured with `pnpm cost:engine torsional-modes` on an Intel Xeon 2.30 GHz cloud VM (4 vCPUs),
Linux 6.18, Node 22.24.0. A step takes 0.08 µs for the motor and pump, 0.5 µs for the engine and
generator, and 29 µs for 50 inertias with 10 orders: **2–44 ns for each order, mode and spring**,
the high figure where there is only one spring. `init` finds the modes in 6–31 µs over the presets,
and about 1 ms for 50 inertias. `observe` takes 0.02–0.08 µs and `snapshot` 0.8–3 µs.

## Known limitations

- **Straight lines only.** No branches (a power take-off, two engines on one gear), no loops and no
  planetary gears.
- **No end held still.** A very large inertia at the end comes close, at the cost of digits in the
  low modes.
- **Every order's torque is constant.** Real ones change with speed and load: set them for the speed
  of interest.
- **No phases between orders.** An engine's cylinders fire in turn, so their torques partly cancel.
  `springTorques` adds amplitudes and cannot show that. Combine the cylinders into one order with
  the right amplitude first, or read the sum as an upper bound.
- **Only torques that follow the speed.** A torque at a fixed frequency, such as an electric motor's
  at twice the mains, or a short circuit, is not an order and is not screened.
- **Steady running only.** Passing through a critical speed quickly builds up less than the steady
  response there. Driveline steps lines through time.
- **Not a strength check.** It gives torque amplitudes, not stresses, fatigue or allowable limits.
  The margin is the host's choice, not a standard's.

## References

From the shared bibliography ([`bibliography/references.ts`](../../bibliography/references.ts)):

- **rao-vibrations** (ch. 5 and 6): the natural frequencies of two- and three-inertia torsional
  systems, the reduction of a geared system to one shaft, and the response of a damped system as a
  sum over its modes.
- **timbo-ross**: ROSS, whose elements the `ross` claim compares against.

## Physics review

Pending. The [reviewer's guide](../../docs/torsional-modes-physics-review.md) lists what to read and
the points to judge. The owner records the review here (ADR 0019); an engine outside the owner's
field records its outside reviewer's name, expertise and date as well (P4-D11).
