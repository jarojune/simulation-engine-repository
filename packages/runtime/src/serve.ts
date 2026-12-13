/**
 * The worker side (P3-D6): the host writes a small worker module that serves the engines it
 * runs, so a page bundles only those, and this package needs no worker URL for a bundler to
 * resolve.
 *
 *   // sim.worker.ts
 *   import { serveEngines } from '@simengr/runtime';
 *   import { heatGrid } from '@simengr/heat-grid';
 *   serveEngines({ 'heat-grid': heatGrid });
 *
 *   // the page
 *   const host = new SimHost({
 *     engine: heatGrid,
 *     createWorker: () => new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' }),
 *   });
 */

import {
  type EngineRegistry,
  type FromWorker,
  type ToWorker,
  createWorkerEndpoint,
} from './protocol.js';

/** The parts of a worker's global scope that `serveEngines` uses. */
export interface WorkerScope {
  postMessage(message: FromWorker, transfer: ArrayBuffer[]): void;
  onmessage: ((event: { data: ToWorker }) => void) | null;
}

/**
 * Answer SimHost's messages in this worker, running the engines given by id. `scope` is the
 * worker's global scope (`self`) by default; pass an adapter for other message channels, such
 * as Node's `worker_threads`.
 */
export function serveEngines(
  engines: EngineRegistry,
  scope: WorkerScope = globalThis as unknown as WorkerScope,
): void {
  for (const [id, engine] of Object.entries(engines))
    if (engine.id !== id)
      throw new Error(`serveEngines: the engine under "${id}" has id "${engine.id}"`);
  const handle = createWorkerEndpoint(engines, (msg, transfer) => scope.postMessage(msg, transfer));
  scope.onmessage = (event) => handle(event.data);
}
