/** A worker_threads worker serving Beam, for the hosts test. */

import { parentPort } from 'node:worker_threads';
import { beam } from '@simengr/beam';
import { serveEngines, type ToWorker } from '@simengr/runtime';

const port = parentPort!;
serveEngines(
  { beam },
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
