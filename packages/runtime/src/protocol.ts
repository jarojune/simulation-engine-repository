/** Messages between SimHost and the engine worker, and the worker's side of them. */

import type { JsonValue } from '@simengr/kernel';
import { type AnyEngine, EngineDriver, type Frame, type Params, type SavedRun } from './driver.js';
import { type ReplayResult, replayRun } from './replay.js';
import type { RunRecord } from './run-record.js';

/** The engines a worker serves, by id. */
export type EngineRegistry = Readonly<Record<string, AnyEngine>>;

export type ToWorker =
  | { type: 'init'; engine: string; params: Partial<Params>; seed: number; model?: JsonValue }
  | { type: 'params'; params: Partial<Params> }
  | { type: 'inputs'; inputs: Partial<Params> }
  | { type: 'reset'; seed?: number }
  | { type: 'action'; name: string; args?: number[] }
  | { type: 'tick'; steps: number; snapshot: boolean; sentAt: number }
  /** Start recording the run (P4-D2), with checkpoints every `every` steps. */
  | { type: 'record-start'; every?: number }
  | { type: 'record-stop' }
  /** Reply with the run recorded so far, as `{ type: 'record', id }`. */
  | { type: 'record'; id: number }
  /** Reply with the saved run (P4-D3), as `{ type: 'saved', id }`. */
  | { type: 'save'; id: number }
  /** Reply with the per-element results (ADR 0027), as `{ type: 'results', id }`. */
  | { type: 'results'; id: number }
  | { type: 'restore'; saved: SavedRun }
  /**
   * Replace the run with a replay of `record` (P4-D2) and reply with the comparison, as
   * `{ type: 'replayed', id }`. The run carries on from the record's last step, recording.
   */
  | { type: 'replay'; id: number; record: RunRecord };

export type FromWorker =
  | { type: 'frame'; frame: Frame; sentAt: number }
  | { type: 'record'; id: number; record: RunRecord }
  | { type: 'saved'; id: number; saved: SavedRun }
  /** The engine's results now, or null for an engine without `results`. */
  | { type: 'results'; id: number; results: Record<string, Float64Array> | null }
  /** The replay's comparison, and the run's params, inputs and seed at its end. */
  | {
      type: 'replayed';
      id: number;
      result: ReplayResult;
      params: Params;
      inputs: Params | null;
      seed: number;
      /** The run's model after the replay (ADR 0027), if the engine takes one. */
      model?: JsonValue;
    }
  /**
   * `fatal`: the worker cannot run the engine at all (it does not serve that id). `id`: the
   * request (`record`, `save`, `results`, `replay`) that failed.
   */
  | { type: 'error'; message: string; fatal?: boolean; id?: number };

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
        driver = new EngineDriver(engine, msg.params, msg.seed, msg.model);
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
        case 'record-start':
          driver.startRecording(msg.every === undefined ? {} : { every: msg.every });
          break;
        case 'record-stop':
          driver.stopRecording();
          break;
        case 'record':
          try {
            post({ type: 'record', id: msg.id, record: driver.record() }, []);
          } catch (err) {
            post({ type: 'error', message: messageOf(err), id: msg.id }, []);
          }
          break;
        case 'save':
          try {
            const saved = driver.save();
            post({ type: 'saved', id: msg.id, saved }, [saved.state.buffer as ArrayBuffer]);
          } catch (err) {
            post({ type: 'error', message: messageOf(err), id: msg.id }, []);
          }
          break;
        case 'results':
          try {
            // The driver's results are copies, so their buffers can be handed over.
            const results = driver.results();
            const buffers = Object.values(results ?? {}).map((a) => a.buffer as ArrayBuffer);
            post({ type: 'results', id: msg.id, results }, buffers);
          } catch (err) {
            post({ type: 'error', message: messageOf(err), id: msg.id }, []);
          }
          break;
        case 'restore':
          driver.restore(msg.saved);
          break;
        case 'replay':
          try {
            const { result, driver: next } = replayRun(driver.engine, msg.record);
            driver = next;
            post(
              {
                type: 'replayed',
                id: msg.id,
                result,
                params: next.params,
                inputs: next.inputs,
                seed: next.seed,
                ...(next.model === undefined ? {} : { model: next.model }),
              },
              [],
            );
          } catch (err) {
            post({ type: 'error', message: messageOf(err), id: msg.id }, []);
          }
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
