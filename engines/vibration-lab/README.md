# @simengr/vibration-lab

One mass on a linear spring with a viscous damper, driven by a sinusoidal force and a live
force a host sets between steps: free decay in all three damping regimes, resonance and the
work that drives it. Implicit midpoint rule, with an energy ledger that closes to rounding. A
contract v2 engine, checked against the analytic solutions and against Project Chrono.

```ts
import { vibrationLab } from '@simengr/vibration-lab';
import { clampParams, createRng, defaultParams } from '@simengr/kernel';

const p = clampParams(vibrationLab.params, {
  ...defaultParams(vibrationLab.params),
  driveAmplitude: 1, // N
  driveFrequency: 10, // rad/s, the natural frequency √(k/m) at the defaults
});
const rng = createRng(1);
const s = vibrationLab.init(p, rng);
const dt = vibrationLab.timestep(p);
for (let i = 0; i < 1000; i++) {
  vibrationLab.applyInputs!(s, { force: 0 }, p); // N, on top of the drive
  vibrationLab.step(s, p, dt, rng);
}
vibrationLab.observe(s, p).x; // m
vibrationLab.observe(s, p).driveWork; // J
vibrationLab.diagnostics!(s, p); // [] inside the verified envelope
```

- [`MODEL.md`](MODEL.md): the model card. It covers the equations, discretisation, units,
  assumptions, envelope, ledgers, presets, claims, cost, limitations and references.
- `vibrationLab.manifest`: the same declarations as data. Four presets are included.
- `verification/verification.json`: written by the tests and shipped in the package. It says
  which conformance checks and claims passed for this version, with the measured errors.

```bash
npm install @simengr/vibration-lab @simengr/kernel
```

`golden/vibration-lab.json` holds the golden traces, recorded from this repository with
`pnpm golden:record vibration-lab` once the claims passed (P4-D12). The conformance suite
checks that the package reproduces every one of them bit for bit. `reference/pychrono.json`
holds the PyChrono traces the independent-routes claim compares against (see
[`reference/README.md`](reference/README.md)).

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).

Licence: MIT.
