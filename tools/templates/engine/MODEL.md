# **ENGINE_TITLE**: model card

`@simengr/__ENGINE_ID__` 0.1.0 · engine contract 2 · physics review: **pending**

> **Generated from the template engine** by `pnpm new-engine` (P4-D12). Every section below
> describes the template's damped harmonic oscillator. Rewrite each for the new engine, keep
> the sections in this order, and delete this note. `checkModelCard` in `contract.test.ts`
> keeps the Presets, Claims and References sections in step with the manifest and the tests.

**ENGINE_TITLE** computes a mass on a spring with linear drag: it swings, and the drag turns
its energy into heat until it comes to rest.

The manifest ([`src/manifest.ts`](src/manifest.ts)) declares every observable, the energy
ledger, the input, the snapshot layout, the verified envelope, the measured cost and the
references. This card explains them.

## Equations

$$m\,\ddot x = -k\,x - c\,\dot x, \qquad k = m\,\omega_0^2, \qquad c = 2\,\zeta\,m\,\omega_0, \qquad \omega_0 = 2\pi/T_0$$

The params are the mass $m$, the undamped period $T_0$, the damping ratio $\zeta$ and the
starting state $x_0$, $v_0$. For $\zeta < 1$ the solution is

$$x(t) = e^{-\zeta\omega_0 t}\left(x_0\cos\omega_d t + \frac{v_0 + \zeta\omega_0 x_0}{\omega_d}\sin\omega_d t\right), \qquad \omega_d = \omega_0\sqrt{1-\zeta^2}.$$

The mechanical energy $E = \tfrac12 m v^2 + \tfrac12 k x^2$ falls at the rate $c\,v^2$, the
power the drag dissipates.

## Discretisation

- **The implicit midpoint rule** (Hairer, Nørsett and Wanner, ch. II.7): with $\bar x$ and
  $\bar v$ the means of the values before and after a step,
  $x_1 - x_0 = h\bar v$ and $m(v_1 - v_0) = -h(k\bar x + c\bar v)$. The system is linear, so
  each step solves these two equations directly.
- **The energy ledger closes by construction.** Over one step $E$ changes by exactly
  $-c\,\bar v^2 h$, which the engine adds to `dissipated`. Only rounding opens the ledger.
- **Second order.** Each step multiplies the solution's mode by
  $(1 + \lambda h/2)/(1 - \lambda h/2) = \exp(\lambda h + (\lambda h)^3/12 + O(h^5))$, with
  $|\lambda| = \omega_0$. The relative error after time $t$ is
  $\omega_0 t\,(\omega_0 h)^2/12$ to leading order, at any $\zeta$. Undamped, the motion keeps
  its amplitude and only its phase lags.
- **The timestep** is $T_0$ divided by the param `stepsPerPeriod`.

## Units

Everything is SI: m, kg, s, m/s and J. The params use registry quantities: `m` (mass), `t`
(the period), `ratio` (the damping ratio), `L` (the displacement), `v` (the velocity) and
`num` (the step count). The observables `x`, `velocity`, `E0`, `dissipated` and `balance` are
declared by dimension with their units named, since no registry quantity is a displacement
from rest, a signed velocity or an energy residual.

## Assumptions

- **A linear spring and linear drag.** The force is $-kx - c\dot x$ at any displacement and
  speed.
- **One degree of freedom.** The mass moves along a line.
- **Underdamped.** $\zeta \le 0.9$, so the exact solution above applies everywhere.

## Inputs and envelope

| Input          | Mirrors param  | What it does                                                    |
| -------------- | -------------- | --------------------------------------------------------------- |
| `dampingRatio` | `dampingRatio` | Changes the drag between steps; the energy ledger holds through |

Applying the input gives the same bits as `reconfigure` to the same value; the conformance
suite checks it.

The claims hold over the whole range of every param and input, so the envelope restricts
nothing.

## Ledgers

| Ledger | Balance                | Residual  | Bound                                  |
| ------ | ---------------------- | --------- | -------------------------------------- |
| energy | E − E₀ = −`dissipated` | `balance` | 10⁻⁹ of `E0`, for 10⁶ steps (rounding) |

**How the bound was found.** In exact arithmetic the residual is zero. Rounding the update's
coefficients, which stay the same for a whole run, biases every step the same way, so the
residual grows linearly with the number of steps. Over 2,400 random runs of 2,000 and 20,000 steps it grew by at most
2.4 × 2⁻⁵³ of $E_0$ a step; the claim allows 4 × 2⁻⁵³. At that rate, 10⁶ steps stay below
4.4 × 10⁻¹⁰ of $E_0$, inside the bound. `diagnostics` reports `ledger-drift` past it.

## Presets

| Preset           | What it shows                                                     |
| ---------------- | ----------------------------------------------------------------- |
| `lightly-damped` | ζ = 0.05: the amplitude falls by e in about three periods         |
| `undamped`       | ζ = 0: the energy stays at its starting value, to rounding        |
| `heavily-damped` | ζ = 0.8, started moving: barely one swing before it comes to rest |

## Claims

Each claim is a test tagged `@claim:__ENGINE_ID__/<id>`. Its measured error and tolerance go
to `verification/verification.json`, which ships in the package.

| Class        | Claim            | Statement                                                               | Tolerance                     |
| ------------ | ---------------- | ----------------------------------------------------------------------- | ----------------------------- |
| Analytic     | `exact-solution` | Follows the exact solution over 10 periods at ζ = 0, 0.05 and 0.5       | 1.01 × ω₀t (ω₀h)²/12 relative |
| Convergence  | `second-order`   | The error at a fixed time falls as Δt² (100 → 200 → 400 steps a period) | order 2 ± 0.01                |
| Conservation | `energy-ledger`  | E − E₀ = −dissipated over 50 random runs of 20,000 steps                | 4 × 2⁻⁵³ of E₀ a step         |

**Statistical claims do not apply:** the engine is deterministic and draws no random numbers.
**Independent-routes claims do not apply** to the template: the exact solution checks it more
strongly than a second integrator would. An engine outside the owner's field needs one against
an established reference implementation (P4-D11). **Reference-data claims do not apply:** the
engine claims no real-world property; the mass, period and damping are whatever the host sets.

## Cost

Measured with `pnpm cost:engine __ENGINE_ID__` on an Intel Xeon 2.30 GHz cloud VM (4 vCPUs),
Linux 6.18, Node 22.23.5: **9–12 ns per step**, the same at every preset. `observe` takes
0.02–0.03 µs and `snapshot` 0.04–0.06 µs.

## Known limitations

- **No forcing.** Nothing drives the oscillator; it only rings down.
- **No overdamped runs.** ζ stops at 0.9.
- **Slow once rung down.** A damped run left going for thousands of periods decays into
  subnormal numbers, and a step then takes about 35 times as long (350 ns rather than 10 ns).

## References

From the shared bibliography ([`bibliography/references.ts`](../../bibliography/references.ts)):

- **hairer-norsett-wanner** (ch. II.7): the implicit midpoint rule, the one-stage Gauss method,
  and its order.
- **allen-tildesley** (ch. 3): checking an integrator by the energy it conserves.

## Physics review

Pending. The owner records the review here (ADR 0019); an engine outside the owner's field
records its outside reviewer's name, expertise and date as well (P4-D11).
