# @simengr/quanta-exchange

Quanta Exchange: entropy as counting. Two Einstein solids sharing energy quanta, a small solid
against a reservoir, or the Ehrenfest urn, each driven by random hops that make every
microstate equally likely. A contract v2 engine: a manifest of plain data and live inputs.

```ts
import { quantaExchange } from '@simengr/quanta-exchange';
import { clampParams, createRng, defaultParams } from '@simengr/kernel';

const p = clampParams(quantaExchange.params, { ...defaultParams(quantaExchange.params) });
const rng = createRng(1);
const s = quantaExchange.init(p, rng);
quantaExchange.applyInputs!(s, { contact: 1, eps: p.eps }, p); // the solids touch
quantaExchange.step(s, p, 100_000, rng); // one step is one hop attempt
quantaExchange.observe(s, p).lnOmegaDeficit; // how far from the most probable split
```

- [`MODEL.md`](MODEL.md): the model card. It covers the equations, discretisation, units,
  assumptions, envelope, presets, claims (exact counting, Boltzmann's distribution, the
  Ehrenfest urn), cost, limitations and references.
- `quantaExchange.manifest`: the same declarations as data. Five presets are included.
- `verification/verification.json`: written by the tests and shipped in the package. It says
  which conformance checks and claims passed for this version, with the measured errors, and
  each statistical claim's designed failure rate.

It takes `@simengr/kernel` and `@simengr/equations` as peer dependencies: it counts microstates
with the equations package's Einstein-solid model (P3-D2). It needs kernel 0.3.0 or any later
0.x release, whose contract additions its manifest uses. Its page in the
[engine gallery](https://simengr-gallery.pages.dev/quanta-exchange/) shows the same
datasheet, the verification record and a live demo.

```bash
npm install @simengr/quanta-exchange @simengr/kernel @simengr/equations
```

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).
The code comes from [thermo-explore](https://github.com/jarojune/thermo-explore) at `4dedd6c`;
its history was imported with it. `golden/quanta-exchange.json` holds the golden traces
recorded from thermo-explore's own engine before the move
([baseline](../../docs/spikes/phase3-baseline/README.md)). The conformance suite checks that
this package reproduces every one of them bit for bit.

Licence: MIT.
