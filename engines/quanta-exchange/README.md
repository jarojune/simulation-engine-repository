# @simengr/quanta-exchange

Quanta Exchange: two Einstein solids sharing energy quanta, or a small solid against a reservoir, or the Ehrenfest urn; entropy as counting.

```ts
import { quantaExchange } from '@simengr/quanta-exchange';
```

It implements the engine contract from `@simengr/kernel`, and uses `@simengr/equations` for
the models it checks against; it takes both as peer dependencies (P3-D2). Not yet published:
it moves to contract v2 in phase 3 step 5 and is released in step 8
([phase 3 plan](../../docs/phase-3-plan.md)).

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).
The code comes from [thermo-explore](https://github.com/jarojune/thermo-explore) at `4dedd6c`;
its history was imported with it.

`golden/quanta-exchange.json` holds the golden traces recorded from thermo-explore's own engine before
the move ([baseline](../../docs/spikes/phase3-baseline/README.md)). The tests check that this
package reproduces every one of them bit for bit.

Licence: MIT.
