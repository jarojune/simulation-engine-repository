# Verified simulation engines: Phase 5 candidates

**Recommendation:** Build `vibration-lab` first to exercise the admission process. Make
`heat-exchanger` a pilot with an external application, and run a narrow EPANET comparison in
parallel.

## Scope and ranking

The `simulation-engine-repository` concept calls for standalone `@simengr` packages that give games,
learning sites, engineering tools, notebooks, and batch jobs the same engine and verification
evidence. The existing catalog covers 2D conduction, lumped thermal networks, molecular dynamics,
piston thermodynamics, energy exchange, and Ising Monte Carlo. The candidates below add capabilities
beyond that baseline.

- **Phase 5 ranking:** weights catalog expansion, verification strength, consumer usefulness, and
  effort to meet contract v2.
- **End-use ranking:** weights the decision a host can support, whether it can obtain the inputs,
  and whether a narrow first release is useful on its own.
- Both rankings are qualitative. Costs, accuracy tolerances, and reviewer availability have not been
  measured or confirmed. External solvers are proposed as comparison references, not runtime
  dependencies. The concept names EPANET as its first exploration; the separate exploration write-up
  was not reviewed here.

## 1. Core Phase 5 shortlist

| Rank | Candidate and first release                                                                                                                                                              | Why it belongs and how to verify it                                                                                                                                                                                                                                                                                                                                                                                                        | Estimated effort                              |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| 1    | **`vibration-lab`** — one driven translational mass–spring–damper, with live force input. No impacts or dry friction.                                                                    | Useful for game motion, controls, and teaching. Verify free decay, driven gain and phase, and the balance of mechanical energy, input work, and damping loss. Compare a matched model built with the [Modelica Standard Library](https://reference.wolfram.com/system-modeler/libraries/Modelica/Modelica.Mechanics.Translational.Components.SpringDamper.html).                                                                           | Low                                           |
| 2    | **`pipe-network`** — small full-pipe networks, fixed-head reservoirs, prescribed withdrawals, and one matched head-loss law. No pumps, tanks, valve controls, or water hammer initially. | Supports engineering sweeps. Test junction flow balance, head-loss residuals, analytic series and parallel cases, near-zero flow, and reversal. Compare signed flows and heads in a small loop with [EPANET 2.2](https://usepa.github.io/EPANET2.2/).                                                                                                                                                                                      | Medium–high                                   |
| 3    | **`acoustic-line`** — 1D linear pressure waves in a duct, with rigid ends and optionally one impedance interface.                                                                        | Adds wave propagation. Verify travel time, standing-wave frequencies, and reflection and transmission against analytic results and [Clawpack acoustics](https://www.clawpack.org/riemann_book/html/Acoustics.html). Measure convergence on smooth waves separately from pulse-front error.                                                                                                                                                 | Medium                                        |
| 4    | **`phase-change-slab`** — a 1D slab that melts or freezes by conduction, with no fluid motion.                                                                                           | Adds latent heat, melt fraction, and a moving front. Check boundary heat against stored enthalpy and front position against the [classical Stefan benchmark](https://arxiv.org/pdf/2301.06256v1.pdf) under matching conditions. [EnergyPlus](https://bigladdersoftware.com/epx/docs/25-1/engineering-reference/conduction-finite-difference-solution.html) is a possible independent comparison for a matched material and boundary setup. | Medium                                        |
| 5    | **`tracer-channel`** — passive advection and diffusion of an inert tracer in 1D at prescribed velocity.                                                                                  | Supports mixing and residence-time studies without a fluid solver. Check mass balance, non-negativity, smooth-pulse translation and spreading, and numerical smearing. Use [NIST FiPy](https://www.ctcms.nist.gov/~wd15/fipy/documentation/generated/examples/examples.convection.html) for a matched numerical comparison.                                                                                                                | Low–medium                                    |
| 6    | **`orbit-lab`** — planar two-body gravity first; add a few bodies only after the two-body claims pass.                                                                                   | Strong gallery and notebook use, with some overlap with Particle Lab numerics. Check Kepler period, phase error, angular momentum, and bounded energy error over a stated duration. Compare with [REBOUND](https://rebound.readthedocs.io/en/latest/integrators/) and exclude close encounters from the initial verified envelope.                                                                                                         | Medium                                        |
| 7    | **`shallow-channel`** — flat-bed, strictly wet 1D shallow-water flow.                                                                                                                    | Adds nonlinear waves and shocks. Test water-volume balance, depth positivity within the envelope, and a wet-bed dam-break solution using [Clawpack shallow-water references](https://www.clawpack.org/v5.12.x/riemann/Shallow_water_Riemann_solvers.html). Defer variable beds and wetting/drying.                                                                                                                                         | Higher if scope grows                         |
| 8    | **`brownian-trap`** — independent overdamped particles diffusing freely or in a harmonic trap.                                                                                           | Exercises seeded ensembles and uncertainty reporting, but expands the catalog less while four stochastic engines are already in migration. Verify free-diffusion mean-square displacement and trapped equilibrium variance. Compare distributions, not individual paths, with [OpenMM](https://docs.openmm.org/8.2.0/userguide/theory/04_integrators.html).                                                                                | Low solver effort; medium verification effort |

## 2. Additional candidates for end-use software

| Rank | Candidate                                                 | Decision the host can support                                                                                                       | First release and verification                                                                                                                                                                                                                                                                                                                                                                |
| ---- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | **`heat-exchanger`**                                      | HVAC and process tools: compare outlet temperatures, heat duty, and startup response across flow rates and exchanger sizes.         | Two single-phase counterflow streams with wall heat storage, live inlet conditions, and user-supplied heat-transfer parameters. Check the transient energy balance and the steady effectiveness–NTU result; compare with a matched [Modelica Buildings](https://simulationresearch.lbl.gov/modelica/releases/v10.1.0/help/Buildings_Fluid_HeatExchangers.html) example.                       |
| 2    | **`drive-cycle-energy`**                                  | Fleet and vehicle tools: compare how payload, grade, and speed change wheel-energy demand on the same route.                        | Prescribed speed and grade traces; report acceleration, climbing, rolling resistance, and drag contributions. Verify constant-speed and elevation-change cases, then compare matched road loads with [FASTSim](https://www.nlr.gov/docs/fy15osti/63623.pdf). No battery range, traffic prediction, or detailed powertrain in v1.                                                              |
| 3    | **`moist-air-zone`**                                      | Building-controls tools: test whether a ventilation or dehumidification schedule meets both temperature and humidity targets.       | One well-mixed zone with prescribed ventilation, heat gains, and moisture sources and removal. Report temperature, humidity, and sensible and latent loads. Verify energy and water-vapor balances and compare with [EnergyPlus zone balances](https://bigladdersoftware.com/epx/docs/8-0/engineering-reference/page-008.html). Flag saturation; do not predict surface condensation or mold. |
| 4    | **`detention-basin`**                                     | Civil site-planning tools: screen storage and outlet options by peak water level, discharge, and drawdown time.                     | One basin with prescribed inflow, a stage–storage curve, and an outlet or overflow. Check volume balance and analytic drain-down, then compare a matched event with [EPA SWMM](https://nepis.epa.gov/Exe/ZyPDF.cgi?Dockey=P10145M6.PDF). Defer rainfall-to-runoff prediction and flood mapping.                                                                                               |
| 5    | **`hot-water-storage`**                                   | Building-energy tools: compare tank sizes and heater schedules by how long the outlet stays above a target temperature.             | A vertical, stratified tank with draws, refill, heater input, and standby losses. Verify energy balance and the well-mixed limit; compare a draw-and-recovery cycle with [EnergyPlus stratified tanks](https://bigladdersoftware.com/epx/docs/8-2/engineering-reference/water-thermal-tanks.html). Stratification justifies a package rather than another Thermal Network preset.             |
| 6    | **Cold-chain holdover** — application first, engine later | Packaging and logistics tools: compare estimated payload temperature and time outside a chosen band under the same ambient profile. | Start with a Thermal Network example for an insulated box and payload. Add phase-change coolant only if it changes the decision. Require [chamber-test data](https://strathprints.strath.ac.uk/71003/7/Kucharek_etal_PTS2019_Assessment_of_insulating_package_performance_by_mathematical_modelling.pdf) for real packout claims; simulated hold time is not a qualification result.          |

### Extensions and watchlist

- **`pipe-network`: pump and storage extension.** Promote it if a water-operations host wants to
  compare time to minimum tank level and pumping energy. Tank volume supplies real time evolution
  while pipe flows remain quasi-steady, as in [EPANET extended-period
  hydraulics](https://nepis.epa.gov/Exe/ZyPDF.cgi/P10113EM.PDF?Dockey=P10113EM.PDF). Add it only
  after the initial hydraulic comparison passes.
- **`battery-equivalent-circuit`: scope decision first.** A one-RC Thevenin model could help runtime
  estimators and controller tests.
  [PyBaMM](https://docs.pybamm.org/en/stable/source/api/models/equivalent_circuit/thevenin.html)
  offers a comparison model. Require an explicit scope decision and measured cell data before making
  real-hardware voltage or runtime claims.

## 3. Recommended next steps

1. **Prove the admission process with `vibration-lab`.** Ship _free decay_ and _driven resonance_
   presets. Expose displacement, velocity, input work, damping loss, and the energy-balance
   residual. Replay the driven case from a Python notebook to exercise live inputs and cross-host
   reproducibility.
2. **Give `pipe-network` a go/no-go test.** Treat a step as a fresh equilibrium for current inputs,
   not a simulation of how equilibrium is reached. Require analytic agreement, a pinned EPANET
   comparison, bounded solve cost, and a clear nonconvergence diagnostic. Promote `acoustic-line`
   instead if the steady solve does not fit the driver.
3. **Pair `heat-exchanger` with a coil-selection or controls tool.** Replay an inlet-temperature and
   flow profile, compare two configurations, and export outlet temperatures, delivered heat, and
   out-of-envelope warnings. Use the pilot to test whether the engine supports the host's decision,
   not just whether it can draw a chart.

## 4. Admission and evidence

Use a pure, self-contained TypeScript contract v2 engine, with SI at the public boundary where
applicable, an allocation-free `step`, and a manifest declaring inputs, outputs, snapshots, ledgers,
the verified envelope, and measured cost. Run Node and worker conformance; apply the repository's
cross-JavaScript-engine replay check when its exact-math work lands. Keep coupling out of the first
releases.

Define claims and tolerances before measuring. Use applicable analytic limits, conservation or
balance checks, convergence, independent comparisons, statistical tests, and reference data.
Statistical claims should declare their failure rate and pass the 200-seed sweep. Document
assumptions, limitations, and references in the model card; use the repository's independent physics
review and applicable specialist review and CI reference requirements. Publish a versioned
`verification.json`, record golden cases at seeds 1, 2, and 3, and ship at least two gallery
presets.

**Golden traces establish replay, not physical accuracy.** A matched reference solver provides
numerical corroboration; measurements are still needed before claiming performance for a real asset
or configuration.
