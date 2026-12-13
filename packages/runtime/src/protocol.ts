/** Messages between SimHost and the engine worker, and the worker's side of them. */

import { type AnyEngine, EngineDriver, type Frame, type Params } from './driver.js';

/** The engines a worker serves, by id. */
export type EngineRegistry = Readonly<Record<string, AnyEngine>>;

export type ToWorker =
  | { type: 'init'; engine: string; params: Partial<Params>; seed: number }
  | { type: 'params'; params: Partial<Params> }
  | { type: 'inputs'; inputs: Partial<Params> }
  | { type: 'reset'; seed?: number }
  | { type: 'action'; name: string; args?: number[] }
  | { type: 'tick'; steps: number; snapshot: boolean; sentAt: number };

export type FromWorker =
  | { type: 'frame'; frame: Frame; sentAt: number }
  /** `fatal`: the worker cannot run the engine at all (it does not serve that id). */
  | { type: 'error'; message: string; fatal?: boolean };

/**
 * The worker's message handler, kept apart from the worker global so it can be tested
 * in-process. `post` must transfer the listed buffers.
 */
export function createWorkerEndpoint(
  engines: EngineRegistry,
  post: (msg: FromWorker, transfer: ArrayBuffer[]) => void,
): (msg: ToWorker) => void {
  let driver: EngineDriver | null = null;
  return (msg) => {
    if (msg.type === 'init') {
      const engine = Object.hasOwn(engines, msg.engine) ? engines[msg.engine] : undefined;
      try {
        if (!engine)
          throw new Error(
            `This worker does not serve the engine "${msg.engine}"; it serves ${Object.keys(engines).join(', ') || 'none'}`,
          );
        driver = new EngineDriver(engine, msg.params, msg.seed);
      } catch (err) {
        driver = null;
        post({ type: 'error', message: messageOf(err), fatal: true }, []);
      }
      return;
    }
    try {
      if (!driver) throw new Error('Engine worker received a command before init');
      switch (msg.type) {
        case 'params':
          driver.setParams(msg.params);
          break;
        case 'inputs':
          driver.setInputs(msg.inputs);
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
      post({ type: 'error', message: messageOf(err) }, []);
    }
  };
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
