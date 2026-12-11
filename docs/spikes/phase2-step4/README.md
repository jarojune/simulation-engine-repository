# Phase 2, step 4: measurements behind the engines' manifests

This note records what was measured while moving Heat Grid and Thermal Network onto contract
v2 ([plan](../../phase-2-plan.md), step 4), and the choices the numbers drove. The two
manifests and model cards ([Heat Grid](../../../engines/heat-grid/MODEL.md),
[Thermal Network](../../../engines/thermal-network/MODEL.md)) quote these numbers.

The machine is the one used for the [baseline](../phase2-baseline/README.md): a cloud VM, Intel
Xeon at 2.10 GHz, 4 vCPUs, Linux 6.18, Node 22.23.5.

## Cost per step

```bash
pnpm cost
```

With no argument, [`tools/phase2-cost.ts`](../../../tools/phase2-cost.ts) now measures the
engines in `engines/`. Given a thermo-explore checkout, it measures that checkout's engines,
as for the baseline. Two runs, a minute apart:

| Heat Grid case                        | Cells | Substeps |   µs per step | ns per cell per substep |
| ------------------------------------- | ----: | -------: | ------------: | ----------------------: |
| Slab, steel, 16 cells                 |   160 |        1 |     2.90–2.94 |                      18 |
| Slab, steel, 32 cells                 |   640 |        1 |   17.73–17.79 |                      28 |
| Slab, steel, 64 cells (default)       |  2560 |        1 |   54.25–66.98 |                   21–26 |
| Slab, steel, 96 cells                 |  5760 |        1 |       132–163 |                   23–28 |
| Block in air, convection edges, 64    |  2560 |        1 |   55.17–73.02 |                   22–29 |
| Wood plate with glass painted in, 64  |  2560 |        3 |       139–252 |                   18–33 |
| Wood plate with copper painted in, 64 |  2560 |      521 | 23 978–41 528 |                   18–31 |

Heat Grid costs **18–35 ns per cell per substep**, as in the baseline (20–35). `observe` takes
37–58 µs at 64 cells and `snapshot` 7–11 µs.

| Thermal Network case | µs per step |
| -------------------- | ----------: |
| Pair                 | 0.186–0.226 |
| Chain                | 0.187–0.278 |
| Triangle             | 0.250–0.315 |

Thermal Network costs **0.18–0.32 µs per step**, 2–4 times faster than the baseline's
0.5–1.1 µs. The difference is the allocation fix below. `observe` takes about 0.15 µs and
`snapshot` about 0.12 µs.

## Allocation in Thermal Network's step

The conformance suite's allocation check (budget 32 bytes per step, averaged over 10 000
steps after 5000 to warm up) failed Thermal Network at about 1250 bytes per step:

| Change                                               | Bytes per step |
| ---------------------------------------------------- | -------------: |
| As imported from thermo-explore                      |          ~1250 |
| The 8 RK4 stage views made once in `init`            |        870–920 |
| `const [i, j] = LINKS[l]` replaced by reads by index |              0 |

Destructuring an array goes through the iterator protocol. Here V8 did not optimise the
iterator away, so each of the 30 or so destructurings per step allocated one. All 21 golden
traces are unchanged, bit for bit.

## Ledger residuals

Each ledger's bound must hold at the engine's own timestep anywhere in the envelope. The
residuals were measured over random runs drawn by the conformance suite's own sampler, and
recorded at every one of the first 50 steps (where `diagnostics` might look) and 20 times
after that.

**Heat Grid, energy (`balance`, J/m).**

- Over 400 runs of 200 steps (half of them with random inputs), the worst was
  3.2 × 10⁻⁴ J/m, or 1.8 × 10⁻¹³ of the plate's energy.
- Long runs on 2 m plates of 96 cells:

  | Run                                     | 1 000 steps | 10 000 steps | 50 000 steps |
  | --------------------------------------- | ----------: | -----------: | -----------: |
  | Copper slab, heater 400 K, cooler 250 K |      2.9e-4 |       3.1e-4 |       4.0e-4 |
  | Copper hot spot, edges held at 250 K    |      1.2e-4 |       1.1e-4 |       5.0e-4 |
  | Block in air, convective edges at 1e4   |      1.3e-6 |       5.6e-6 |       3.8e-5 |

  Relative to the plate’s energy, every one stays below 2.4 × 10⁻¹³.

Bound: **1 × 10⁻³ J/m**.

**Heat Grid, entropy (`entropyBalance` / `SgenTotal`).**

- A first attempt drew the params `Thot` and `T0` from their whole ranges, and found ratios of
  0.24 and then 0.40. Both came from starting temperatures far outside 250–400 K: a plate
  starting at 969 K, and a hot spot starting at 1400 K. `T0` and `Thot` set starting
  temperatures as well as the live ones, so the envelope bounds them as params too.
- Inside that envelope, the worst over 400 runs was **0.28**, for a hot spot in glass in the
  first steps.
- It falls below 0.05 once the profile is smooth. The long runs above ended at 0.002–0.05.

The residual is first order in the substep, and the engine's timestep is up to 0.9 of the
stability limit, so a large ratio in the first steps after a sharp start is expected. Bound:
**0.5 × `SgenTotal`**, with class `order` 1. The conformance suite also checks that halving
the step halves the residual.

**Thermal Network, energy (`dU`, J).** Over 400 random runs of 200 steps, the worst was
1.0 × 10⁻⁶ J. At the extremes of the ranges, the residual stayed flat over long runs:

| Run                                                 | 10 000 steps | 150 000 steps | 1 000 000 steps |
| --------------------------------------------------- | -----------: | ------------: | --------------: |
| Triangle, 1e6 J/K each, 1000 / 100 / 1000 K, G 1000 |       1.2e-5 |        1.1e-5 |          7.5e-6 |
| Triangle, B 10 J/K, G 0.1                           |       1.4e-6 |        1.0e-6 |          1.0e-6 |
| Chain, 1e6 J/K each, G 0.1                          |       1.2e-5 |        1.1e-5 |          7.8e-6 |

That is at most 5.6 × 10⁻¹⁵ of the total energy. `dU` is recomputed from the temperatures
each time, so it does not accumulate. Bound: **1 × 10⁻⁴ J**.

## Choices these drove

- **Heat Grid's envelope.**
  - The temperatures in effect (the inputs `Thot`, `Tcold`, `T0`) and the starting
    temperatures (the params `Thot`, `T0`) are verified from 250 K to 400 K, where
    room-temperature material properties apply.
  - Every other param is verified over its whole range.
  - Thermal Network's envelope restricts nothing.
- **Heavy substepping.** Above 10 substeps per step, `diagnostics` reports
  `heavy-substepping` (info). The scenes as built need one; glass in wood needs 3; copper in
  wood 521.
- **Absolute energy bounds.** Neither engine has an observable for its total energy to scale
  a relative bound by, and adding one would change every golden trace. The claims
  `heat-grid/energy-conservation`, `heat-grid/energy-balance` and
  `thermal-network/energy-conservation` state the tight relative figures (1e-13, 1e-11,
  1e-12).
- **No ledger-drift false alarms.** The bounds sit 1.8–8 times above the worst measured, so
  `diagnostics` reports `ledger-drift` only for a genuine leak. The tests check it on a state
  with energy added by hand.
