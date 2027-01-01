# @simengr/beam

One straight, uniform beam in bending: a cantilever, simply supported or fixed at both ends, under a
point load and a uniform load that a host changes as it runs. It gives the motion; the deflection,
bending moments, shear forces and support reactions at rest under the loads; and the six lowest
natural frequencies with their mode shapes. Cubic finite elements and
average-acceleration Newmark, with an energy ledger that closes to rounding. A contract v2 engine,
checked against exact solutions, ROSS and Project Chrono.

```ts
import { beam } from '@simengr/beam';
import { clampParams, createRng, defaultParams } from '@simengr/kernel';

// A steel strip, 1 m × 50 mm × 10 mm, held at one end.
const p = clampParams(beam.params, { ...defaultParams(beam.params), EI: 875, rhoA: 3.925, L: 1 });
const rng = createRng(1);
const s = beam.init(p, rng);
beam.results!(s).frequencies; // rad/s, the lowest six

beam.applyInputs!(s, { pointLoad: 20, uniformLoad: 0 }, p); // N at the tip, N/m
const dt = beam.timestep(p);
for (let i = 0; i < 1000; i++) beam.step(s, p, dt, rng);
beam.observe(s, p).deflection; // m, now, at the load
beam.observe(s, p).staticDeflection; // m, where it will settle: PL³/3EI
beam.results!(s).staticReactions; // N, [20, 0]: the support carries the load
beam.results!(s).staticMomentExtremes; // N·m, [-20, 0]: −PL at the support
beam.diagnostics!(s, p); // [] when no limit is passed; advice, not proof that the model fits
```

The default step suits motion the first mode dominates, and the moments, shears and
reactions are those at rest, not the peaks of a motion. Stresses are not reported. The model card gives
the signs of the forces, and says how to choose a step for higher modes, and what the supports assume.

- [`MODEL.md`](MODEL.md): the model card. It covers the equations, discretisation, units,
  assumptions, envelope, ledgers, presets, claims, cost, limitations and references.
- `beam.manifest`: the same declarations as data.
- `verification/verification.json`: written by the tests and shipped in the package. It says
  which conformance checks and claims passed for this version, with the measured errors.

```bash
npm install @simengr/beam @simengr/kernel
```

`golden/beam.json` holds the golden traces, recorded from this repository with
`pnpm golden:record beam` once the claims passed (P4-D12). The conformance suite
checks that the package reproduces every one of them bit for bit.

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).

Licence: MIT.
