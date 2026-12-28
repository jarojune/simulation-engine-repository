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

`exact` holds `exp`, `log`, `pow`, `sin`, `cos` and their kin, computed from +, −, ×, ÷ and √ only
(a port of fdlibm), so every JavaScript engine returns the same bits, where `Math`'s own may differ
in the last one. They are within 1 ulp of the correctly rounded result (2 to 2.5 for `log10`,
`atan2` and the hyperbolic functions):

```ts
import { exact } from '@simengr/kernel';
exact.exp(-1.5);
```

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).
The code comes from [thermo-explore](https://github.com/jarojune/thermo-explore); its
history was imported with it. Published on npm with provenance; contract v2 arrives in 0.2.0.

Licence: MIT.
