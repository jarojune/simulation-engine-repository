# @simengr/driveline

Driveline: shafts with inertia joined by torsion springs with dampers, rigid gears and a
friction clutch, as five built-in scenes chosen by the `scene` param: a two- and a three-inertia
torsional rig, a gear pair, a clutch between two shafts, and an engine, clutch, gearbox and
wheel. The drive torque, the load torque and the clutch's engagement are live inputs. The
engine keeps an energy ledger and an angular momentum ledger, both closed to rounding.

```ts
import { driveline } from '@simengr/driveline';
import { clampParams, createRng, defaultParams } from '@simengr/kernel';

const p = clampParams(driveline.params, defaultParams(driveline.params));
const rng = createRng(1);
const s = driveline.init(p, rng);
const dt = driveline.timestep(p);
for (let i = 0; i < 1000; i++) driveline.step(s, p, dt, rng);
driveline.observe(s, p).omega1; // rad/s
driveline.diagnostics!(s, p); // [] inside the verified envelope
```

- [`MODEL.md`](MODEL.md): the model card. It covers the equations, discretisation, units,
  assumptions, envelope, ledgers, presets, claims, cost, limitations and references.
- `driveline.manifest`: the same declarations as data.
- `verification/verification.json`: written by the tests and shipped in the package. It says
  which conformance checks and claims passed for this version, with the measured errors.

```bash
npm install @simengr/driveline @simengr/kernel
```

`golden/driveline.json` holds the golden traces, recorded from this repository with
`pnpm golden:record driveline` once the claims passed (P4-D12). The conformance suite
checks that the package reproduces every one of them bit for bit.

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).

Licence: MIT.
