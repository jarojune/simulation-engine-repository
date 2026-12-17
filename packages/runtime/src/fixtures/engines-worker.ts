/** A worker_threads worker serving the six engines, for the run record tests. */

import { parentPort } from 'node:worker_threads';
import type { ToWorker } from '../protocol.js';
import { serveEngines } from '../serve.js';
import { engines } from './engines.js';

const port = parentPort!;
serveEngines(engines, {
  postMessage: (message, transfer) => port.postMessage(message, transfer),
  set onmessage(handler: ((event: { data: ToWorker }) => void) | null) {
    port.removeAllListeners('message');
    if (handler) port.on('message', (data: ToWorker) => handler({ data }));
  },
  get onmessage() {
    return null;
  },
});
