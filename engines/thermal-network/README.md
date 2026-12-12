# @simengr/thermal-network

Up to three lumped bodies exchanging heat through thermal contacts (RK4), with a movable
thermometer, energy and entropy bookkeeping. A contract v2 engine: a manifest of plain data
and diagnostics. It has no live inputs in phase 2.

```ts
import { thermalNetwork } from '@simengr/thermal-network';
import { clampParams, createRng, defaultParams } from '@simengr/kernel';

const p = clampParams(thermalNetwork.params, {
  ...defaultParams(thermalNetwork.params),
  layout: 1,
});
const rng = createRng(1);
const s = thermalNetwork.init(p, rng);
for (let i = 0; i < 1000; i++) thermalNetwork.step(s, p, thermalNetwork.timestep(p), rng);
thermalNetwork.observe(s, p).dS; // J/K, never negative
```

- [`MODEL.md`](MODEL.md): the model card. It covers the equations, discretisation, units,
  assumptions, envelope, ledger, presets, claims, cost, limitations and references.
- `thermalNetwork.manifest`: the same declarations as data. Four presets are included.
- `verification/verification.json`: written by the tests and shipped in the package. It says
  which conformance checks and claims passed for this version, with the measured errors.

```bash
npm install @simengr/thermal-network @simengr/kernel
```

It takes `@simengr/kernel` 0.2.0 or any later 0.x release as a peer dependency: contract v2
arrived in kernel 0.2.0. Its page in the
[engine gallery](https://simengr-gallery.pages.dev/thermal-network/) shows the same datasheet and
verification record.

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).
The code comes from [thermo-explore](https://github.com/jarojune/thermo-explore) at `d6d551c`;
its history was imported with it. `golden/thermal-network.json` holds the golden traces
recorded from thermo-explore's own engine before the move
([baseline](../../docs/spikes/phase2-baseline/README.md)). The conformance suite checks that
this package reproduces every one of them bit for bit.

Licence: MIT.
