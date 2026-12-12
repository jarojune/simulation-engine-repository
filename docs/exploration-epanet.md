# Exploration: EPANET engines after thermo-explore

- **Status:** exploration, not a plan. The owner answered its three open questions on
  2026-12-12 (section 8): the port is worth doing, it starts with steady-state hydraulics, and
  networks use a JSON shape.
- **Date:** 2026-12-12
- **Checked against:** OWA-EPANET `dev` at `57d8bd8` (2026-10-26; latest release 2.3.5), and
  this repository's contract v2 ([ADR 0011](adr/0011-engine-contract-v2.md),
  [ADR 0012](adr/0012-snapshot-layouts.md), [ADR 0013](adr/0013-conformance-suite.md)).

EPANET models water distribution networks: hydraulics (flows, pressures, tank levels) and
water quality (chlorine, age, source tracing) through pipes, pumps, valves and tanks. Porting
it would be the first family of engines from outside thermo-explore, and a good test of how
general the repository is.

The physics fits the methodology well: it is deterministic, conserves mass at every node and
already keeps flow and mass balances. The difficulty is the contract. A network does not fit
contract v2's numeric params, its results are per-element arrays, and its time steps are not
fixed. Those gaps are worth knowing before the kernel reaches 1.0.

---

## 1. EPANET today

- **Source and licence.** The maintained version is OWA-EPANET, developed by Open Water
  Analytics on GitHub under the MIT licence. EPA's 2.2 release was made together with OWA.
  The latest release is 2.3.5; 2.3 added a positional control valve, FAVAD pressure-dependent
  pipe leakage, enabling and disabling controls, and a flow balance report.
- **Size.** About 29,000 lines of C in `src/`, counted at `57d8bd8`. About 10,000 of them are
  the numerical core:

  | Part                    | Files                                                                                          | Lines | Needed for a port             |
  | ----------------------- | ---------------------------------------------------------------------------------------------- | ----- | ----------------------------- |
  | Hydraulics              | `hydraul.c`, `hydcoeffs.c`, `hydsolver.c`, `hydstatus.c`, `smatrix.c`, `genmmd.c`, `leakage.c` | 6,126 | Yes                           |
  | Water quality           | `quality.c`, `qualroute.c`, `qualreact.c`                                                      | 2,225 | Yes                           |
  | Rule-based controls     | `rules.c`                                                                                      | 1,523 | Yes, in a later stage         |
  | Flow balance            | `flowbalance.c`                                                                                | 183   | Yes (it is the ledger)        |
  | `.inp` reading, writing | `input1.c`, `input2.c`, `input3.c`, `inpfile.c`                                                | 4,764 | As a separate package         |
  | Reports, output files   | `report.c`, `output.c`                                                                         | 2,443 | No                            |
  | Toolkit API             | `epanet.c`, `epanet2.c`                                                                        | 7,439 | No (the contract replaces it) |

- **Methods.** Hydraulics uses Todini's Global Gradient Algorithm, solving the linear system at
  each iteration with a sparse Cholesky factorisation after a multiple-minimum-degree
  reordering. Water quality moves water in discrete segments along each pipe (a Lagrangian
  method) and applies bulk and wall reactions.
- **Internal units.** EPANET converts every input to feet and cubic feet per second, whatever
  units the network file uses (`input1.c`, `Ucf[]`).
- **Tests upstream.** Unit tests for each part of the toolkit API in `tests/`, and a
  regression suite (nrtest) that compares results on example networks against stored
  benchmarks kept in the `epanet-example-networks` repository.
- **EPANET in JavaScript already exists.** epanet-js runs the toolkit compiled to WebAssembly,
  in the browser or in Node, under the MIT licence. Its `@epanet-js/epanet-engine` package
  has builds for EPANET 2.2 to 2.3.x, with optional EPANET-MSX (several water quality species
  at once).

## 2. Fit with the methodology

| Practice                   | EPANET                                                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Physics scope              | Fluid mechanics in pressurised pipes, plus advection and reaction. Within the "physics first" scope (concept E1).                                      |
| Deterministic              | No random numbers. The same network and settings reproduce a run exactly.                                                                              |
| Ledgers                    | Flow balance (inflow = demand + leakage + storage change + outflow) and water quality mass balance are already computed upstream.                      |
| Claims                     | Many cases have exact answers (section 5), and the C engine can serve as an independent reference.                                                     |
| Pure, allocation-free step | Feasible: the solver's arrays can be sized once from the network in `init`.                                                                            |
| SI at the boundary         | A port can work in SI. It would then match the C engine within a tolerance, not bit for bit, because EPANET computes in US customary units internally. |

## 3. How a network splits into usable pieces

A network solver cannot run one pipe at a time: the hydraulic solve is global, and every
pipe's flow depends on the rest of the network. Three layers can still each be used on their
own.

1. **Component laws, no network.** Head loss (Hazen–Williams, Darcy–Weisbach, Chezy–Manning),
   minor losses, pump curves, valve behaviour, emitters, pressure-dependent demand, FAVAD
   leakage and reaction kinetics are plain functions. They belong in `@simengr/equations`
   next to the thermo models, and a pipe-sizing or pump-selection tool can use them directly.
2. **A hydraulics engine that takes a network.** "Whole network" can be small: one pipe
   between two reservoirs is a valid network and a verification case. A builder API lets a
   program make a network in code, as EPANET's own API has allowed since 2.2.
3. **A water quality engine that takes a network and its flows.** It needs flows over time,
   not the hydraulic solver; EPANET can already run water quality from a saved hydraulics
   file. As its own engine it could take flows from the hydraulics engine, from sensor data,
   or from another tool.

Packages would follow the layers: component laws in `@simengr/equations`, a hydraulics
engine, a water quality engine joined to it only by a "flows over time" interface, and an
`.inp` reader that translates files into the engines' JSON network shape. The engines never
see `.inp` text.

The shape is not new. Heat Grid takes a whole grid of materials and Thermal Network a set of
bodies and contacts; both get their layouts from built-in scenes chosen by a param. EPANET's
networks are just too varied for a list of built-in scenes.

## 4. Contract v2 against EPANET

| Need                    | Contract v2 today                                                                                                                                   | Gap                                                                                                                                                   |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| A network as input      | Params are `Record<string, number>`. Presets are named param overrides.                                                                             | A structured model input (nodes, links, curves, patterns, controls) in a JSON shape with a schema, passed to `init`.                                  |
| Per-element results     | Observables are scalars. Snapshot layouts allow arrays sized by header fields ([ADR 0012](adr/0012-snapshot-layouts.md)), as `float32` render data. | Heads and flows fit a snapshot for display. Verification and hosts need `float64` results, keyed by element id.                                       |
| Steps of varying length | `timestep(params)` gives one dt per params; `step(state, params, dt)` advances by it.                                                               | The step must be cut short when a tank fills or empties, a control fires or a pattern changes. The engine has to report the time it actually covered. |
| Per-element inputs      | Inputs are a fixed set declared in the manifest.                                                                                                    | Pump speeds, valve settings and demand multipliers are inputs per element, so the set depends on the network.                                         |
| Ledger tolerance        | `rounding`, or `order` (shrinks as dtᵒʳᵈᵉʳ).                                                                                                        | A `solver` class bounded by the iterative solver's convergence tolerance, which is neither.                                                           |
| Allocation budget       | 32 bytes per step, measured over 10,000 steps ([ADR 0013](adr/0013-conformance-suite.md)).                                                          | None expected, if the solver's arrays are sized once in `init`.                                                                                       |

v2 was added to v1 without breaking it, and most of these gaps can be closed the same way,
with optional members and fields. The change to step length is the exception, because it
touches the hot loop and every host's driver. It needs a design (for example, `step` returning
the time it covered, or a separate `nextEvent`) that leaves fixed-step engines unchanged.

## 5. Verification ideas

| Claim class        | Example                                                                                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exact solution     | Single pipe between two reservoirs: the flow matches the closed form for Hazen–Williams and Darcy–Weisbach. Series and parallel equivalent pipes.           |
| Conservation       | Flow balances at every junction and head loss sums to zero around every loop, within the solver tolerance. Tank volume change equals net inflow over a run. |
| Exact solution     | Water quality: a pulse arrives after exactly the pipe's travel time, because segment transport does not smear fronts. First-order decay matches C₀e⁻ᵏᵗ.     |
| Conservation       | Water quality mass balance closes, as EPANET's own mass balance report does.                                                                                |
| Independent routes | The port agrees with OWA-EPANET 2.3.x on Net1, Net2, Net3 and public benchmark networks, in heads, flows and quality, at every reporting period.            |

## 6. Three ways to bring it in

| Option                        | What it is                                                                                     | For                                                                         | Against                                                                                                   |
| ----------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| A. Wrap the WebAssembly build | An engine whose `step` calls `@epanet-js/epanet-engine`                                        | Quick, complete, exactly EPANET                                             | Breaks "pure TypeScript, no runtime dependencies" (concept E3); internals can only be tested from outside |
| B. Full TypeScript port       | Core, `.inp` reader and rules rewritten in TypeScript                                          | Fits the methodology completely; readable solver; step-by-step control      | About 15,000 lines with the reader; has to track upstream fixes (five patch releases since 2.3)           |
| C. Hybrid                     | The WebAssembly build as a dev-only reference package; the core ported to TypeScript in stages | Every stage is checked against EPANET itself; runtime stays pure TypeScript | Two code paths to maintain while the port is incomplete                                                   |

Option C is the leading candidate. The reference package would be a dev dependency only, used
by claims and by the gallery's comparison pages, which is consistent with concept E3. The
port would be admitted stage by stage, each stage only when it matches the reference on the
benchmark networks and passes its exact-solution claims:

1. Steady-state hydraulics: pipes, junctions, reservoirs. This is the first release.
2. Extended-period hydraulics: tanks, pumps, demand patterns, simple controls.
3. Valves.
4. Water quality: age, trace, single-species reactions.
5. Rule-based controls, pressure-dependent demand, leakage.

EPANET-MSX (several water quality species) would stay out of scope.

## 7. Where it would fit

EPANET would come under phase 5 (new engines), after the stochastic engines and the hosts
beyond the browser, and it would go through the admission criteria like any new engine. The
contract gaps in section 4 should be designed before the kernel reaches 1.0
([ADR 0015](adr/0015-kernel-1-0-criteria.md)), with EPANET as the test case, so they arrive
as additions rather than breaking changes.

## 8. Answered questions

Answered by the owner on 2026-12-12.

1. **Is a port worth it? Yes.** The goal is engines that are standardised, verified and
   portable, and a port is the only way EPANET gets all three. It is also a good test of how
   general the contract is. epanet-js remains the reference to check against, not the thing
   to ship.
2. **First stage: steady-state hydraulics.** It is published on its own, without waiting for
   extended-period runs. It needs only two of the contract gaps in section 4: the network
   input and per-element results. Steps of varying length wait for stage 2, where tanks and
   controls need them.
3. **Network shape: JSON.** Networks are described in a JSON shape of the engines' own, with
   a schema. The `.inp` reader is a separate package that translates EPANET files into it, so
   the engines never parse `.inp` text.

## Sources

- [OWA-EPANET on GitHub](https://github.com/OpenWaterAnalytics/EPANET): source, licence, tests,
  release notes; source counted at `57d8bd8`.
- [OWA-EPANET releases](https://github.com/OpenWaterAnalytics/EPANET/releases): 2.3 features and
  the 2.3.1–2.3.5 patches.
- [USEPA EPANET 2.2 archive](https://github.com/USEPA/EPANET2.2): EPA's release made with OWA.
- [epanet-js](https://github.com/modelcreate/epanet-js) and
  [`@epanet-js/epanet-engine`](https://www.npmjs.com/package/@epanet-js/epanet-engine): EPANET
  compiled to WebAssembly.
- [epanet-example-networks](https://github.com/OpenWaterAnalytics/epanet-example-networks):
  upstream regression benchmarks.
- [Exeter Centre for Water Systems benchmarks](https://www.exeter.ac.uk/research/centres/cws/resources/benchmarks/):
  public benchmark networks in EPANET format.
