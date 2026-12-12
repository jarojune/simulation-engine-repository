# @simengr/verify

Checks for tests. Install it as a dev dependency.

**Equations** (`@simengr/verify`): the contract checks every equation must pass, namely worked
examples, round trips between solvers, and dimensional covariance.

```ts
import { checkDimensions, checkExamples, checkRoundTrip } from '@simengr/verify';
```

**Engines** (`@simengr/verify/conformance`, Node and Vitest only): the conformance suite every
contract v2 engine runs, golden traces, claims and `verification.json`.

```ts
import { claim, conformance } from '@simengr/verify/conformance';
import { heatGrid } from './heat-grid.js';

conformance(heatGrid, {
  module: { url: new URL('./heat-grid.ts', import.meta.url).href, export: 'heatGrid' },
  golden, // a recording made with recordGolden
});

it('conserves energy on an insulated plate @claim:heat-grid/energy', (ctx) => {
  claim(ctx, { measured: Math.abs(balance) / U0, tolerance: 1e-13 });
});
```

The suite checks the manifest, determinism on one thread and in a `worker_threads` worker,
the allocation budget for `step`, observables and snapshots against their declarations,
params (valid defaults, clamping, in-place changes undone exactly), inputs against
`reconfigure`, ledger closure over random runs inside the envelope, and golden traces.
By default it runs each of the manifest's presets.

`writeVerification` turns the Vitest JSON report into `verification.json`. `checkModelCard`
keeps an engine's `MODEL.md` in step with its manifest and claims (`claimIdsIn` collects the
claim ids from test sources).

Takes `@simengr/kernel` 0.2.0 or any later 0.x release as a peer dependency (the conformance
entry point needs contract v2), and `vitest` for the conformance entry point.
Loading TypeScript engines in the worker check needs `tsx`.

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).
The code comes from [thermo-explore](https://github.com/jarojune/thermo-explore); its
history was imported with it. Published on npm with provenance; the conformance entry point
arrives in 0.2.0.

Licence: MIT.
