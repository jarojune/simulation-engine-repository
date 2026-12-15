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
import { testSeed } from '@simengr/verify/seeds';
import { heatGrid } from './heat-grid.js';

conformance(heatGrid, {
  module: { url: new URL('./heat-grid.ts', import.meta.url).href, export: 'heatGrid' },
  golden, // a recording made with recordGolden
});

it('conserves energy on an insulated plate @claim:heat-grid/energy', (ctx) => {
  claim(ctx, { measured: Math.abs(balance) / U0, tolerance: 1e-13 });
});

it('speeds follow Maxwell–Boltzmann @claim:gas/speeds', (ctx) => {
  const rng = createRng(testSeed(5));
  // ... a KS test at α = 0.001
  claim(ctx, { measured: d, tolerance: dCritical, statistical: true });
});
```

The suite checks the manifest, determinism on one thread and in a `worker_threads` worker,
the allocation budget for `step`, observables and snapshots against their declarations,
params (valid defaults, clamping, in-place changes undone exactly), inputs against
`reconfigure` and re-applied without effect, snapshots that change no observable, ledger
closure over random runs inside the envelope, and golden traces (on the observables they
recorded, so an engine may add one). By default it runs each of the manifest's presets.

**Seeds** (`@simengr/verify/seeds`, Node and Vitest only): `testSeed(n)` is `n`, or with
`SIMENGR_SEEDS=random` a seed derived from a base seed, the test's name and `n`. The base is
`SIMENGR_SEED_BASE`, or drawn and printed by the global setup `@simengr/verify/seed-setup`,
which an engine's Vitest config lists in `globalSetup`. A statistical claim states its
designed failure rate (`statistical: true` is 1 in 1,000 runs), and `verification.json`
records it with the run's seed mode.

`writeVerification` turns the Vitest JSON report into `verification.json`. `checkModelCard`
keeps an engine's `MODEL.md` in step with its manifest and claims (`claimIdsIn` collects the
claim ids from test sources).

Takes `@simengr/kernel` 0.3.0 or any later 0.x release as a peer dependency (the
conformance entry point checks contract v2 as kernel 0.3.0 defines it), and `vitest` for the
conformance and seeds entry points. Loading TypeScript engines in the worker check needs `tsx`.

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).
The code comes from [thermo-explore](https://github.com/jarojune/thermo-explore); its
history was imported with it. Published on npm with provenance; the conformance entry point
arrives in 0.2.0.

Licence: MIT.
