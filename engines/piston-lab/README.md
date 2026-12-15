# @simengr/piston-lab

Piston Lab: a 2D gas of soft disks in a cylinder under a moving piston, with an optional partition, thermal walls and an energy ledger (ΔE = Q + W).

```ts
import { pistonLab } from '@simengr/piston-lab';
```

It implements the engine contract from `@simengr/kernel`, and uses `@simengr/equations` for
the models it checks against; it takes both as peer dependencies (P3-D2): kernel 0.3.0 or any
later 0.x release, whose contract additions its manifest uses. Its page in the
[engine gallery](https://simengr-gallery.pages.dev/piston-lab/) shows the same
datasheet, the verification record and a live demo.

```bash
npm install @simengr/piston-lab @simengr/kernel @simengr/equations
```

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).
The code comes from [thermo-explore](https://github.com/jarojune/thermo-explore) at `4dedd6c`;
its history was imported with it.

`golden/piston-lab.json` holds the golden traces recorded from thermo-explore's own engine before
the move ([baseline](../../docs/spikes/phase3-baseline/README.md)). The tests check that this
package reproduces every one of them bit for bit.

Licence: MIT.
