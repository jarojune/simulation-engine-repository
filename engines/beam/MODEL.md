# Beam: model card

`@simengr/beam` 0.1.0 · engine contract 2 · physics review: **pending**

Beam computes one straight, uniform beam in bending, held as a cantilever, on two simple supports or
fixed at both ends. A host puts a point load and a uniform load on it and changes them as it runs.
The engine gives three things: the motion, the static deflection under the loads in effect, and the
six lowest natural frequencies with their mode shapes.

It is step 3 of the [phase 6 plan](../../docs/phase-6-plan.md), and the first engine to report
results that do not come from time-stepping. It stays private until phase 5's engines are released.

The manifest ([`src/manifest.ts`](src/manifest.ts)) declares every observable and result, the energy
ledger, the inputs, the snapshot layout, the verified envelope, the measured cost and the
references. This card explains them.

## Equations

$$\rho A\,\frac{\partial^2 w}{\partial t^2} + \beta EI\,\frac{\partial^5 w}{\partial x^4\,\partial t} + EI\,\frac{\partial^4 w}{\partial x^4} = q(t) + P(t)\,\delta(x - a)$$

$w(x, t)$ is the deflection, $EI$ the flexural rigidity, $\rho A$ the mass per unit length, $L$ the
length, $q$ the uniform load and $P$ the point load at $a$. Deflection and both loads are positive in
the same direction, across the beam.

| Support            | Condition at the ends                                     | $\beta_1 L$ |
| ------------------ | --------------------------------------------------------- | ----------- |
| Cantilever         | $w = w' = 0$ at the left; no moment or shear at the right | 1.8751      |
| Simply supported   | $w = 0$ and no moment at both                             | π           |
| Fixed at both ends | $w = w' = 0$ at both                                      | 4.7300      |

- **Natural frequencies.** $\omega_k = (\beta_k L)^2\sqrt{EI/\rho A}\,/L^2$, where $\beta_k L$ are the
  roots of $\cos z\cosh z = -1$ (cantilever), $\sin z = 0$ (simple supports) and
  $\cos z\cosh z = 1$ (fixed ends).
- **Damping** is proportional to stiffness, as in a material whose stress has a part proportional to
  the rate of strain. The param is the first mode's damping ratio, $\zeta_1$, and
  $\beta = 2\zeta_1/\omega_1$. Mode $k$ then has $\zeta_k = \zeta_1\,\omega_k/\omega_1$: the higher
  the mode, the faster it dies.
- **Static deflection.** What the beam would settle to if the loads in effect were held. For a
  cantilever with $P$ at its tip it is $PL^3/3EI$ there.

A run starts at rest: straight, or bent by the param `preload`, a point load that is let go at
$t = 0$.

## Discretisation

- **Space: cubic Hermite elements**, `elements` of them, equal in length, with the deflection and
  slope of each node as unknowns and the consistent mass matrix. Loads act through the shape
  functions, so a point load may sit anywhere, not only at a node.
- **Statics are exact at the nodes,** for any load the engine takes: the deflection under a force or
  couple at a node is itself cubic in each element. Only rounding is left. Between nodes the
  interpolation is not exact; the observables `deflection` and `staticDeflection`, read at the point
  load, are then low by up to $P\ell^3/192EI$, with $\ell$ the element's length.
- **Frequencies come out high** by the factor $1 + (\beta_k\ell)^4/1440$, to leading order. With 16
  elements that is 1.3 × 10⁻⁷ for a cantilever's first mode and 1.8 × 10⁻³ for the sixth mode of a
  beam with fixed ends. They are found once, in `init`, by the kernel's `generalizedEigen`.
- **Time: the average-acceleration Newmark method** (γ = 1/2, β = 1/4), with the loads held through
  each step. With $\bar u$ and $\bar v$ the means of the values before and after a step,
  $u_1 - u_0 = h\bar v$ and $M(v_1 - v_0) = h(f - K\bar u - \beta K\bar v)$. The system is linear and
  has seven diagonals, so each step solves it directly by a band Cholesky factor, kept until the
  timestep or the damping changes.
- **The energy ledger closes by construction.** Over one step $\tfrac12 v^{\mathsf T}Mv + \tfrac12 u^{\mathsf T}Ku$
  changes by exactly $f^{\mathsf T}(u_1 - u_0) - h\beta\,\bar v^{\mathsf T}K\bar v$: the loads' work less the loss.
- **Second order in time.** Mode $k$ swings slow by the factor $1 - (\omega_k h)^2/12$.
- **The timestep** is the first mode's exact period divided by `stepsPerPeriod`.
- **Reproducible on every host.** The engine uses only +, −, ×, ÷ and √, which IEEE 754 fixes, so it
  does not wait for the kernel's exact maths.

## Units

Everything is SI. The params use registry quantities: `EI` (N·m²), `rhoA` (kg/m), `L`, `F` (N),
`qload` (load per unit length, N/m, new in the kernel's registry with this engine), `ratio` and `num`.
Frequencies are angular, `omega` in rad/s. Deflections, velocities and energies are declared by
dimension with their units named, since no registry quantity is a signed deflection or an energy
tally. Slopes and mode shapes are pure numbers.

## Assumptions

- **Slender.** No shear deformation and no rotary inertia (Euler–Bernoulli). Both lower the
  frequencies, more for higher modes and stockier beams.
- **Small deflections.** The theory is linear. For a cantilever bent by a tip load to a tenth of its
  length, the exact deflection is 1.0 % less than the linear one (integrated from the exact
  equation of the bent beam); `diagnostics` reports `large-deflection` past that.
- **Supports that let the ends draw together.** If they are held apart instead, a beam that bends by
  about its own thickness also stretches, and is stiffer than this. The engine cannot warn of it,
  since it is not told the thickness.
- **Uniform and straight,** with no axial load and bending in one plane. Its own weight is not added:
  put $\rho A g$ on as a uniform load to include it.
- **Loads are held through each step.** A host sets them between steps.

## Inputs and envelope

| Input         | Mirrors param | What it does                                                         |
| ------------- | ------------- | -------------------------------------------------------------------- |
| `pointLoad`   | `pointLoad`   | A force across the beam at the param `loadPosition`; −1000 to 1000 N |
| `uniformLoad` | `uniformLoad` | A force per unit length over the whole beam; −1000 to 1000 N/m       |

`loadPosition`, `dampingRatio` and `stepsPerPeriod` also change in place, and the ledger holds through
the change. The beam, its supports, `elements` and `preload` start a new run.

**Results per node or mode** (`results`), in double precision:

| Result              | Length               | What it is                                                                                    |
| ------------------- | -------------------- | --------------------------------------------------------------------------------------------- |
| `positions`         | `elements` + 1       | Each node's distance from the left end, m                                                     |
| `deflections`       | `elements` + 1       | m                                                                                             |
| `slopes`            | `elements` + 1       | dw/dx                                                                                         |
| `velocities`        | `elements` + 1       | m/s                                                                                           |
| `staticDeflections` | `elements` + 1       | m, under the loads in effect                                                                  |
| `frequencies`       | 6                    | rad/s, in increasing order, without damping                                                   |
| `modeShapes`        | 6 × (`elements` + 1) | One mode after another; mode k (from 0) at node i is element k(`elements` + 1) + i. Largest 1 |

**Envelope.** `stepsPerPeriod` from 200, its default. Statics, frequencies and mode shapes are checked
at 8, 16 and 32 elements for every support. Because the equations
are linear and the engine works in pure numbers scaled by $EI$, $\rho A$ and $L$, those three only
scale the results. The motion is checked at the cases the claims name.

`diagnostics` reports `out-of-envelope`, `large-deflection` and `ledger-drift`.

## Ledgers

| Ledger | Balance                                             | Residual  | Bound                          |
| ------ | --------------------------------------------------- | --------- | ------------------------------ |
| energy | E − E₀ = `pointWork` + `uniformWork` − `dissipated` | `balance` | 10⁻¹¹ of `turnover` (rounding) |

`turnover` is $E_0$ plus the size of every transfer since the start. In exact arithmetic the residual
is zero. Rounding enters through the solve, by about $2n^2$ units of roundoff for $n$ elements:
2 × 10⁻¹³ at 32. The worst of 19,558 random runs was 9.3 × 10⁻¹³, and it does not build up: over 10⁶
steps at six settings the residual stayed under 1.4 × 10⁻¹³
([build notes](../../docs/spikes/beam.md), section 3).

## Presets

| Preset                    | What it shows                                                                                   |
| ------------------------- | ----------------------------------------------------------------------------------------------- |
| `released-cantilever`     | A steel strip bent by 20 N at its tip and let go: it rings at 8.4 Hz and dies away              |
| `sudden-load`             | 100 N put on the middle of a simply supported strip at once: nearly twice the static deflection |
| `uniform-load-fixed-ends` | 500 N/m on a strip with fixed ends, heavily damped: it comes to rest within about ten swings    |

All three use the default beam, a steel strip 1 m × 50 mm × 10 mm: EI = 875 N·m² (E = 210 GPa) and
ρA = 3.925 kg/m (7,850 kg/m³).

## Claims

Each claim is a test tagged `@claim:beam/<id>`. Its measured error and tolerance go to
`verification/verification.json`, which ships in the package. Each tolerance's error analysis is
beside its test; [the build notes](../../docs/spikes/beam.md) list the margins.

| Class              | Claim                 | Statement                                                                                                          | Tolerance                                            |
| ------------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| Exact              | `static-point-load`   | Static deflection at every node under a point load at, between and near nodes, each support, 8, 16 and 32 elements | 4n⁴ × 2⁻⁵³ of the largest deflection                 |
| Exact              | `static-uniform-load` | The same under a uniform load                                                                                      | 4n⁴ × 2⁻⁵³ of the largest deflection                 |
| Exact limit        | `settles`             | A damped beam under both loads comes to rest on the exact static deflection, each support                          | As above, + 10⁻¹¹                                    |
| Analytic           | `natural-frequencies` | The first six natural frequencies, each support, 8, 16 and 32 elements                                             | (β_k ℓ)⁴/1440 relative, + the eigensolver's rounding |
| Analytic           | `mode-shapes`         | The first six mode shapes at the nodes, the same cases                                                             | (β_k ℓ)⁴/1440 of the largest deflection, + rounding  |
| Analytic           | `sudden-load`         | Midspan motion of an undamped, simply supported beam after a sudden load, over three periods, against the series   | Each mode's share times the phase it loses, summed   |
| Convergence        | `frequency-order`     | The third frequency's error falls as the fourth power of the element length, each support                          | order 4 ± 0.05                                       |
| Convergence        | `time-order`          | The motion's error falls as the square of the timestep, each support                                               | order 2 ± 0.01                                       |
| Conservation       | `energy-ledger`       | E − E₀ = pointWork + uniformWork − dissipated over 60 random runs with changing loads                              | 10⁻¹¹ of the turnover                                |
| Independent routes | `ringing`             | A released beam rings at the frequency, and dies at the rate, of the eigensolver's first mode, each support        | 10⁻⁶ relative                                        |
| Independent routes | `ross`                | Six frequencies agree with ROSS's beam elements on 18 shafts                                                       | Both eigensolvers' stated rounding                   |
| Independent routes | `pychrono`            | Agrees with Project Chrono's traces of every preset over 5 periods, deflection and velocity at the load            | The sum of both methods' error estimates             |

**Statistical claims do not apply:** the engine is deterministic and draws no random numbers.
**Reference-data claims do not apply:** the engine claims no property of a real material; EI and ρA are
whatever the host sets.

`ringing` compares two parts of this engine with each other: the timestepper and the eigensolver,
which build their matrices from the same element. `ross` and `pychrono` compare it with other
people's code. ROSS uses the same element, so it checks the arithmetic, not the method; the exact
roots check the method. Chrono lumps the mass at the nodes, so its frequencies approach the exact ones
from the other side; its traces are extrapolated from 64 and 128 elements
([`reference/`](reference/README.md)). Both take the same steps in time, so `pychrono` does not test
the timestep's error: `sudden-load` and `time-order` do. These are checks against theory and other
codes, not against measurements of a real beam.

## Cost

Measured with `pnpm cost:engine beam` on an Intel Xeon 2.30 GHz cloud VM (4 vCPUs), Linux 6.18, Node
22.24.0: **44–81 ns per element per step**, so about 1 µs a step for 16 elements. `init` finds the
modes: 0.2 ms with 8 elements, 0.8 ms with 16 and 5 ms with 32.

## Known limitations

- **Higher modes lag.** At the default 200 steps a period of the first mode, a cantilever's first mode
  swings slow by 0.008 %, its second by 0.3 % and its third by 2.5 %. The frequencies reported in
  `results` do not have this error, since they do not come from the timestep. Raise `stepsPerPeriod`
  when the motion of higher modes matters.
- **The highest modes do not die as they should.** With damping, modes far too fast for the timestep
  change sign each step and shrink slowly, instead of vanishing at once. They hardly show in the
  deflection. In the velocity they left up to 3 × 10⁻⁶ of the first mode's scale after 40 periods, on a
  cantilever of 32 elements with ζ₁ = 0.1.
- **Damping of one kind.** Proportional to stiffness only: no air drag, joints or friction.
- **Six modes,** in `results` whatever the element count, and undamped.
- **At most 32 elements.** Finer would make the low frequencies worse, not better: rounding in the
  eigensolver grows as the fourth power of the count ([notes](../../docs/spikes/eigensolver.md)).
- **Slow once at rest.** An unloaded beam left going for a long time decays into subnormal numbers, and a step
  then takes much longer.
- **No bending moment or shear force** is reported, so the engine does not say whether a beam is
  overstressed.

## References

From the shared bibliography ([`bibliography/references.ts`](../../bibliography/references.ts)):

- **rao-vibrations** (ch. 8 and 12): the lateral vibration of beams, its frequency equations and mode
  shapes, and the beam finite element.
- **newmark-1959** (the paper as a whole): the time integration.
- **tasora-chrono** (the paper as a whole): Project Chrono, whose traces the `pychrono` claim compares
  against.
- **timbo-ross** (the paper as a whole): ROSS, whose beam matrices the `ross` claim compares against.

## Physics review

**Status: pending.** No review has been made. The reviewer's guide comes with the gallery page, in the
next part of step 3; who reviews is the owner's to decide when it is ready (phase 6 plan, section 7).
