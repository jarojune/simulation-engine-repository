/** A worker_threads worker serving the walkers fixture, for the cross-thread test. */

import { parentPort } from 'node:worker_threads';
import type { ToWorker } from '../protocol.js';
import { serveEngines } from '../serve.js';
import { walkers } from './walkers.js';

const port = parentPort!;
serveEngines(
  { walkers },
  {
    postMessage: (message, transfer) => port.postMessage(message, transfer),
    set onmessage(handler: ((event: { data: ToWorker }) => void) | null) {
      port.removeAllListeners('message');
      if (handler) port.on('message', (data: ToWorker) => handler({ data }));
    },
    get onmessage() {
      return null;
    },
  },
);
