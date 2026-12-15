# Thermal Network: model card

`@simengr/thermal-network` 0.1.2 · engine contract 2 · physics review: **approved** (JRJune,
2026-12-12, version 0.1.0)

Thermal Network computes up to three bodies, each at one uniform temperature, exchanging heat
through contacts that all have the same conductance. It is the zeroth law and the second law
in their simplest setting: bodies in contact settle at a common temperature, and the entropy
of the whole never decreases on the way.

The manifest ([`src/manifest.ts`](src/manifest.ts)) declares every observable, the energy
ledger, the snapshot layout, the verified envelope, the measured cost and the references.
This card explains them.

## Equations

Each body $i$ has a constant heat capacity $C_i$, J/K. Each active contact between bodies $i$
and $j$ carries heat at the rate $G\,(T_i - T_j)$, W, from $i$ to $j$:

$$C_i\,\frac{dT_i}{dt} = \sum_{j\ \text{in contact}} G\,(T_j - T_i)$$

Which bodies touch depends on the layout:

| Layout        | Contacts                                                         |
| ------------- | ---------------------------------------------------------------- |
| `pair`        | A–B (C is isolated)                                              |
| `chain`       | A–B, B–C                                                         |
| `thermometer` | C touches A, or B after the `moveThermometer` action; never both |
| `triangle`    | A–B, B–C, A–C                                                    |

With constant heat capacities, each body's entropy change is exact:
$\Delta S_i = C_i \ln(T_i/T_{i,0})$. Each contact produces entropy at the rate
$\dot Q\,(1/T_\text{cold} - 1/T_\text{hot}) \ge 0$.

For two bodies the solution is closed form. Both settle at
$T_f = (C_AT_A + C_BT_B)/(C_A + C_B)$, and their difference decays as
$e^{-t/\tau}$ with $\tau = C_AC_B / \big((C_A + C_B)\,G\big)$.

## Discretisation

- **Classical fourth-order Runge–Kutta** (Hairer, Nørsett and Wanner, ch. II.1).
- **Heat moves in pairs.** Every stage computes the flow through each contact. The update
  moves the RK4-weighted heat of each contact from one body to the other. The total energy
  $\sum C_iT_i$ is therefore conserved to rounding, and the heat tallied per contact (`QAB`,
  `QBC`, `QAC`) accounts exactly for every body's change.
- **Local error.** It is $O(\Delta t^5)$ per step and $O(\Delta t^4)$ at a fixed time; the
  `fourth-order` claim measures it.
- **The engine's timestep paces the run for display.** It is 1/25 000 of $\sqrt{C_AC_B}/G$, a
  typical time constant, capped at 1/20 of the fastest body's own time constant,
  $\min C_i/(2G)$. RK4 is then accurate to
  about 1e-9 per step; the claims step faster, up to that cap.

## Units

Everything is SI. Temperatures are in K, heat capacities in J/K, conductance in W/K, heats
in J, heat flows in W, entropies in J/K and entropy rates in W/K. Each observable names its
registry quantity in the manifest. The exceptions are:

- `dU`: an energy residual, declared by dimension with its unit named (`unit: 'J'`);
- `layout` and `thermoAt`: pure numbers.

## Assumptions

- **Each body is lumped.** It has one temperature, which assumes heat spreads inside it much
  faster than across the contacts: a Biot number well below 1.
- **Heat capacities and the conductance are constant.** They do not change with temperature.
- **One conductance.** Every active contact has the same $G$.
- **The network is closed.** No heat enters or leaves it.

## Inputs and envelope

**No inputs in phase 2** (P2-D3). The only param `reconfigure` changes in place, besides the
layout, is $G$, and the timestep depends on $G$. A host recomputes the timestep when a param
changes, not when an input does.

The claims hold over the whole range of every param, so the envelope restricts nothing.

## Ledgers

| Ledger | Balance                                 | Residual | Bound                 |
| ------ | --------------------------------------- | -------- | --------------------- |
| energy | Σ C_i T_i = Σ C_i T_i0: heat only moves | `dU`     | 1 × 10⁻⁴ J (rounding) |

**How the bound was measured.** Over 400 random runs, and runs of a million steps at the
extremes of the param ranges (1e6 J/K at 1000 K and 100 K), `dU` stayed below 1.2 × 10⁻⁵ J.
That is about 5 × 10⁻¹⁵ of the total energy, and it does not grow with the number of steps
([measurements](../../docs/spikes/phase2-step4/README.md)). `diagnostics` reports
`ledger-drift` past the bound.

## Presets

| Preset        | What it shows                                                                          |
| ------------- | -------------------------------------------------------------------------------------- |
| `pair`        | Two 1 kg bodies of water (4184 J/K) at 360 K and 280 K settle at 320 K                 |
| `chain`       | A touches B, and B touches C: C warms only once B has                                  |
| `triangle`    | Every body touches every other                                                         |
| `thermometer` | A small body (50 J/K) reads A, then B after `moveThermometer`, disturbing neither much |

## Claims

Each claim is a test tagged `@claim:thermal-network/<id>`. Its measured error and tolerance go
to `verification/verification.json`, which ships in the package.

| Class        | Claim                     | Statement                                                                   | Tolerance         |
| ------------ | ------------------------- | --------------------------------------------------------------------------- | ----------------- |
| Conservation | `energy-conservation`     | Energy is conserved, and the contact heats account for each body's change   | 1e-12 relative    |
| Conservation | `second-law`              | Total entropy never decreases, and heat flows only from hot to cold         | exact             |
| Convergence  | `fourth-order`            | RK4's error at a fixed time falls as Δt⁴ (τ/10 → τ/20 → τ/40)               | order 4 ± 0.1     |
| Analytic     | `final-temperature`       | Two bodies settle at the registry equation's final temperature              | 5e-7 K            |
| Analytic     | `relaxation-time`         | Their difference decays with the registry time constant                     | 5e-7 relative     |
| Analytic     | `common-temperature`      | Every connected layout ends at one common temperature                       | 5e-5 K            |
| Analytic     | `equilibration-entropy`   | The entropy produced on the way to equilibrium matches the closed form      | 5e-7 J/K          |
| Analytic     | `thermometer`             | A thermometer reads two bodies at one temperature alike, disturbing neither | its own heat cost |
| Independent  | `independent-integration` | A chain of three agrees with an independent adaptive integrator             | 5e-8 K            |

**Statistical claims do not apply:** the engine is deterministic and draws no random numbers.
**Reference-data claims do not apply:** the engine claims no real-world property; heat
capacities and the conductance are whatever the host sets.

The energy-conservation and second-law tests are property-based (fast-check, seed 20261209).
The tests also keep their thermo-explore tags (`@concept:zeroth-law`,
`@concept:entropy-and-irreversibility`, `@eq:…`), so its Verified panels count them as before.

## Cost

Measured on an Intel Xeon 2.10 GHz cloud VM (4 vCPUs), Linux 6.18, Node 22.23.5:
**0.18–0.32 µs per step**: pair 0.19–0.23, chain 0.19–0.28, triangle 0.25–0.32. `observe`
takes about 0.15 µs and `snapshot` about 0.12 µs.

Phase 2 made `step` allocation-free. It had allocated about 1.25 KB per step: 8 typed-array
views, and an array iterator for each of the 30 or so `[i, j]` contact pairs it destructured. Removing that made a step 2–4 times faster than the
0.5–1.1 µs measured in thermo-explore. The golden traces show that no number changed.

## Known limitations

- **One conductance for every contact.** A network with different contacts needs a model
  change.
- **No heat exchange with surroundings.** There is no ambient and no heat source.
- **The display timestep is very short.** A host that wants results rather than animation can
  step up to 1/20 of the fastest body's time constant.

## References

From the shared bibliography ([`bibliography/references.ts`](../../bibliography/references.ts)):

- **schroeder** (§1.1, §1.7 and §3.2): thermal equilibrium, heat flow and relaxation, and the
  entropy of heat transfer.
- **callen** (ch. 2): the conditions of thermal equilibrium.
- **incropera** (§3.1 and §5.1): the thermal resistance of a contact, and lumped bodies.
- **hairer-norsett-wanner** (ch. II.1): the classical fourth-order Runge–Kutta method.
- **clausius-1865**: entropy, dS = δQ/T.

## Physics review

**Reviewed:** 2026-12-12 · `@simengr/thermal-network` 0.1.0 (engine contract 2) · JRJune

**Status: Approved.** Verified lumped-capacitance ODEs, pairwise RK4 energy conservation,
second-law entropy generation bounds, timestep stability limits, and all 9
`@claim:thermal-network/*` verification tests.
