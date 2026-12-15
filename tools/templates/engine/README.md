# @simengr/**ENGINE_ID**

**ENGINE_TITLE**: a contract v2 engine. Generated from the repository's template engine, a
damped harmonic oscillator; describe the new engine here in two or three sentences.

```ts
import { __engineExport__ } from '@simengr/__ENGINE_ID__';
import { clampParams, createRng, defaultParams } from '@simengr/kernel';

const p = clampParams(__engineExport__.params, defaultParams(__engineExport__.params));
const rng = createRng(1);
const s = __engineExport__.init(p, rng);
const dt = __engineExport__.timestep(p);
for (let i = 0; i < 1000; i++) __engineExport__.step(s, p, dt, rng);
__engineExport__.observe(s, p).E; // J
__engineExport__.diagnostics!(s, p); // [] inside the verified envelope
```

- [`MODEL.md`](MODEL.md): the model card. It covers the equations, discretisation, units,
  assumptions, envelope, ledgers, presets, claims, cost, limitations and references.
- `__engineExport__.manifest`: the same declarations as data.
- `verification/verification.json`: written by the tests and shipped in the package. It says
  which conformance checks and claims passed for this version, with the measured errors.

```bash
npm install @simengr/__ENGINE_ID__ @simengr/kernel
```

`golden/__ENGINE_ID__.json` holds the golden traces, recorded from this repository with
`pnpm golden:record __ENGINE_ID__` once the claims passed (P4-D12). The conformance suite
checks that the package reproduces every one of them bit for bit.

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).

Licence: MIT.
