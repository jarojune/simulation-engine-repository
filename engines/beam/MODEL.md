# Beam: model card

`@simengr/beam` 0.2.0 · engine contract 2 · physics review: **approved with notes** for 0.1.0;
the static forces added since are **approved** (JRJune, 2027-01-01)

Beam computes one straight, uniform beam in bending, held as a cantilever, on two simple supports or
fixed at both ends. A host puts a point load and a uniform load on it and changes them as it runs.
The engine gives the motion; what the loads in effect do once the beam is at rest, which is the static
deflection, bending moments, shear forces and support reactions; and the six lowest natural
frequencies with their mode shapes.

It is step 3 of the [phase 6 plan](../../docs/phase-6-plan.md), and the first engine to report
results that do not come from time-stepping. It was first released with kernel 0.4.0.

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

**Supports.** Simple supports are a pin at one end and a roller at the other, which slides along the
beam. Fixed ends hold the deflection and the slope, and nothing along the beam. So no support
stretches the beam as it bends (see Assumptions).

- **Damping** is proportional to stiffness: the Kelvin–Voigt idealisation, a material whose stress has
  a part proportional to the rate of strain. The param is the first mode's damping ratio, $\zeta_1$,
  and $\beta = 2\zeta_1/\omega_1$. Mode $k$ then has $\zeta_k = \zeta_1\,\omega_k/\omega_1$, so the
  higher the mode, the more it is damped. The ratio to multiply $\zeta_1$ by, with 16 elements:

  | Support            | Mode 1 | Mode 2 | Mode 3 | Mode 4 | Mode 5 | Mode 6 |
  | ------------------ | ------ | ------ | ------ | ------ | ------ | ------ |
  | Cantilever         | 1      | 6.27   | 17.55  | 34.39  | 56.87  | 84.99  |
  | Simply supported   | 1      | 4.00   | 9.00   | 16.00  | 25.02  | 36.05  |
  | Fixed at both ends | 1      | 2.76   | 5.41   | 8.94   | 13.36  | 18.67  |

  At 1 or more, a mode does not swing at all. With $\zeta_1$ = 0.1, a cantilever's third mode is at
  175 % of critical damping. Real structures rarely follow this rule over many modes: fit $\zeta_1$ to
  the first mode and treat the higher modes' damping as a consequence of the model.

- **Static deflection.** What the beam would settle to if the loads in effect were held. For a
  cantilever with $P$ at its tip it is $PL^3/3EI$ there.

- **Static forces.** The bending moment $M$, the shear force $V$ and the support reactions, for the beam
  at rest on that static deflection. Equilibrium gives $M' = V$ and $V' = -q$, and $V$ falls by $P$
  across the point load. They do not depend on $EI$ or $\rho A$.

**Signs of the forces.** With $x$ from the left end and $w$ positive the way positive loads push:

| Force                                    | Acts on                                            | Positive                                                    |
| ---------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------- |
| Moment $M = -EI\,w''$                    | Both sides of a cut, equal and opposite            | The way a positive load bends a beam on two simple supports |
| Shear $V = M'$                           | The part left of a cut, from the part on its right | The way positive loads push                                 |
| Reaction (`staticReactions`)             | The beam, from a support                           | Against positive loads: the two add up to $P + qL$          |
| Support couple (`staticReactionCouples`) | The beam, from a support                           | Against a positive slope                                    |

Positive shear and moment, $V' = -q$ and $M' = V$ are the usual ones of structural analysis
(hibbeler-structural, ch. 4), drawn with positive loads downwards. Just inside the ends, for reactions
$R$ and couples $C$: $M(0) = -C_0$, $M(L) = C_L$, $V(0^+) = R_0 - P_0$ and $V(L^-) = P_L - R_L$, where
$P_0$ and $P_L$ are the point load if it sits on that end, and 0 if not.

**A load on an end of the beam** goes straight into the support, if there is one. 100 N on the right
simple support gives $R_L$ = 100 N and no shear in the span. `staticShearsAtLoad` still has two sides:
the outer one, where there is no beam, is $R_0$ at the left end or $-R_L$ at the right, here −100 N.
The extremes look only inside the beam, so they leave it out.

With fixed ends, $C_0 = Pab^2/L^2 + qL^2/12$ and $C_L = -Pa^2b/L^2 - qL^2/12$, with $b = L - a$.
About the left end, $C_0 + C_L + R_L L = Pa + qL^2/2$. Three cases to read the signs by:

| Case                         | Moments                                   | Reactions                           |
| ---------------------------- | ----------------------------------------- | ----------------------------------- |
| Cantilever, $P$ at its tip   | $-PL$ at the support, 0 at the tip        | $R_0 = P$, $C_0 = PL$               |
| Simple supports, $P$ midspan | $PL/4$ under the load                     | $P/2$ each                          |
| Fixed ends, $q$              | $-qL^2/12$ at the ends, $qL^2/24$ midspan | $qL/2$ each, $C_0 = -C_L = qL^2/12$ |

A run starts at rest: straight, or bent by the param `preload`, a point load that is let go at
$t = 0$.

## Discretisation

- **Space: cubic Hermite elements**, `elements` of them, equal in length, with the deflection and
  slope of each node as unknowns and the consistent mass matrix. Loads act through the shape
  functions, so a point load may sit anywhere, not only at a node.
- **Statics are exact at the nodes,** for any load the engine takes: the deflection under a force or
  couple at a node is itself cubic in each element. Only rounding is left. Between nodes the
  interpolation is not exact. `staticDeflection`, read at the point load, misses the exact static value
  by at most $|P|\ell^3/192EI + |q|\ell^4/384EI$ plus rounding, with $\ell$ the element's length. At
  the distance $x$ into an element, the uniform load's part is $q\,x^2(\ell-x)^2/24EI$. For example,
  a strip with fixed ends and 8 elements under 500 N/m, read at L/16, gives 81.380 µm where the
  exact value is 81.744 µm. **This bound is for the static reading only.** The error of the moving
  `deflection` also has the timestep's and the higher modes' parts (Known limitations).
- **Static forces are exact too,** up to rounding, at every point. Each element's end forces are its
  stiffness times its nodes' static deflections and slopes, less the nodal shares of the loads it
  carries. The forces inside it follow from equilibrium with those loads. Taking $EI\,w''$ from the
  cubic instead would be wrong by $q\ell^2/12$ at an element's ends under a uniform load.
  A load within 10⁻¹² of an element's length of a node counts as at the node.
- **Frequencies come out high** by the factor $1 + (\beta_k\ell)^4/1440$, to leading order. With 16
  elements that is 1.3 × 10⁻⁷ for a cantilever's first mode and 1.8 × 10⁻³ for the sixth mode of a
  beam with fixed ends. The mode shapes do better at the nodes: their error falls as the sixth power
  of the element's length, and on simple supports is only rounding.
  Both are found once, in `init`, by the kernel's `generalizedEigen`.
- **Time: the average-acceleration Newmark method** (γ = 1/2, β = 1/4), with the loads held through
  each step. With $\bar u$ and $\bar v$ the means of the values before and after a step,
  $u_1 - u_0 = h\bar v$ and $M(v_1 - v_0) = h(f - K\bar u - \beta K\bar v)$. The system is linear and
  has seven diagonals, so each step solves it directly by a band Cholesky factor, kept until the
  timestep or the damping changes.
- **The energy ledger closes by construction.** Over one step $\tfrac12 v^{\mathsf T}Mv + \tfrac12 u^{\mathsf T}Ku$
  changes by exactly $f^{\mathsf T}(u_1 - u_0) - h\beta\,\bar v^{\mathsf T}K\bar v$: the loads' work less the loss.
- **Second order in time.** A step $h$ turns an undamped mode by $2\arctan(\omega_k h/2)$ where the exact
  angle is $\omega_k h$, so mode $k$ swings slow by about $(\omega_k h)^2/12$ while that is small. Its
  amplitude does not change.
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
- **Small deflections and slopes.** The theory is linear, and `diagnostics` gives two warnings. Each
  looks at the beam as it is and as it would rest under the loads in effect, inside elements as well
  as at nodes, and in either direction.
  - `large-deflection`: more than 0.10 L from straight. For a cantilever with a load at its tip, the
    exact deflection there is 1.0 % less than the linear one (integrated from the exact equation of
    the bent beam). That figure belongs to that case only.
  - `large-slope`: |dw/dx| more than 0.15. The linear curvature is then 3.4 % too large at that place.
    A short wave reaches it while the deflection is small: a sixth sine mode of amplitude 0.02 L has
    a slope of 0.377. On simple supports and fixed ends the slope warning comes first, at a static
    deflection of about L/20; for a cantilever with a tip load both start at the same load.

  Both are advice, and the run goes on. **No warning is not evidence that the model fits a real beam:**
  the engine cannot see its thickness, its axial supports, its joints or its material.

- **No stretching.** A real beam whose ends cannot draw together also stretches as it bends, and is
  stiffer than this once it bends by an amount comparable to its thickness. As a guide, take a
  rectangular beam of thickness t, bent to a half sine of height w between pins that cannot move. Its
  secant stiffness, the whole load over the whole deflection, is about 1 + 3(w/t)² times the linear one:
  17 % more at 2.38 mm on a 10 mm strip. So it takes 17 % more load to reach that deflection. The tangent
  stiffness, for a small further load, grows three times as fast, as 1 + 9(w/t)²: 51 % more there.
  The engine cannot warn of it, since EI and ρA fix neither the thickness nor the axial stiffness.
- **Uniform and straight,** with no axial load and bending in one plane.
- **Deflection is measured from equilibrium without the loads.** The beam's own weight is not added. The
  equations are linear, so weight only shifts the position the beam moves about: read a deflection as
  measured from the sagged beam. To see the sag itself, put $\rho A g$ on as the uniform load. The run
  starts straight, so that sets the beam moving about its sagged position until damping settles it.
- **Loads are held through each step.** A host sets them between steps.

## Inputs and envelope

| Input         | Mirrors param | What it does                                                         |
| ------------- | ------------- | -------------------------------------------------------------------- |
| `pointLoad`   | `pointLoad`   | A force across the beam at the param `loadPosition`; −1000 to 1000 N |
| `uniformLoad` | `uniformLoad` | A force per unit length over the whole beam; −1000 to 1000 N/m       |

`loadPosition`, `dampingRatio` and `stepsPerPeriod` also change in place, and the ledger holds through
the change. The beam, its supports, `elements` and `preload` start a new run.

**Results per node or mode** (`results`), in double precision:

| Result                         | Length               | What it is                                                                                                          |
| ------------------------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `positions`                    | `elements` + 1       | Each node's distance from the left end, m                                                                           |
| `deflections`                  | `elements` + 1       | m                                                                                                                   |
| `slopes`                       | `elements` + 1       | dw/dx                                                                                                               |
| `velocities`                   | `elements` + 1       | m/s                                                                                                                 |
| `staticDeflections`            | `elements` + 1       | m, under the loads in effect                                                                                        |
| `staticMoments`                | 2 × `elements`       | N·m, at both ends of each element: element e (from 0) has its left end at 2e, its right at 2e + 1                   |
| `staticShears`                 | 2 × `elements`       | N, in the same order. A point load at a node is the jump from 2e − 1 to 2e                                          |
| `staticMomentsAtLoad`          | 2                    | N·m, just left and just right of the point load; equal but for rounding                                             |
| `staticShearsAtLoad`           | 2                    | N, just left and just right of it. With the load at an end of the beam, the outer value is what the support carries |
| `staticReactions`              | 2                    | N, at the left end, then the right; 0 at a free end                                                                 |
| `staticReactionCouples`        | 2                    | N·m, the same; 0 where the support lets the beam turn                                                               |
| `staticMomentExtremes`         | 2                    | N·m, the least, then the greatest, anywhere along the beam, signs counted                                           |
| `staticMomentExtremePositions` | 2                    | m, where they are                                                                                                   |
| `staticShearExtremes`          | 2                    | N, as for the moment, between the ends of the beam                                                                  |
| `staticShearExtremePositions`  | 2                    | m, where they are                                                                                                   |
| `frequencies`                  | 6                    | rad/s, in increasing order, without damping                                                                         |
| `modeShapes`                   | 6 × (`elements` + 1) | One mode after another; mode k (from 0) at node i is element k(`elements` + 1) + i. Largest 1                       |

The loads in effect set every `static…` result, before the first step too.

**Where an extreme is.** The places looked at are both ends of every element, both sides of a point load
inside the beam, and, for the moment, the places where V = 0. The extreme among them is found first.
The place reported is the leftmost whose force is within 10⁻⁹ of the field's largest size of that
extreme, and the value reported is the force there. So a shear that is constant up to the load is
reported at the start of that stretch. Where a force is nearly flat, the place depends on the mesh, and a
place close to the edge of the tie can be decided by rounding, which at 32 elements reaches about a
tenth of the tie. A place where V = 0 is found
by dividing by q, so under a very small uniform load it is out by the rounding of V over q. The force
reported is right to rounding in each case. A force that should be zero, such as the moment at a pin, comes out as rounding, not as 0.

**Envelope.** `stepsPerPeriod` from 200, its default. That is meant for motion the first mode
dominates; Known limitations says what to do otherwise. A param inside its range is permitted, which
is not the same as checked for accuracy:

| What                          | Where it has been checked                                                                                                                                                                   |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Permitted values              | Each param's and input's range in the manifest                                                                                                                                              |
| Energy ledger, finite outputs | Random runs over every range, below the envelope too, and 192 corners of the ranges under zero, reversed and opposing loads                                                                 |
| Scaling with EI, ρA and L     | 27 beams at the ends and middle of the three ranges, each support. It needs the same mesh, supports, load position, damping ratio and steps a period, and loads that bend by the same w/L   |
| Accuracy, statics and modes   | Exact solutions, each support, 8 to 32 elements                                                                                                                                             |
| Accuracy, motion              | The lag of modes 1 to 6 on each support; damped decay of three modes; a sudden load on simple supports at 200, 400, 800 and 10,000 steps a period; Project Chrono's traces of three presets |
| Measurements of a real beam   | None                                                                                                                                                                                        |

`diagnostics` reports `out-of-envelope`, `large-deflection`, `large-slope` and `ledger-drift`.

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

All three use the default beam, a steel strip 1 m × 50 mm × 10 mm that bends about its weak axis,
through its 10 mm thickness: EI = 875 N·m² (E = 210 GPa) and ρA = 3.925 kg/m (7,850 kg/m³). The largest
static deflections are 7.62 mm, 2.38 mm and 1.49 mm. The damping ratios (0.02 by default, and 0.10 in
the last) are chosen to show the motion, not measured on a strip; steel's own damping is far lower.
The strip's weight, 38.49 N/m, is left out: it would add 5.50 mm of sag at the cantilever's tip.

## Claims

Each claim is a test tagged `@claim:beam/<id>`. Its measured error and tolerance go to
`verification/verification.json`, which ships in the package. Each tolerance's error analysis is
beside its test, and says where a tolerance is an empirical allowance instead.
[The build notes](../../docs/spikes/beam.md) and the
[reviewer's guide](../../docs/beam-physics-review.md) list the margins.

| Class              | Claim                  | Statement                                                                                                                                                                                                                                                                                         | Tolerance                                                                                                |
| ------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Exact              | `static-point-load`    | Static deflection at every node under a point load at, between and near nodes, each support, 8, 16 and 32 elements                                                                                                                                                                                | 4n⁴ × 2⁻⁵³ of the largest deflection                                                                     |
| Exact              | `static-uniform-load`  | The same under a uniform load                                                                                                                                                                                                                                                                     | 4n⁴ × 2⁻⁵³ of the largest deflection                                                                     |
| Exact              | `static-between-nodes` | Between nodes the static reading falls short by the amount predicted, and by less than the bound above; point, uniform and opposing loads, each support, 8, 13 and 32 elements                                                                                                                    | 4n⁴ × 2⁻⁵³ of the deflection                                                                             |
| Exact              | `static-moment-shear`  | Static moment and shear at both ends of every element and on both sides of the point load, against support equilibrium and the fixed-end couples; point, uniform, combined and opposing loads, the point load at seven places, both ends of the beam among them; each support, 8 to 32 elements   | 4n⁴ × 2⁻⁵³ of F = \|P\| + \|q\|L (moments: of FL), an empirical allowance for rounding                   |
| Exact              | `static-reactions`     | The force and couple of each support, in the same cases                                                                                                                                                                                                                                           | The same                                                                                                 |
| Exact              | `static-extremes`      | The least and greatest moment and shear, and their places, are those of a search of the closed forms, with V = 0 solved on each side of the load; the value is the exact force at its place, and no point of a fine grid goes beyond it                                                           | The same; beyond them, + 10⁻⁹ for ties                                                                   |
| Conservation       | `static-equilibrium`   | The reactions balance the loads in force and moment, the shear falls by the point load, and the moment does not jump, there or at any node, over 1,000 random beams and loads                                                                                                                     | The same                                                                                                 |
| Exact limit        | `settles`              | Over a whole last period, at every node, the beam is on the static deflection and has no speed or kinetic energy, and the deflection under both loads is the closed-form one: loads put on, then taken off at once with the damping changed; each support, 8, 16 and 32 elements, ζ₁ 0.02 to 0.10 | Deflection: as above, + 10⁻¹¹. Speed and energy: what the exact step leaves in every mode, + 1 % and 2 % |
| Analytic           | `natural-frequencies`  | The first six natural frequencies, each support, 8, 16 and 32 elements                                                                                                                                                                                                                            | (β_k ℓ)⁴/1440 relative, + the eigensolver's rounding                                                     |
| Analytic           | `mode-shapes`          | The first six mode shapes at the nodes, each support, eight element counts from 8 to 32                                                                                                                                                                                                           | (β_k ℓ)⁴/1440 of the largest deflection, + rounding: an empirical allowance                              |
| Analytic           | `sudden-load`          | Midspan motion of an undamped, simply supported beam after a sudden load, over three periods, against the series                                                                                                                                                                                  | Each mode's share times the phase it loses, summed                                                       |
| Analytic           | `time-lag`             | Modes 1 to 6 each turn by 2 arctan(ωh/2) a step and keep their amplitude, deflection and velocity, over five first periods at the default step, each support                                                                                                                                      | The eigensolver's rounding                                                                               |
| Analytic           | `modal-damping`        | A higher mode alone returns as the damped oscillator does at 0.5, 1 and 1.75 of critical damping, one mode on each support                                                                                                                                                                        | The step's leading error, + 2 %                                                                          |
| Analytic           | `default-step`         | The sudden load at the default 16 elements and 200, 400 and 800 steps a period, every step: deflection and velocity apart                                                                                                                                                                         | Each mode's share times the phase it loses, at most twice the share, summed                              |
| Analytic           | `similarity`           | EI, ρA and L only scale the deflection and velocity, across their whole ranges, each support                                                                                                                                                                                                      | 4n⁴ × 2⁻⁵³; for the velocity, over the angle of a step                                                   |
| Convergence        | `shape-order`          | The error at the nodes of mode shapes 3 to 6 falls as the sixth power of the element length, cantilever and fixed ends                                                                                                                                                                            | order 6 ± 0.25                                                                                           |
| Convergence        | `frequency-order`      | The third frequency's error falls as the fourth power of the element length, each support                                                                                                                                                                                                         | order 4 ± 0.05                                                                                           |
| Convergence        | `time-order`           | The motion's error falls as the square of the timestep, each support                                                                                                                                                                                                                              | order 2 ± 0.01                                                                                           |
| Conservation       | `energy-ledger`        | E − E₀ = pointWork + uniformWork − dissipated over 60 random runs with changing loads, and at 192 corners of the params' ranges                                                                                                                                                                   | 10⁻¹¹ of the turnover                                                                                    |
| Conservation       | `passive-damping`      | In every step of 60 random runs the damping's tally does not fall, and the energy gained does not exceed the loads' work                                                                                                                                                                          | The tally: none. The energy: 10⁻¹¹ of the turnover                                                       |
| Independent routes | `ringing`              | A released beam rings at the frequency, and dies at the rate, of the eigensolver's first mode, each support                                                                                                                                                                                       | 10⁻⁶ relative                                                                                            |
| Independent routes | `ross`                 | Six frequencies agree with ROSS's beam elements on 18 shafts                                                                                                                                                                                                                                      | Both eigensolvers' stated rounding                                                                       |
| Independent routes | `pychrono`             | Agrees with Project Chrono's traces of every preset over 5 periods, deflection and velocity at the load                                                                                                                                                                                           | The sum of both methods' error estimates                                                                 |

**Statistical claims do not apply:** the engine is deterministic and draws no random numbers.
**Reference-data claims do not apply:** the engine claims no property of a real material; EI and ρA are
whatever the host sets.

`ringing` compares two parts of this engine with each other: the timestepper and the eigensolver,
which build their matrices from the same element. `ross` and `pychrono` compare it with other
people's code. ROSS uses the same element, so it checks the arithmetic, not the method; the exact
roots check the method. Chrono lumps the mass at the nodes, so its frequencies approach the exact ones
from the other side; its traces are extrapolated from 64 and 128 elements
([`reference/`](reference/README.md)). Both take the same steps in time, so `pychrono` does not test
the timestep's error: `sudden-load`, `default-step`, `time-lag` and `time-order` do. The tolerance of
`pychrono` is the sum of Chrono's estimate, made by its script, and the engine's, a third of the
largest change from 16 to 32 elements. The third is an allowance for these three cases, not a bound,
and neither estimate bounds a single sample. These are checks against theory and other
codes, not against measurements of a real beam.

## Cost

Measured with `pnpm cost:engine beam` on an Intel Xeon 2.30 GHz cloud VM (4 vCPUs), Linux 6.18, Node
22.24.0: **44–81 ns per element per step**, so about 1 µs a step for 16 elements. `init` finds the
modes: 0.2 ms with 8 elements, 0.8 ms with 16 and 5 ms with 32.

## Known limitations

- **Higher modes lag.** At the default 200 steps a period of the first mode, each mode swings slow by, in
  percent (16 elements, no damping):

  | Support            | Mode 1 | Mode 2 | Mode 3 | Mode 4 | Mode 5 | Mode 6 |
  | ------------------ | ------ | ------ | ------ | ------ | ------ | ------ |
  | Cantilever         | 0.008  | 0.321  | 2.423  | 8.314  | 18.380 | 30.495 |
  | Simply supported   | 0.008  | 0.131  | 0.658  | 2.030  | 4.717  | 9.009  |
  | Fixed at both ends | 0.008  | 0.062  | 0.239  | 0.649  | 1.430  | 2.728  |

  The frequencies in `results` do not have this error, since they do not come from the timestep: they are
  what the beam should do, not what the motion shows. 200 steps suits motion the first mode dominates.
  Otherwise give the highest mode of interest about 200 steps in its own period:
  `stepsPerPeriod` = 200 ω_k/ω₁, up to 10,000.

- **Velocity converges more slowly than deflection.** After a sudden load at midspan on simple supports,
  with no damping and the default settings, the deflection is within 1.6 % of the static deflection over
  three periods, but the velocity is wrong by up to 19 % of its peak. At 800 steps a period those are
  0.3 % and 10 %. A sudden load excites every mode, and the higher ones, which lose their phase, matter
  far more in the velocity. Damping removes them.
- **The highest modes do not die as they should.** With damping, modes far too fast for the timestep
  change sign each step and shrink slowly, instead of vanishing at once. They do not show in the
  deflection. In the velocity they left up to 1.9 × 10⁻⁶ of ω₁ times the static deflection after 6/ζ₁
  periods. Nothing is clipped or taken away to hide it. More steps a period make it smaller.
- **Damping of one kind.** Proportional to stiffness only: no air drag, joints or friction.
- **Six modes,** in `results` whatever the element count, and undamped.
- **At most 32 elements.** Finer would make the low frequencies worse, not better: rounding in the
  eigensolver grows as the fourth power of the count ([notes](../../docs/spikes/eigensolver.md)).
- **Slow once at rest.** An unloaded beam left going for a long time decays into subnormal numbers, and a step
  then takes much longer.
- **The forces are those at rest, not those in motion.** The moving beam's moments, shears and reactions
  are not reported. The static forces follow the loads, not the shape the beam has: the default
  cantilever, let go from 20 N at its tip, has static forces of zero from the first instant, while its
  bent shape still carries an elastic moment of −20 N·m at the root, and it then swings freely. They are
  not the peak of a motion either. In one ideal case, a load put on the middle of a simply supported
  beam at once with no damping, the moment there reaches twice the static one; that is not a bound for
  other cases. So label a diagram of them "static equilibrium under the current loads", and do not use
  `staticReactions` as the force that passes between a moving beam and another model. The [roadmap](../../docs/exploration-beam-roadmap.md) says what the moving forces
  need first.
- **No stress** is reported, since the engine is not told the section. Divide the moment by the section
  modulus. Neither a deflection nor a moment alone shows that a beam is strong enough or safe.

## References

From the shared bibliography ([`bibliography/references.ts`](../../bibliography/references.ts)):

- **rao-vibrations** (ch. 8 and 12): the lateral vibration of beams, its frequency equations and mode
  shapes, and the beam finite element.
- **hibbeler-structural** (ch. 4 and the table of fixed-end moments): the signs of shear and moment, and
  the end couples of a beam with fixed ends. Not yet checked against the book.
- **newmark-1959** (the paper as a whole): the time integration.
- **tasora-chrono** (the paper as a whole): Project Chrono, whose traces the `pychrono` claim compares
  against.
- **timbo-ross** (the paper as a whole): ROSS, whose beam matrices the `ross` claim compares against.

## Physics review

**Reviewed:** 2026-12-29 · `@simengr/beam` 0.1.0 (contract 2) · JRJune

**Status: Approved with notes.** The first review, the same day, kept the solver and the scope and asked
for changes before release: a slope warning, a corrected error bound between nodes, stronger evidence
for settling, damping and the default resolution, and clearer documentation. Pull request 108 made them
([each point](../../docs/beam-physics-review.md#changes-after-the-first-review-2026-12-29)), and no
number the engine computes changed. JRJune then approved the revised version (2026-12-29, in the
project's chat): it "satisfactorily addresses the 12 original physics review recommendations and the
additional verification findings."

His notes:

- **Velocity after a sudden load** at the default resolution is accepted as a known limitation of 0.1.0.
  "Future applications requiring accurate transient velocity or coupled mechanical response must account
  for this limitation."
- **Settling** keeps a comparison with the closed-form deflection under both loads together, independent
  of the engine's own static answer. Done in pull request 108: `settles` has it for each support at 8,
  16 and 32 elements.
- **The axial restraint estimate** is a secant stiffness. Done in pull request 108 (Assumptions).

**Second review (2027-01-01): the static forces, approved.** The ten results from `staticMoments` to
`staticShearExtremePositions` and the claims `static-moment-shear`, `static-reactions`,
`static-extremes` and `static-equilibrium` are new. Nothing the engine reported before changed: every
observable, snapshot and earlier result is the same to the last bit
([guide](../../docs/beam-physics-review.md#second-review-the-static-forces)).

JRJune's review of them (2027-01-01) found the force equations sound and asked for changes before
approval: the place of an extreme could miss the leftmost tie. That is corrected, and his four decisions
are carried out ([each point](../../docs/beam-physics-review.md#changes-after-the-second-review-2027-01-01)).
JRJune approved the changed version the same day, in the project's chat: "Mark my approval for the
physics review".

The independent check P4-D11 asks for is the exact solutions with the `ross` and `pychrono` claims; the
review accepted them as such. They are not a comparison with measurements, which has not been made.
