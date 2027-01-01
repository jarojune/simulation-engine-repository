# @simengr/particle-lab

Particle Lab: a 2D gas of soft disks in a box (WCA or Lennard-Jones, velocity Verlet, cell lists), with reflecting, thermal or periodic walls, gravity and a tracer.

```ts
import { particleLab } from '@simengr/particle-lab';
```

It implements the engine contract from `@simengr/kernel`, and uses `@simengr/equations` for
the models it checks against; it takes both as peer dependencies (P3-D2): kernel 0.4.0 and
equations 0.2.0, or any later 0.x release, for their exact maths. Its page in the
[engine gallery](https://simengr-gallery.pages.dev/particle-lab/) shows the same
datasheet, the verification record and a live demo.

```bash
npm install @simengr/particle-lab @simengr/kernel @simengr/equations
```

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).
The code comes from [thermo-explore](https://github.com/jarojune/thermo-explore) at `4dedd6c`;
its history was imported with it.

`golden/particle-lab.json` holds the golden traces. They began as recordings of thermo-explore's own
engine before the move ([baseline](../../docs/spikes/phase3-baseline/README.md)) and were recorded
again from this repository when the kernel's exact maths changed the last bits of 3 of the 42
(phase 4, step 1). The tests check that this package reproduces every one of them bit for bit.

Licence: MIT.
