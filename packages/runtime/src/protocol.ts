/** Messages between SimHost and the engine worker. */

import { EngineDriver, type Frame, type Params } from './driver';

export type ToWorker =
  | { type: 'init'; engine: string; params: Partial<Params>; seed: number }
  | { type: 'params'; params: Partial<Params> }
  | { type: 'reset'; seed?: number }
  | { type: 'action'; name: string; args?: number[] }
  | { type: 'tick'; steps: number; snapshot: boolean; sentAt: number };

export type FromWorker =
  { type: 'frame'; frame: Frame; sentAt: number } | { type: 'error'; message: string };

/**
 * The worker's message handler, kept apart from the worker global so it can be tested
 * in-process. `post` must transfer the listed buffers.
 */
export function createWorkerEndpoint(
  post: (msg: FromWorker, transfer: Transferable[]) => void,
): (msg: ToWorker) => void {
  let driver: EngineDriver | null = null;
  return (msg) => {
    try {
      if (msg.type === 'init') {
        driver = new EngineDriver(msg.engine, msg.params, msg.seed);
        return;
      }
      if (!driver) throw new Error('Engine worker received a command before init');
      switch (msg.type) {
        case 'params':
          driver.setParams(msg.params);
          break;
        case 'reset':
          driver.reset(msg.seed);
          break;
        case 'action':
          driver.dispatch(msg.name, msg.args);
          break;
        case 'tick': {
          const frame = driver.tick(msg.steps, msg.snapshot);
          post(
            { type: 'frame', frame, sentAt: msg.sentAt },
            frame.snapshot ? [frame.snapshot.buffer as ArrayBuffer] : [],
          );
          break;
        }
      }
    } catch (err) {
      post({ type: 'error', message: err instanceof Error ? err.message : String(err) }, []);
    }
  };
}
