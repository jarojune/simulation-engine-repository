/** The cooling engine, except that it runs differently in a worker thread: for the worker check. */

import { isMainThread } from 'node:worker_threads';
import { cooling } from './cooling.js';

export const threadDependent: typeof cooling = {
  ...cooling,
  step(s, p, dt, rng) {
    cooling.step(s, p, dt, rng);
    if (!isMainThread) s.T *= 1 + 1e-15;
  },
};
