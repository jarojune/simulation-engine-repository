# @simengr/pipe-network

Pipe Network: steady flows and heads in a network of water pipes, a contract v2 engine. It
ports stage 1 of EPANET 2.2's hydraulics (junctions, fixed-head reservoirs and pipes under
Hazen–Williams, Darcy–Weisbach or Chezy–Manning) with EPANET's global gradient solver, and
agrees with OWA-EPANET to within both solvers' last corrections, 10⁻¹³ m on most networks.

The network is the model (ADR 0027), a JSON description in SI units:

```ts
import { pipeNetwork } from '@simengr/pipe-network';
import { clampParams, createRng, defaultParams, prepareModel } from '@simengr/kernel';

const model = prepareModel(pipeNetwork.manifest, {
  headLoss: 'hazen-williams',
  junctions: [{ id: 'J', elevation: 10, demand: 0.05 }], // m, m³/s
  reservoirs: [{ id: 'R', head: 50 }], // m
  pipes: [{ id: 'P', from: 'R', to: 'J', length: 1000, diameter: 0.3, roughness: 120 }],
});
const p = clampParams(pipeNetwork.params, defaultParams(pipeNetwork.params));
const rng = createRng(1);
const s = pipeNetwork.init(p, rng, model); // solves once
pipeNetwork.applyInputs!(s, { demandMultiplier: 1.5, headShift: 0 }, p);
pipeNetwork.step(s, p, pipeNetwork.timestep(p), rng); // re-solves for the new inputs
pipeNetwork.results!(s).heads; // m, one per junction
pipeNetwork.diagnostics!(s, p); // [] inside the verified envelope
```

Demands are reported as met whatever the pressure. Set the param `servicePressure` (m) to be
warned of junctions below it.

- [`MODEL.md`](MODEL.md): the model card. It covers the equations, the solver, units,
  assumptions, envelope, ledgers, presets, claims, cost, limitations and references.
- `pipeNetwork.manifest`: the same declarations as data, with the network's JSON Schema and
  the example networks.
- `verification/verification.json`: written by the tests and shipped in the package. It says
  which conformance checks and claims passed for this version, with the measured errors.
- [`reference/`](reference): the figures OWA-EPANET 2.2 computes for 45 cases under all three
  laws, recorded by a dev-only script, and how to record them again.
- [`networks/`](networks): for the tests, modified versions of EPANET's Net1 to Net3 (not the
  published networks; the reference README lists every change) and six ill-conditioned networks.

```bash
npm install @simengr/pipe-network @simengr/kernel
```

`golden/pipe-network.json` holds the golden traces, recorded from this repository with
`pnpm golden:record pipe-network` once the claims passed (P4-D12). The conformance suite
checks that the package reproduces every one of them bit for bit.

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).

Licence: MIT.
