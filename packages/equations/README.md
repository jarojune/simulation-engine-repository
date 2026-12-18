# @simengr/equations

The equation registry and analytic models: kinetic theory, the laws of thermodynamics,
statistical mechanics, potentials and real gases, heat transfer and radiation,
fluctuations and information, real working fluids, and the head-loss laws of full pipes. Every equation carries worked examples,
its domain and its lineage, and passes the contract checks in `@simengr/verify`.

Depends only on `@simengr/kernel`, which it takes as a peer dependency so a program never
holds two copies of the quantity registry. The equation format (`defineEquation`,
`Equation`) is in the kernel.

Entry points:

- `@simengr/equations`: the registry, every equation, and the models as namespaces
  (`idealGasProcess`, `realGas`, `heatTransfer`, …).
- `@simengr/equations/real-fluids`: water and R134a properties and the cycles built from
  them. A separate entry because its tables are large (~36 KB gzipped).
- `@simengr/equations/models/<name>`: one model's functions by name, e.g.
  `import { isingExact } from '@simengr/equations/models/stat-mech'`. The same names as the
  model's namespace in the main entry.

## Head-loss laws

Phase 5, step 4: the laws `pipe-network` (EPANET stage 1) solves with, in two forms.

- **In the registry**, in their textbook SI forms, as toolkit equations (unit 0):
  `reynolds-pipe`, `darcy-weisbach`, `laminar-friction-factor`, `hagen-poiseuille`,
  `colebrook-white`, `swamee-jain`, `hazen-williams`, `chezy-manning` and `minor-loss`.
  Hazen–Williams C is a pure number, with the kernel's constant `k_HW` (0.849 m^0.37/s)
  carrying the units; Manning's n carries s/m^(1/3).
- **`@simengr/equations/models/head-loss`**, as EPANET 2.2 computes them: plain functions in
  SI for each pipe's resistance (once, in `init`) and for the head loss and its gradient
  dh/dQ (every iteration, allocation-free). They apply EPANET's coefficients (4.727, g = 32.2
  ft/s², 1.49, 0.02517) through EPANET's own conversions (1 ft = 0.3048 m, 1 ft³ = 0.028317
  m³), so a network can agree with OWA-EPANET to rounding. The friction factor is EPANET's:
  64/Re up to Re = 2000, Dunlop's cubic to 4000, Swamee–Jain beyond.

Claims, in `src/models/head-loss.test.ts`, tagged `@claim:head-loss/<id>`:

| Claim               | Class              | Statement                                                                                         | Measured    | Tolerance  |
| ------------------- | ------------------ | ------------------------------------------------------------------------------------------------- | ----------- | ---------- |
| `hazen-williams-si` | independent routes | EPANET's Hazen–Williams against v = 0.849 C R^0.63 S^0.54, D 25 mm to 2 m                         | 2.0 × 10⁻³  | 2.5 × 10⁻³ |
| `darcy-weisbach-si` | independent routes | EPANET's Darcy–Weisbach against 8 f L Q²/(π² g_n D⁵)                                              | 8.2 × 10⁻⁴  | 1 × 10⁻³   |
| `chezy-manning-si`  | independent routes | EPANET's Chezy–Manning against Q = (1/n) A R^(2/3) S^(1/2)                                        | 6.8 × 10⁻³  | 7.5 × 10⁻³ |
| `minor-loss-si`     | independent routes | EPANET's minor loss against K v²/(2 g_n)                                                          | 9.3 × 10⁻⁴  | 1 × 10⁻³   |
| `swamee-jain`       | independent routes | The friction factor against Colebrook–White, 4000 ≤ Re ≤ 10⁸, ε/D ≤ 0.01                          | 3.1 × 10⁻²  | 3.5 × 10⁻² |
| `epanet-port`       | independent routes | The friction factor and its slope against a line-by-line port of EPANET's C                       | 2.7 × 10⁻¹⁴ | 1 × 10⁻¹²  |
| `gradients`         | independent routes | Every dh/dQ against a five-point finite difference, laminar to turbulent                          | 3.4 × 10⁻¹² | 1 × 10⁻⁷   |
| `laminar`           | exact limit        | f = 64/Re up to Re = 2000; the laminar head loss is f r Q\|Q\| exactly                            | 3.3 × 10⁻¹⁶ | 1 × 10⁻¹³  |
| `epanet-manual`     | reference data     | The coefficients printed in the EPANET 2.2 manual (Table 3.1, §13.2), within half a printed digit | 0.6         | 1          |
| `smooth-joins`      | exact limit        | Dunlop's cubic meets 64/Re and Swamee–Jain in value and slope                                     | 6.1 × 10⁻¹⁴ | 1 × 10⁻¹²  |

The errors are relative. The four `-si` claims measure how far EPANET's rounded coefficients
take it from the textbook forms (up to 0.7 % for Chezy–Manning); `pipe-network` follows
EPANET, so that its comparison with OWA-EPANET (step 5) tests the solver, not the constants.
Classes that do not apply: conservation and statistical (deterministic pointwise laws with
no ledger) and convergence (nothing is discretised). `epanet-manual` measures each
coefficient's error in units of half the manual's last printed digit, so 1 is the edge. The
manual and EPANET's code disagree on one number: for Chezy–Manning the manual prints 4.66,
the value of 1.486 m^(1/3) in feet, while the code uses 1.49, which gives 4.634. These
functions follow the code, since `pipe-network` is compared with the program (owner's
decision, 2026-12-18).

## Fluid property data

The water and R134a tables in `src/models/data/` are generated by
`tools/fluid-tables/generate.py` with CoolProp 8.1.0 (MIT licence). Please cite CoolProp if
you use them: I. H. Bell, J. Wronski, S. Quoilin and V. Lemort, "Pure and pseudo-pure fluid
thermophysical property evaluation and the open-source thermophysical property library
CoolProp", _Ind. Eng. Chem. Res._ 53, 2498–2508 (2014),
[doi:10.1021/ie4033999](https://doi.org/10.1021/ie4033999). The values follow IAPWS-95 for
water ([doi:10.1063/1.1461829](https://doi.org/10.1063/1.1461829)) and Tillner-Roth and
Baehr (1994) for R134a ([doi:10.1063/1.555958](https://doi.org/10.1063/1.555958)).

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).
The code comes from [thermo-explore](https://github.com/jarojune/thermo-explore); its
history was imported with it.

Licence: MIT.
