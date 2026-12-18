# @simengr/kernel

Engine contracts (v1, and v2 with manifests, inputs, ledgers and snapshot layouts), the
equation format, units and dimensions, the quantity registry, physical constants and numerics
(seeded RNG, roots, ODEs, quadrature, statistics, special functions, differentiation,
interpolation, and a sparse Cholesky solver with a dense one as its oracle). Pure TypeScript with no runtime dependencies: it runs
unchanged in Node, a Web Worker or a browser.

```ts
import { createRng, brent, defineEquation } from '@simengr/kernel';
import { k_B, R } from '@simengr/kernel/constants'; // also available as `constants.k_B`
```

Entry points:

- `@simengr/kernel`: everything above. Constants and quantities are namespaces
  (`constants`, `quantities`).
- `@simengr/kernel/constants`: the constants as individual exports.

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).
The code comes from [thermo-explore](https://github.com/jarojune/thermo-explore); its
history was imported with it. Published on npm with provenance; contract v2 arrives in 0.2.0.

Licence: MIT.
