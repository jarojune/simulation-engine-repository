# @simengr/pipe-network

Pipe Network: a contract v2 engine. Generated from the repository's template engine, a
damped harmonic oscillator; describe the new engine here in two or three sentences.

```ts
import { pipeNetwork } from '@simengr/pipe-network';
import { clampParams, createRng, defaultParams } from '@simengr/kernel';

const p = clampParams(pipeNetwork.params, defaultParams(pipeNetwork.params));
const rng = createRng(1);
const s = pipeNetwork.init(p, rng);
const dt = pipeNetwork.timestep(p);
for (let i = 0; i < 1000; i++) pipeNetwork.step(s, p, dt, rng);
pipeNetwork.observe(s, p).E; // J
pipeNetwork.diagnostics!(s, p); // [] inside the verified envelope
```

- [`MODEL.md`](MODEL.md): the model card. It covers the equations, discretisation, units,
  assumptions, envelope, ledgers, presets, claims, cost, limitations and references.
- `pipeNetwork.manifest`: the same declarations as data.
- `verification/verification.json`: written by the tests and shipped in the package. It says
  which conformance checks and claims passed for this version, with the measured errors.

```bash
npm install @simengr/pipe-network @simengr/kernel
```

`golden/pipe-network.json` holds the golden traces, recorded from this repository with
`pnpm golden:record pipe-network` once the claims passed (P4-D12). The conformance suite
checks that the package reproduces every one of them bit for bit.

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).

Licence: MIT.
