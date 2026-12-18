/**
 * Batch sweeps (docs/phase-4-plan.md, P4-D6): run an engine over a grid of params and a list
 * of seeds, and return a table with one row per grid point and seed, holding each observable's
 * average and its standard error from the Estimator. Synchronous and pure, so it runs the same
 * in Node, a worker or a browser.
 *
 * Every row starts from a fresh driver and depends only on the spec, its params and its seed,
 * never on the other rows or the order they run in. A host may therefore split `sweepPoints`
 * between workers and run each with `sweepRow`, and get the same table as `sweep`.
 */

import { clampParams, defaultParams, isEngineV2 } from '@simengr/kernel';
import type { JsonValue, Observables } from '@simengr/kernel';
import { EngineDriver, driverModel } from './driver.js';
import type { AnyEngine, Frame, Params } from './driver.js';
import { Averages } from './estimator.js';

/** How long a run lasts: a number of steps, a span of simulated time, or until a predicate holds. */
export type SweepLength =
  | { readonly steps: number }
  /** In the engine's time unit (s unless its manifest says otherwise). */
  | { readonly time: number };

/** When a row's run stops, after its warm-up. */
export type SweepUntil =
  | SweepLength
  | {
      /** Checked on each sample's frame; the run stops at the first that returns true. */
      readonly predicate: (frame: Frame) => boolean;
      /** Steps after which the run gives up; the row then has `reached: false`. */
      readonly maxSteps: number;
    };

export interface SweepSpec {
  /**
   * The values of each swept param. Rows are the cartesian product, the first key varying
   * slowest. Values outside a param's range are clamped, as the driver clamps them. An empty
   * grid sweeps the seeds alone.
   */
  readonly grid?: Readonly<Record<string, readonly number[]>>;
  /** Params held fixed for every row, over the engine's defaults. The grid overrides them. */
  readonly params?: Partial<Params>;
  /** The seeds each grid point runs with. At least one. */
  readonly seeds: readonly number[];
  /** When each run stops, counted from the end of the warm-up. */
  readonly until: SweepUntil;
  /** A stretch run first and left out of the averages. Default none. */
  readonly warmup?: SweepLength;
  /**
   * The observables a row reports, in this order: averaged ones with their `.se`, and every
   * one in `final`. Default all of them.
   */
  readonly observables?: readonly string[];
  /** Steps between samples. Default 1. */
  readonly sampleEvery?: number;
  /** Blocks for the standard error (the Estimator's block averaging). Default 10. */
  readonly blocks?: number;
  /**
   * The structured model every row runs on, for an engine that takes one (ADR 0027): a sweep
   * varies params over one model. Omitted: the first example.
   */
  readonly model?: JsonValue;
}

/** One run of a sweep: a grid point and a seed. */
export interface SweepPoint {
  /** Every param of the run, clamped to the schema. */
  readonly params: Params;
  readonly seed: number;
}

export interface SweepRow extends SweepPoint {
  /** Steps run after the warm-up. */
  readonly steps: number;
  /** Whether the stopping rule was met: always true for `steps` and `time`. */
  readonly reached: boolean;
  /**
   * Time-weighted averages over the run after the warm-up, as `Averages` keeps them: `<key>`
   * the mean, and `<key>.se` its standard error for observables the manifest declares
   * `se: true` (NaN with too few samples). Cumulative observables are not averaged.
   */
  readonly values: Observables;
  /** The observables at the end of the run. */
  readonly final: Observables;
}

export interface SweepTable {
  readonly format: 'simengr-sweep/1';
  readonly engine: string;
  /** The engine's version from its manifest, or null for a contract v1 engine. */
  readonly version: string | null;
  /** The swept params, in the grid's order. */
  readonly swept: readonly string[];
  readonly rows: readonly SweepRow[];
}

const steps = (engine: AnyEngine, params: Params, length: SweepLength): number => {
  if ('steps' in length) return Math.max(0, Math.floor(length.steps));
  // The allowance matches the driver's advance(): 0.3 / 0.1 must not lose a step.
  const dt = engine.timestep(params);
  return Math.max(0, Math.floor((length.time / dt) * (1 + 1e-12)));
};

function check(engine: AnyEngine, spec: SweepSpec): void {
  if (spec.seeds.length === 0) throw new Error('A sweep needs at least one seed');
  for (const [key, values] of Object.entries(spec.grid ?? {})) {
    if (!(key in engine.params)) throw new Error(`Engine "${engine.id}" has no param "${key}"`);
    if (values.length === 0) throw new Error(`The grid gives no values for "${key}"`);
  }
  for (const key of Object.keys(spec.params ?? {}))
    if (!(key in engine.params)) throw new Error(`Engine "${engine.id}" has no param "${key}"`);
  if ('predicate' in spec.until && !(spec.until.maxSteps >= 0))
    throw new Error('A sweep that stops on a predicate needs maxSteps');
  driverModel(engine, spec.model);
}

/** The sweep's runs, one per grid point and seed, in the table's order. */
export function sweepPoints(engine: AnyEngine, spec: SweepSpec): SweepPoint[] {
  check(engine, spec);
  let combos: Partial<Params>[] = [{}];
  for (const [key, values] of Object.entries(spec.grid ?? {}))
    combos = combos.flatMap((c) => values.map((v) => ({ ...c, [key]: v })));
  const points: SweepPoint[] = [];
  for (const combo of combos)
    for (const seed of spec.seeds) {
      // Defaults and clamping as the driver applies them, so the row shows what actually ran.
      const params = clampParams(engine.params, {
        ...defaultParams(engine.params),
        ...spec.params,
        ...combo,
      });
      points.push({ params, seed: seed >>> 0 });
    }
  return points;
}

/** Run one point of a sweep. The row depends only on the spec and the point. */
export function sweepRow(engine: AnyEngine, spec: SweepSpec, point: SweepPoint): SweepRow {
  const driver = new EngineDriver(engine, point.params, point.seed, spec.model);
  const every = Math.max(1, Math.floor(spec.sampleEvery ?? 1));
  const averages = new Averages(engine, { blocks: spec.blocks ?? 10 });

  if (spec.warmup) driver.tick(steps(engine, driver.params, spec.warmup), false);
  let frame = driver.tick(0, false);
  averages.push(frame);

  const until = spec.until;
  const onPredicate = 'predicate' in until;
  const max = onPredicate ? Math.floor(until.maxSteps) : steps(engine, driver.params, until);
  let done = 0;
  let reached = onPredicate ? until.predicate(frame) : true;
  while (done < max && !(onPredicate && reached)) {
    const n = Math.min(every, max - done);
    frame = driver.tick(n, false);
    done += n;
    averages.push(frame);
    if (onPredicate) reached = until.predicate(frame);
  }

  return {
    params: point.params,
    seed: point.seed,
    steps: done,
    reached,
    ...select(engine, spec.observables, averages.values(), frame.obs),
  };
}

function select(
  engine: AnyEngine,
  keys: readonly string[] | undefined,
  averaged: Observables,
  obs: Observables,
): { values: Observables; final: Observables } {
  if (!keys) return { values: averaged, final: obs };
  const values: Record<string, number> = {};
  const final: Record<string, number> = {};
  for (const k of keys) {
    if (!(k in averaged) && !(k in obs))
      throw new Error(`Engine "${engine.id}" reports no observable "${k}"`);
    if (k in averaged) values[k] = averaged[k]!;
    if (`${k}.se` in averaged) values[`${k}.se`] = averaged[`${k}.se`]!;
    if (k in obs) final[k] = obs[k]!;
  }
  return { values, final };
}

/**
 * Run `engine` over every grid point and seed of `spec`, each from a fresh start, and return
 * the table (P4-D6). Rows come in `sweepPoints` order: grid points with the first key slowest,
 * and each point's seeds in the order given.
 */
export function sweep(engine: AnyEngine, spec: SweepSpec): SweepTable {
  return {
    format: 'simengr-sweep/1',
    engine: engine.id,
    version: isEngineV2(engine) ? engine.manifest.version : null,
    swept: Object.keys(spec.grid ?? {}),
    rows: sweepPoints(engine, spec).map((p) => sweepRow(engine, spec, p)),
  };
}

/** A number for JSON: JSON has no NaN or infinities, so they become null. */
const jsonNumber = (_key: string, v: unknown) =>
  typeof v === 'number' && !Number.isFinite(v) ? null : v;

/**
 * The table as JSON. Numbers print as JavaScript prints them, the shortest form that reads
 * back to the same double, in JavaScript and Python alike. NaN and infinities become null.
 */
export function sweepToJSON(table: SweepTable, space?: number): string {
  return JSON.stringify(table, jsonNumber, space);
}

interface Column {
  readonly name: string;
  readonly get: (row: SweepRow) => number | boolean | undefined;
}

function columns(table: SweepTable): Column[] {
  const keys = (pick: (r: SweepRow) => Observables) => {
    const seen = new Set<string>();
    for (const r of table.rows) for (const k of Object.keys(pick(r))) seen.add(k);
    return [...seen];
  };
  return [
    ...keys((r) => r.params).map((k) => ({ name: k, get: (r: SweepRow) => r.params[k] })),
    { name: 'seed', get: (r) => r.seed },
    { name: 'steps', get: (r) => r.steps },
    { name: 'reached', get: (r) => r.reached },
    ...keys((r) => r.values).map((k) => ({ name: k, get: (r: SweepRow) => r.values[k] })),
    ...keys((r) => r.final).map((k) => ({
      name: `final.${k}`,
      get: (r: SweepRow) => r.final[k],
    })),
  ];
}

/**
 * The CSV header: every param, then `seed`, `steps` and `reached`, then the averages and
 * their `.se`, then the final observables as `final.<key>`. A param and an observable that
 * share a key each get a column, the param's first.
 */
export function sweepColumns(table: SweepTable): string[] {
  return columns(table).map((c) => c.name);
}

const csvCell = (v: number | boolean | undefined): string =>
  // String() is the shortest round-trip form; NaN and ±Infinity print as words.
  v === undefined ? '' : String(v);

/**
 * The table as CSV, one row per run, with a header of `sweepColumns`. Numbers print in the
 * shortest form that reads back to the same double; NaN prints as `NaN`, and a value a row
 * lacks as an empty cell. Lines end with `\n`.
 */
export function sweepToCSV(table: SweepTable): string {
  const cols = columns(table);
  const lines = [cols.map((c) => c.name).join(',')];
  for (const r of table.rows) lines.push(cols.map((c) => csvCell(c.get(r))).join(','));
  return lines.join('\n') + '\n';
}
