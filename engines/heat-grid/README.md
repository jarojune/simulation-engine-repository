# @simengr/heat-grid

2D finite-volume heat conduction on a plate of mixed materials (explicit, flux form), with
heaters, coolers, held or convective edges, painting and entropy bookkeeping.

```ts
import { heatGrid } from '@simengr/heat-grid';
```

It implements the engine contract from `@simengr/kernel`, which it takes as a peer
dependency. Not yet published: it moves to contract v2 in phase 2 step 4 and is released in
step 6 ([phase 2 plan](../../docs/phase-2-plan.md)).

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).
The code comes from [thermo-explore](https://github.com/jarojune/thermo-explore) at `d6d551c`;
its history was imported with it.

`golden/heat-grid.json` holds the golden traces recorded from thermo-explore's own engine before the
move ([baseline](../../docs/spikes/phase2-baseline/README.md)). The tests check that this
package reproduces every one of them bit for bit.

Licence: MIT.
