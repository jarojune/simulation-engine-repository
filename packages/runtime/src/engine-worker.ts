/**
 * Web Worker entry: runs engines off the main thread (architecture §4.2). SimHost loads it
 * with `new Worker(new URL('./engine-worker.ts', import.meta.url), { type: 'module' })`.
 */

import { createWorkerEndpoint, type ToWorker } from './protocol';

// The DOM and WebWorker libs conflict in one program, so declare just what is used here.
declare const self: {
  postMessage(message: unknown, transfer: Transferable[]): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
};

const handle = createWorkerEndpoint((msg, transfer) => self.postMessage(msg, transfer));
self.onmessage = (e) => handle(e.data);
