# @simengr/kernel

Engine and equation contracts, units and dimensions, the quantity registry, physical
constants and numerics (seeded RNG, roots, ODEs, quadrature, statistics, special functions,
differentiation, interpolation). Pure TypeScript with no runtime dependencies: it runs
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
history was imported with it. Not yet published.

Licence: MIT.
