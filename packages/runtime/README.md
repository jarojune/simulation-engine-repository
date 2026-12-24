# @simengr/runtime

Runs contract engines from any `@simengr` engine package: a deterministic driver, a host that
runs it in a Web Worker or on the main thread with identical frames, and an estimator for
running means with block-averaged standard errors. Headless and dependency-free: nothing here
touches the DOM, so it runs in a browser, a worker or Node.

**Direct**, for a game loop, a Node service or a test:

```ts
import { createDriver } from '@simengr/runtime';
import { heatGrid } from '@simengr/heat-grid';

const sim = createDriver(heatGrid, { params: { scene: 5, nx: 64 }, seed: 1 });
sim.action('paint', [20, 10, 3, 1, 0]);
sim.setInputs({ T0: 280 }); // applied before every step from now on
const frame = sim.advance(60); // whole steps, carrying the remainder to the next call
frame.obs; // observables, SI
frame.diagnostics; // [] inside the verified envelope

const { reached, steps } = sim.runUntil(
  (f) => Math.abs(f.obs.flowHot! - f.obs.flowCold!) < 1e-6 * Math.abs(f.obs.flowHot!),
  { maxSteps: 400_000, every: 500 },
);
```

**Save and restore**: `sim.save()` returns the run as plain data (engine id and version,
seed, params, inputs, the generator's state and the engine's own numbers), and
`sim.restore(saved)` carries on from it bit for bit, on this driver or a fresh one. It needs an
engine with `save` and `restore` (contract v2, P4-D3), which all six engines have.

**Run records** (`"format": "simengr-run/1"`): a run as plain JSON, to share, store or
replay elsewhere. It holds the engine and its version, the seed and the starting params, every
change of params or inputs, every action and every reset at the step count where it took
effect, and the observables every `every` steps. Time is counted in steps, so a replay never
depends on how the run split `advance`. A run already under way records a saved state to start
from, so it needs an engine with `save`.

```ts
import { createDriver, parseRunRecord, replay } from '@simengr/runtime';

sim.startRecording({ every: 100 }); // steps between checkpoints
sim.advance(60);
sim.setParams({ hA: 50 });
sim.advance(60);
const text = JSON.stringify(sim.record()); // carries on recording; stopRecording() ends it

const { matched, difference } = replay(heatGrid, parseRunRecord(text));
// matched: every checkpoint the same double; else the first step and observable that differ
```

JSON has no −0, NaN or infinities, so a record writes those as strings (`"-0"`, `"NaN"`,
`"Infinity"`, `"-Infinity"`); every other number is a JSON number in the shortest form that
reads back to the same double. The JSON Schema ships in the package as
`schema/run-record.schema.json`, and `checkRunRecord` lists a record's problems. `SimHost` has
`startRecording`, `record()`, `save()` and `restore()` too; the recording lives with the
driver, in the worker or on the main thread, so both record the same run. `SimHost.replay(record)`
replaces the run with a replay of a record, resolves with the comparison, and carries on from
the record's last step, recording on (the gallery's demo opens shared runs this way);
`replayRun` does the same for a driver.

An engine's per-element results, such as every pipe's flow, are not in the frames. Ask for them
with `EngineDriver.results()`, or with `await host.results()` in a page, wherever the engine
runs. Both give copies, or null for an engine that has none.

**In a worker**, for interactive pages. The page writes a small worker module that serves
the engines it runs, so it bundles only those:

```ts
// sim.worker.ts
import { serveEngines } from '@simengr/runtime';
import { heatGrid } from '@simengr/heat-grid';
serveEngines({ 'heat-grid': heatGrid });

// the page
import { SimHost } from '@simengr/runtime';
const host = new SimHost({
  engine: heatGrid,
  createWorker: () => new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' }),
});
host.subscribe((frame, stats) => draw(frame.snapshot));
host.play(); // one tick per animation frame, one tick in flight at a time
```

Without `createWorker`, or if the worker fails, SimHost runs the engine on the main thread with
the same frames. The gallery's live demos run this way, and its browser test checks that a Web
Worker and the main thread give the same frames bit for bit. That holds within one JavaScript
engine: Chromium's and Node's V8 can differ in the last bit of `Math.exp`, `Math.log` and the
trigonometric functions, so an engine that uses them may not match across the two
([phase 3 plan, step 7](../../docs/phase-3-plan.md#step-7-gallery)).

**Averages with error bars**: `Estimator` keeps time-weighted samples in bounded memory and
estimates the mean and its standard error from 10 blocks. `Averages` keeps one per observable
over a run's frames, restarting on a change, and reports `<key>.se` for the observables an
engine declares `se: true`.

**Batch sweeps**, for design studies, datasets and notebooks: every point of a grid of params
with every seed, each run from a fresh start, as a table of averages with standard errors.
Each row depends only on its params and seed, never on the other rows.

```ts
import { sweep, sweepToCSV } from '@simengr/runtime';
import { MC_START, monteCarlo } from '@simengr/monte-carlo';

const table = sweep(monteCarlo, {
  grid: { kT: [1.5, 2, 2.5, 3] }, // the first key varies slowest
  params: { L: 32, start: MC_START.up }, // held fixed
  seeds: [1, 2, 3],
  warmup: { steps: 600 }, // left out of the averages
  until: { steps: 3000 }, // or { time }, or { predicate, maxSteps }
  observables: ['e', 'absM'],
});
table.rows[0]!.values; // { e, 'e.se', absM, 'absM.se' }
sweepToCSV(table); // or sweepToJSON(table)
```

Takes `@simengr/kernel` 0.2.0 or any later 0.x release as a peer dependency.

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).
The code comes from thermo-explore's `@thermo/runtime`; its history was imported with it.

Licence: MIT.
