/**
 * Worker side of the worker_threads determinism check (P2-D11): load the engine module, trace
 * the cases and post the traces back.
 */

import { parentPort, workerData } from 'node:worker_threads';
import { traceCase } from './golden.js';
import type { AnyEngine, RunCase } from './run.js';

interface Job {
  readonly engineUrl: string;
  readonly exportName: string;
  readonly jobs: readonly (readonly [RunCase, number])[];
}

const { engineUrl, exportName, jobs } = workerData as Job;
const engine = ((await import(engineUrl)) as Record<string, AnyEngine>)[exportName];
if (!engine) throw new Error(`${engineUrl} has no export "${exportName}"`);
parentPort!.postMessage(jobs.map(([c, seed]) => traceCase(engine, c, seed)));
