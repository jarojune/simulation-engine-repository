# @simengr/torsional-modes

A shaft line in twist: rotors in a row, joined by elastic shafts and gears. A host describes the
line and the torques that come round as it turns. The engine gives its natural frequencies and mode
shapes, the running speeds at which those torques meet them, and the torque they set swinging in
each shaft. A contract v2 engine, and the first in which time means nothing: one step evaluates it.
Checked against closed forms, Holzer's method, ROSS and Driveline's motion in time.

```ts
import { torsionalModes } from '@simengr/torsional-modes';
import { createRng, defaultParams, prepareModel } from '@simengr/kernel';

const line = prepareModel(torsionalModes.manifest, {
  inertias: [
    { id: 'motor', inertia: 0.8 }, // kg·m²; the first one's speed is the running speed
    { id: 'pump', inertia: 0.25 },
  ],
  springs: [{ id: 'coupling', from: 'motor', to: 'pump', stiffness: 4e4 }], // N·m/rad
  gears: [],
  orders: [{ id: 'vanes', at: 'pump', order: 6, torque: 3 }], // 3 N·m, six times a turn
});
const p = { ...defaultParams(torsionalModes.params), speed: 150 }; // rad/s
const s = torsionalModes.init(p, createRng(1), line);

torsionalModes.results!(s).frequencies; // rad/s, [458.3]
torsionalModes.results!(s).criticalSpeeds; // rad/s, [76.4]: a sixth of it
torsionalModes.applyInputs!(s, { speed: 78 }, p);
torsionalModes.results!(s).springTorques; // N·m, the amplitude in the coupling
torsionalModes.diagnostics!(s, p); // near-critical-speed, and what it is close to
```

The torques are vibratory amplitudes: the steady torque the line transmits is not in them. The
damping ratio is the host's to choose, and the response near a critical speed depends on it.

- [`MODEL.md`](MODEL.md): the model card. It covers the equations, discretisation, units,
  assumptions, envelope, ledgers, presets, claims, cost, limitations and references.
- `torsionalModes.manifest`: the same declarations as data, with four example lines.
- `checkLine(model)`: every reason a line would be refused, such as a branch or a loop.
- `verification/verification.json`: written by the tests and shipped in the package. It says
  which conformance checks and claims passed for this version, with the measured errors.

```bash
npm install @simengr/torsional-modes @simengr/kernel
```

`golden/torsional-modes.json` holds the golden traces, recorded from this repository with
`pnpm golden:record torsional-modes` once the claims passed (P4-D12). The conformance suite
checks that the package reproduces every one of them bit for bit.

Part of the [Simulation Engine
Repository](https://github.com/jarojune/simulation-engine-repository).

Licence: MIT.
