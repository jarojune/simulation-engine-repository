/** A `worker_threads` worker for `simengr sweep`: runs the rows it is sent, one at a time. */

import { parentPort, workerData } from 'node:worker_threads';
import { sweepRow } from '@simengr/runtime';
import { loadEngines } from './engines.js';
import type { SweepJob, SweepJobDone, SweepWorkerData } from './sweep.js';

const data = workerData as SweepWorkerData;
const port = parentPort!;
const engines = await loadEngines(data.modules);
const engine = engines[data.engine];

port.on('message', (job: SweepJob) => {
  let reply: SweepJobDone;
  try {
    if (!engine) throw new Error(`No engine "${data.engine}"`);
    reply = { index: job.index, row: sweepRow(engine, data.spec, job.point) };
  } catch (e) {
    reply = { index: job.index, error: e instanceof Error ? e.message : String(e) };
  }
  port.postMessage(reply);
});
