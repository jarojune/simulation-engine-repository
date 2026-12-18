/**
 * `simengr sweep` (docs/phase-4-plan.md, P4-D6): a sweep spec as JSON, run by the runtime's
 * `sweepRow`, with the rows split between `worker_threads` workers. Each row depends only on
 * the spec and its own params and seed, so the table is the same, bit for bit, however many
 * workers ran it, and the same as the runtime's `sweep`.
 */

import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { isEngineV2 } from '@simengr/kernel';
import type { JsonValue } from '@simengr/kernel';
import {
  sweepPoints,
  sweepRow,
  type AnyEngine,
  type EngineRegistry,
  type SweepLength,
  type SweepRow,
  type SweepSpec,
  type SweepTable,
} from '@simengr/runtime';

/**
 * A sweep as JSON: the engine's id and the runtime's `SweepSpec`, except that a run stops after
 * a number of steps or a span of time, since a predicate cannot be written in JSON.
 */
export interface SweepFile {
  readonly engine: string;
  readonly grid?: Readonly<Record<string, readonly number[]>>;
  readonly params?: Readonly<Record<string, number>>;
  readonly seeds: readonly number[];
  readonly until: SweepLength;
  readonly warmup?: SweepLength;
  readonly observables?: readonly string[];
  readonly sampleEvery?: number;
  readonly blocks?: number;
  /** The structured model every row runs on (ADR 0027). Omitted: the engine's first example. */
  readonly model?: JsonValue;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const isNumbers = (v: unknown): v is number[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'number');

function length(v: unknown, what: string): SweepLength {
  if (isObject(v)) {
    const keys = Object.keys(v);
    if (keys.length === 1 && typeof v.steps === 'number') return { steps: v.steps };
    if (keys.length === 1 && typeof v.time === 'number') return { time: v.time };
  }
  throw new Error(`${what} must be { "steps": n } or { "time": t }`);
}

/** Check a parsed sweep file and return the engine's id and the runtime's spec. */
export function readSweepFile(value: unknown): { engine: string; spec: SweepSpec } {
  if (!isObject(value)) throw new Error('A sweep file is a JSON object');
  const known = new Set([
    'engine',
    'grid',
    'params',
    'seeds',
    'until',
    'warmup',
    'observables',
    'sampleEvery',
    'blocks',
    'model',
  ]);
  for (const key of Object.keys(value))
    if (!known.has(key)) throw new Error(`A sweep file has no field "${key}"`);
  const { engine, grid, params, seeds, until, warmup, observables, sampleEvery, blocks, model } =
    value;
  if (typeof engine !== 'string') throw new Error('"engine" must be an engine id');
  if (!isNumbers(seeds) || seeds.length === 0)
    throw new Error('"seeds" must be an array of at least one number');
  if (grid !== undefined && !(isObject(grid) && Object.values(grid).every(isNumbers)))
    throw new Error('"grid" must map params to arrays of numbers');
  if (
    params !== undefined &&
    !(isObject(params) && Object.values(params).every((x) => typeof x === 'number'))
  )
    throw new Error('"params" must map params to numbers');
  if (
    observables !== undefined &&
    !(Array.isArray(observables) && observables.every((x) => typeof x === 'string'))
  )
    throw new Error('"observables" must be an array of observable keys');
  for (const [k, v] of Object.entries({ sampleEvery, blocks }))
    if (v !== undefined && !(typeof v === 'number' && Number.isInteger(v) && v >= 1))
      throw new Error(`"${k}" must be a whole number, at least 1`);
  const spec: SweepSpec = {
    seeds,
    until: length(until, '"until"'),
    ...(grid !== undefined && { grid: grid as Record<string, number[]> }),
    ...(params !== undefined && { params: params as Record<string, number> }),
    ...(warmup !== undefined && { warmup: length(warmup, '"warmup"') }),
    ...(observables !== undefined && { observables: observables as string[] }),
    ...(sampleEvery !== undefined && { sampleEvery: sampleEvery as number }),
    ...(blocks !== undefined && { blocks: blocks as number }),
    ...(model !== undefined && { model: model as JsonValue }),
  };
  return { engine, spec };
}

/** What a sweep worker is started with. */
export interface SweepWorkerData {
  /** The `--engine` modules, as URLs, so the worker serves the same engines. */
  readonly modules: readonly string[];
  readonly engine: string;
  readonly spec: SweepSpec;
}

/** A message to a sweep worker: run this point. */
export interface SweepJob {
  readonly index: number;
  readonly point: { readonly params: Record<string, number>; readonly seed: number };
}

/** A sweep worker's reply. */
export type SweepJobDone =
  | { readonly index: number; readonly row: SweepRow }
  | { readonly index: number; readonly error: string };

export interface ParallelSweepOptions {
  /** Workers to run rows in. 1 runs every row in this thread. Default: the cores, at most 8. */
  readonly jobs?: number;
  /** The `--engine` modules the engines came from, for the workers to load. */
  readonly modules?: readonly string[];
}

/** The default number of workers: one per core, at most 8. */
export const defaultJobs = () => Math.max(1, Math.min(8, availableParallelism()));

/** The worker's file, beside this one: TypeScript when run from source, JavaScript when built. */
const workerUrl = () =>
  new URL(
    import.meta.url.endsWith('.ts') ? './sweep-worker.ts' : './sweep-worker.js',
    import.meta.url,
  );

/**
 * Run a sweep, splitting the rows between `jobs` workers. The table equals the runtime's
 * `sweep(engine, spec)`: rows in `sweepPoints` order, whatever order the workers finish in.
 */
export async function parallelSweep(
  engines: EngineRegistry,
  engineId: string,
  spec: SweepSpec,
  options: ParallelSweepOptions = {},
): Promise<SweepTable> {
  const engine: AnyEngine | undefined = engines[engineId];
  if (!engine) throw new Error(`No engine "${engineId}"`);
  const points = sweepPoints(engine, spec);
  const jobs = Math.max(1, Math.min(Math.floor(options.jobs ?? defaultJobs()), points.length));
  const table = (rows: readonly SweepRow[]): SweepTable => ({
    format: 'simengr-sweep/1',
    engine: engine.id,
    version: isEngineV2(engine) ? engine.manifest.version : null,
    swept: Object.keys(spec.grid ?? {}),
    rows,
  });
  if (jobs <= 1) return table(points.map((p) => sweepRow(engine, spec, p)));

  const rows = new Array<SweepRow>(points.length);
  const data: SweepWorkerData = { modules: options.modules ?? [], engine: engineId, spec };
  let next = 0;
  let done = 0;
  const workers: Worker[] = [];
  try {
    await new Promise<void>((resolve, reject) => {
      const feed = (w: Worker) => {
        if (next < points.length) {
          const index = next++;
          w.postMessage({ index, point: points[index]! } satisfies SweepJob);
        }
      };
      for (let i = 0; i < jobs; i++) {
        const w = new Worker(workerUrl(), { workerData: data });
        workers.push(w);
        w.on('message', (msg: SweepJobDone) => {
          if ('error' in msg) {
            reject(new Error(`Row ${msg.index}: ${msg.error}`));
            return;
          }
          rows[msg.index] = msg.row;
          if (++done === points.length) resolve();
          else feed(w);
        });
        w.on('error', reject);
        w.on('exit', (code) => {
          if (done < points.length && code !== 0)
            reject(new Error(`A sweep worker stopped with code ${code}`));
        });
        feed(w);
      }
    });
  } finally {
    await Promise.all(workers.map((w) => w.terminate()));
  }
  return table(rows);
}
