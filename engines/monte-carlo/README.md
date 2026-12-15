# @simengr/monte-carlo

Monte Carlo spins: the two-state paramagnet and the 2D Ising model on an L × L lattice with
periodic boundaries, sampled by the Metropolis algorithm, in reduced units. A contract v2
engine: a manifest of plain data, live inputs and diagnostics.

```ts
import { monteCarlo } from '@simengr/monte-carlo';
import { clampParams, createRng, defaultParams } from '@simengr/kernel';

const p = clampParams(monteCarlo.params, { ...defaultParams(monteCarlo.params), L: 32 });
const rng = createRng(1);
const s = monteCarlo.init(p, rng);
for (let sweep = 0; sweep < 2000; sweep++) {
  monteCarlo.applyInputs!(s, { kT: 2.0, h: 0 }, p); // k_BT and the field, in units of ε (= J here)
  monteCarlo.step(s, p, 1, rng); // one step is one sweep
}
monteCarlo.observe(s, p).absM; // |magnetisation| per spin
monteCarlo.diagnostics!(s, p); // [] inside the verified envelope
```

- [`MODEL.md`](MODEL.md): the model card. It covers the equations, discretisation, units,
  assumptions, envelope, presets, claims (Onsager, Yang, the tanh law, exact enumeration),
  cost, limitations and references.
- `monteCarlo.manifest`: the same declarations as data. Four presets are included.
- `verification/verification.json`: written by the tests and shipped in the package. It says
  which conformance checks and claims passed for this version, with the measured errors, and
  each statistical claim's designed failure rate.

```bash
npm install @simengr/monte-carlo @simengr/kernel
```

It takes `@simengr/kernel` 0.3.0 or any later 0.x release as a peer dependency: its manifest
uses the contract additions of kernel 0.3.0. Its page in the
[engine gallery](https://simengr-gallery.pages.dev/monte-carlo/) shows the same
datasheet, the verification record and a live demo.

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).
The code comes from [thermo-explore](https://github.com/jarojune/thermo-explore) at `4dedd6c`;
its history was imported with it. `golden/monte-carlo.json` holds the golden traces recorded
from thermo-explore's own engine before the move
([baseline](../../docs/spikes/phase3-baseline/README.md)). The conformance suite checks that
this package reproduces every one of them bit for bit.

Licence: MIT.
