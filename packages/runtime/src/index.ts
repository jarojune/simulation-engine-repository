/**
 * @simengr/runtime: runs contract engines (docs/phase-3-plan.md, P3-D4 to P3-D6). A
 * deterministic driver with live inputs, `runUntil` and per-frame diagnostics; SimHost, which
 * runs it in a worker or on the main thread with identical frames; `serveEngines` for the
 * worker side; the Estimator for running means with block-averaged standard errors; and batch
 * sweeps over a grid of params and seeds (docs/phase-4-plan.md, P4-D6); and run records, which
 * replay a run bit for bit (P4-D2).
 * Headless: nothing here touches the DOM, so it all runs in Node.
 *
 * From thermo-explore's @thermo/runtime (4dedd6c), whose history came with it.
 */

export * from './driver.js';
export * from './estimator.js';
export * from './protocol.js';
export * from './replay.js';
export * from './run-record.js';
export * from './serve.js';
export * from './sim-host.js';
export * from './sweep.js';
