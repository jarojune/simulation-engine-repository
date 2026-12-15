# Heat Grid: model card

`@simengr/heat-grid` 0.1.2 · engine contract 2 · physics review: **approved** (JRJune,
2026-12-12, version 0.1.0)

Heat Grid computes two-dimensional heat conduction in a plate whose cells can be painted with
nine materials, held at a hot or a cold temperature, or set to any temperature. The plate is a
slice of a long wall, so every heat, heat flow and entropy is per metre of depth. It keeps an
exact energy ledger and an entropy ledger.

The manifest ([`src/manifest.ts`](src/manifest.ts)) declares every observable, input, ledger,
the snapshot layout, the verified envelope, the measured cost and the references. This card
explains them.

## Equations

Conduction with properties that are constant within each material:

$$\rho c\,\frac{\partial T}{\partial t} = \nabla\cdot(k\,\nabla T)$$

On a square grid of cells of side $h$, each free cell $i$ obeys

$$C_i\,\frac{dT_i}{dt} = \sum_{j} G_{ij}\,(T_j - T_i) + G_i^{\text{edge}}\,(T_0 - T_i)$$

- $C_i = \rho_i c_i h^2$ is the cell's heat capacity per metre of depth, J/(K·m).
- $G_{ij} = 2k_ik_j/(k_i + k_j)$ is the conductance of the face between neighbours, W/(K·m).
  On square cells the face length and the distance between centres cancel. The harmonic
  mean is the two half cells in series, so the face between two materials is exact for
  layered walls (Patankar, ch. 4).
- Edge faces depend on the boundary:
  - insulated: $0$;
  - held at $T_0$: $2k$, the half cell;
  - cooled by air at $T_0$: $1/\big(1/(2k) + 1/(h_\text{conv}h)\big)$, the half cell and the air
    film in series.

  A corner cell has two edge faces.

- Heater and cooler cells are held at $T_\text{hot}$ and $T_\text{cold}$: ideal reservoirs
  that supply or absorb any heat.

Entropy of the free cells is $S = \sum_i C_i \ln T_i$ (up to a constant). Each face carrying
heat flow $F$ from $a$ to $b$ produces entropy at the rate $F\,(1/T_b - 1/T_a) \ge 0$, and so
does each edge face against $T_0$. The entropy exported is

$$\dot S_\text{export} = \frac{\dot Q_\text{bnd}}{T_0} + \frac{\dot Q_\text{cold}}{T_\text{cold}} - \frac{\dot Q_\text{hot}}{T_\text{hot}}$$

## Discretisation

- **Explicit Euler in flux form.** Each face's heat flow is computed once and applied with
  opposite signs to its two cells. Heat therefore only moves, so the free cells' energy
  changes by exactly the heat tallied from heaters, coolers and edges, up to rounding.
- **Substeps as stability needs.** Forward Euler keeps every temperature between its
  neighbours' (positivity and the maximum principle) when $\Delta t\,\sum_j G_{ij} / C_i \le 1$
  for every free cell. A step longer than $0.95$ of that limit is split into equal substeps.
  Painting in a more conductive material makes runs slower, never unstable.
- **The engine's timestep** is $0.15\,h^2/\alpha_\text{max}$ over the scene's starting
  materials. That is one substep even for a corner cell with two held edges, whose limit is
  $h^2/(6\alpha)$.
- **Accuracy.** The truncation error is $O(h^2)$ in space. With the step tied to $h^2$, it is
  $O(h^2)$ overall. The `second-order` claim measures it.
- **Entropy.** Steps move $T$ linearly, but $\ln T$ is concave, so each substep raises
  $\sum C\ln T$ by slightly less than the entropy produced. The entropy ledger's residual is
  therefore negative while temperatures change, and first order in the substep.

## Units

Everything is SI. Temperatures are in K. The plate width `size` is in m; thermo-explore shows
it in cm. Quantities per metre of depth, each with its unit named in the manifest (`unit`):

| Observable                                 | Unit     | Base units        |
| ------------------------------------------ | -------- | ----------------- |
| `Qhot`, `Qcold`, `Qbnd`, `balance`         | J/m      | kg·m·s⁻²          |
| `flowHot`, `flowCold`, `flowBnd`           | W/m      | kg·m·s⁻³          |
| `SgenTotal`, `SexpTotal`, `entropyBalance` | J/(m·K)  | kg·m·s⁻²·K⁻¹      |
| `Sgen`, `Sexport`                          | W/(m·K)  | kg·m·s⁻³·K⁻¹      |
| `spread2`                                  | m²       | m²                |
| `t`; `Tmean`, `Tmin`, `Tmax`, `Tc`         | s; K     | registry `t`, `T` |
| `substeps`                                 | (number) |                   |

## Materials

Room-temperature properties, rounded, from the CRC Handbook and Incropera:

| Material  | k, W/(m·K) | ρ, kg/m³ | c, J/(kg·K) | α, m²/s | Status                           |
| --------- | ---------: | -------: | ----------: | ------: | -------------------------------- |
| Air       |      0.026 |      1.2 |        1005 |  2.2e-5 | Claimed: within 5 % of Incropera |
| Foam      |       0.03 |       30 |        1400 |  7.1e-7 | Typical                          |
| Pine wood |       0.12 |      500 |        1700 |  1.4e-7 | Typical                          |
| Water     |        0.6 |     1000 |        4186 |  1.4e-7 | Claimed: within 5 % of Incropera |
| Brick     |        0.8 |     1900 |         840 |  5.0e-7 | Typical                          |
| Glass     |        1.0 |     2500 |         840 |  4.8e-7 | Typical                          |
| Steel     |         45 |     7850 |         470 |  1.2e-5 | Typical                          |
| Aluminium |        237 |     2700 |         897 |  9.8e-5 | Claimed: within 5 % of Incropera |
| Copper    |        401 |     8960 |         385 |  1.2e-4 | Claimed: within 5 % of Incropera |

The `material-properties` claim compares copper, aluminium, water and air with Incropera's
tables at 300 K, to within 5 %. The other five stand for classes of material whose properties
vary by tens of percent with grade, species, moisture and source. They are typical values and
are not claimed.

## Assumptions

- Properties are constant: they do not change with temperature.
- There is no phase change. Water and air conduct like solids: nothing flows inside them, so
  there is no convection inside the plate (see the `block-in-air` preset).
- Painted materials touch perfectly: there is no contact resistance between them.
- Heaters and coolers are ideal. Edges see one ambient temperature $T_0$ and one film
  coefficient $h_\text{conv}$. There is no radiation.
- The plate is two-dimensional: no heat flows along the depth.

## Inputs and envelope

`Thot`, `Tcold`, `T0` and `hconv` are inputs a host may change between steps. Each mirrors the
param of the same key, and the input wins while both exist (P2-D3). The conformance suite
checks that each gives bit-identical results to changing the param in place. `T0` as an input
moves only the ambient temperature; the plate's starting temperature is the param at init.

The claims were verified for temperatures from 250 K to 400 K: the temperatures in effect, the
starting temperature `T0`, and `Thot`, which the hot spot and the block start at. Outside that
range the material properties are not room-temperature values, and `diagnostics` reports
`out-of-envelope`. Every other param is verified over its whole range.

## Ledgers

| Ledger  | Balance                                      | Residual         | Bound                                |
| ------- | -------------------------------------------- | ---------------- | ------------------------------------ |
| energy  | U − U₀ = Q_hot − Q_cold − Q_bnd              | `balance`        | 1 × 10⁻³ J/m (rounding)              |
| entropy | S − S₀ = S_gen − S_export, with S = Σ C ln T | `entropyBalance` | 0.5 × `SgenTotal`, first order in dt |

The bounds were measured over 400 random runs in the envelope, and over runs of up to
50 000 steps on 2 m plates
([measurements](../../docs/spikes/phase2-step4/README.md)):

- **Energy.** At most 5 × 10⁻⁴ J/m, about 2 × 10⁻¹³ of the plate's energy. The bound is
  absolute, because there is no observable for the plate's total energy to scale it by. On
  small plates it is loose: the `energy-conservation` and `energy-balance` claims state the
  tight relative figures.
- **Entropy.** At most 0.28 of the entropy produced, in the first steps after a sharp start,
  at the engine's timestep (up to 0.9 of the stability limit). It is below 0.05 once the
  profile is smooth, and it halves when the step halves. The conformance suite checks that
  too.

Painting and `equalize` start both ledgers afresh.

## Presets

| Preset         | What it shows                                                            |
| -------------- | ------------------------------------------------------------------------ |
| `slab`         | Steel between a heater and a cooler settles into a straight-line profile |
| `hot-spot`     | A disc at 373 K in copper at 293 K spreads and flattens out              |
| `series`       | Brick and foam in series: the foam takes almost all the drop             |
| `parallel`     | Aluminium and steel side by side: conductances add                       |
| `block-in-air` | A hot aluminium block in still air, edges cooled by air at 293 K (1)     |

(1) The air around the block only conducts. The model has no convection inside the plate,
and in a real room natural convection would carry heat away from the block much faster than
conduction through still air. Convection appears only at the plate's edges, through
$h_\text{conv}$.

## Claims

Each claim is a test tagged `@claim:heat-grid/<id>`. Its measured error and tolerance go to
`verification/verification.json`, which ships in the package.

| Class          | Claim                       | Statement                                                             | Tolerance      |
| -------------- | --------------------------- | --------------------------------------------------------------------- | -------------- |
| Conservation   | `energy-conservation`       | Insulated plate of wood, copper and foam, 200 steps with substeps     | 1e-13 relative |
| Conservation   | `energy-balance`            | With heaters, coolers and convective edges, the ledger closes         | 1e-11 of U     |
| Conservation   | `entropy-balance`           | With cooled edges, ΔS = S_gen − S_export                              | 0.01 of S_gen  |
| Conservation   | `second-law`                | An isolated plate only gains entropy, at a never negative rate        | exact          |
| Convergence    | `second-order`              | A cosine mode's error falls at second order, 16 → 32 → 64 cells       | order 2 ± 0.1  |
| Convergence    | `entropy-ledger-order`      | The entropy residual is first order in the substep                    | ratio 4 ± 1    |
| Analytic       | `gaussian-spread`           | A Gaussian's variance grows as σ₀² + 2αt                              | 1e-6 relative  |
| Analytic       | `slab-steady-state`         | A slab settles into a straight line; Q̇ = ΔT·kA/L                      | 1e-8 relative  |
| Analytic       | `series-resistance`         | Brick and foam in series: resistances add                             | 1e-8 relative  |
| Analytic       | `parallel-resistance`       | Aluminium and steel side by side: conductances add                    | 1e-8 relative  |
| Analytic       | `lumped-cooling`            | A copper plate at Bi < 0.01 follows Newton's law of cooling           | 0.005 of ΔT    |
| Analytic       | `held-edges`                | Edges held at T₀ bring the whole plate to T₀                          | 1e-6 K         |
| Analytic       | `steady-entropy-production` | A steady slab makes entropy at Q̇(1/T_c − 1/T_h) and exports all of it | 1e-8 relative  |
| Independent    | `entropy-map`               | The local entropy production map, from a snapshot, adds up to S_gen   | 1e-3 relative  |
| Reference data | `material-properties`       | Copper, aluminium, water and air match Incropera's 300 K tables       | 5 %            |

**Statistical claims do not apply:** the engine is deterministic and draws no random numbers.

The tests also keep their thermo-explore tags (`@concept:conduction`,
`@concept:convection-and-lumped-cooling`, `@concept:entropy-production`), so its Verified panels
count them as before.

## Cost

Measured on an Intel Xeon 2.10 GHz cloud VM (4 vCPUs), Linux 6.18, Node 22.23.5:
**18–35 ns per cell per substep**. A 64-cell step with one substep takes about 60 µs. The
substep count is the cost to watch: copper painted into a wood plate needs 521 substeps, so
each step takes 24–42 ms, longer than a 60 Hz frame. `diagnostics` reports more than 10
substeps per step as `heavy-substepping`. `observe` sums over the grid (40–60 µs at 64 cells);
`snapshot` takes 7–11 µs.

## Known limitations

- **No convection inside the plate.** Air and water only conduct. Where a fluid would move,
  as around the block in `block-in-air`, real heat transfer is much faster than the model's.
  Convection appears only at the edges, through $h_\text{conv}$.
- **Room-temperature constants.** Hot iron at 1000 K or air at 1500 K would need
  temperature-dependent properties, which the model does not have.
- **Some steps are slow.** A highly conductive material painted into a poor one forces many
  substeps; see Cost.
- **The entropy residual is visible at the engine's timestep.** Up to about a quarter of the
  entropy produced, briefly, after a sharp start. A host that needs it smaller can step with
  a shorter timestep.
- **The snapshot is single precision.** Temperatures in it are rounded to about 3 × 10⁻⁵ K at
  300 K.
- **The entropy map is approximate.** `entropyProductionMap` works from a snapshot, so it
  inherits that rounding (about 1e-3 of the total). It also leaves out the edge faces, which
  the snapshot does not describe, so with cooled edges it misses the entropy made at the
  boundary; `Sgen` includes it.
- **Two observables need care.**
  - `Tmin` and `Tmax` include heater and cooler cells.
  - The heat flows (`flowHot`, `flowCold`, `flowBnd`) are those of the last substep.
- **`spread2` can be missing.** It is not a number when no cell is above or below $T_0$.

## References

From the shared bibliography ([`bibliography/references.ts`](../../bibliography/references.ts)):

- **incropera** (chs. 2–5 and appendix A): the heat equation, thermal resistances in series
  and parallel, lumped cooling and finite-difference energy balances; material properties.
- **lienhard** (chs. 2 and 4–5): conduction, thermal resistance and lumped cooling.
- **patankar** (ch. 4): finite volumes, and the harmonic-mean conductance of a face between
  two materials.
- **crc**: material properties at room temperature.
- **kondepudi-prigogine**: entropy production by heat flow down a temperature gradient.
- **fourier-1822**: the theory of heat conduction.
- **newton-1701**: Newton's law of cooling.

## Physics review

**Reviewed:** 2026-12-12 · `@simengr/heat-grid` 0.1.0 (contract 2) · JRJune

**Status: Approved.** Governing 2D conduction equations, harmonic-mean interface conductances,
half-cell/convective edge resistances, explicit flux-form conservation, stability substepping,
and Second Law entropy ledgers verified against `src/manifest.ts`, `src/heat-grid.ts`, and all
15 `@claim:heat-grid/*` conformance tests.

**Review comment, addressed in 0.1.1:** the `block-in-air` preset is conduction only, with no
convection, which would be significant in the real world. The preset's description, the
presets table, the assumptions and the known limitations now say so. No number changed.
