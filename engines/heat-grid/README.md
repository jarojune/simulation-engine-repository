# @simengr/heat-grid

2D finite-volume heat conduction in a plate of mixed materials (explicit, flux form), with
heaters, coolers, held or convective edges, painting and entropy bookkeeping. A contract v2
engine: a manifest of plain data, live inputs and diagnostics.

```ts
import { heatGrid } from '@simengr/heat-grid';
import { clampParams, createRng, defaultParams } from '@simengr/kernel';

const p = clampParams(heatGrid.params, { ...defaultParams(heatGrid.params), scene: 1 });
const rng = createRng(1);
const s = heatGrid.init(p, rng);
const dt = heatGrid.timestep(p);
for (let i = 0; i < 1000; i++) {
  heatGrid.applyInputs!(s, { Thot: 400, Tcold: 273.15, T0: 293.15, hconv: 25 }, p);
  heatGrid.step(s, p, dt, rng);
}
heatGrid.observe(s, p).flowHot; // W per metre of depth
heatGrid.diagnostics!(s, p); // [] inside the verified envelope
```

- [`MODEL.md`](MODEL.md): the model card. It covers the equations, discretisation, units,
  assumptions, envelope, ledgers, presets, claims, cost, limitations and references.
- `heatGrid.manifest`: the same declarations as data. Five presets are included.
- `verification/verification.json`: written by the tests and shipped in the package. It says
  which conformance checks and claims passed for this version, with the measured errors.

```bash
npm install @simengr/heat-grid @simengr/kernel
```

It takes `@simengr/kernel` 0.2.0 or any later 0.x release as a peer dependency: contract v2
arrived in kernel 0.2.0. Its page in the
[engine gallery](https://simengr-gallery.pages.dev/heat-grid/) shows the same datasheet and
verification record.

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).
The code comes from [thermo-explore](https://github.com/jarojune/thermo-explore) at `d6d551c`;
its history was imported with it. `golden/heat-grid.json` holds the golden traces recorded
from thermo-explore's own engine before the move
([baseline](../../docs/spikes/phase2-baseline/README.md)). The conformance suite checks that
this package reproduces every one of them bit for bit.

Licence: MIT.
