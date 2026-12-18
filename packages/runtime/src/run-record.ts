/**
 * Run records (docs/phase-4-plan.md, P4-D2): a run as plain JSON, `"format": "simengr-run/1"`.
 * The engine and its version, the seed and the starting params, optionally a saved state to
 * start from (P4-D3), and every change the host made, each at the step count where it took
 * effect. Time is counted in steps, so a replay never depends on how a host split `advance`.
 * Checkpoints hold the observables themselves, so a reader can see what differs.
 *
 * The schema is `schema/run-record.schema.json` in this package. This module holds the types,
 * the number encoding and the checks; `EngineDriver.startRecording` and `record` write records
 * and `replay` (replay.ts) reads them.
 */

import type { JsonValue } from '@simengr/kernel';

export const RUN_RECORD_FORMAT = 'simengr-run/1';

/**
 * A number in a run record. JSON has no -0, NaN or infinities, so those are written as strings;
 * every other number is a JSON number, which JavaScript prints in the shortest form that reads
 * back to the same double (as Python's `repr` does). So every number survives the round trip.
 */
export type RecordNumber = number | '-0' | 'NaN' | 'Infinity' | '-Infinity';

/** Values by key, each encoded with `encodeNumber`. */
export type RecordValues = Readonly<Record<string, RecordNumber>>;

/** A change the host made, taking effect after `step` steps and before the next one. */
export type RunEvent =
  /** New values of the params that changed, as `setParams` received them after clamping. */
  | { readonly step: number; readonly type: 'params'; readonly params: RecordValues }
  /** The inputs that changed; on the first `setInputs` of a run, every input. */
  | { readonly step: number; readonly type: 'inputs'; readonly inputs: RecordValues }
  | {
      readonly step: number;
      readonly type: 'action';
      readonly name: string;
      readonly args: readonly RecordNumber[];
    }
  /** A reset, with the seed the run continues with. */
  | { readonly step: number; readonly type: 'reset'; readonly seed: number };

/**
 * The observables after `step` steps and after every event at that step, as `observe`
 * returned them.
 */
export interface Checkpoint {
  readonly step: number;
  readonly obs: RecordValues;
}

/** A saved state the run starts from (P4-D3), as `EngineDriver.save` returned it. */
export interface RecordedStart {
  /** The live inputs in effect, or null if none had been set. */
  readonly inputs: RecordValues | null;
  /** The generator's state. */
  readonly rng: readonly RecordNumber[];
  /** The numbers the engine's `save` wrote. */
  readonly state: readonly RecordNumber[];
}

export interface RunRecord {
  readonly format: typeof RUN_RECORD_FORMAT;
  /** The engine's id. */
  readonly engine: string;
  /** The engine package's version. A record replays bit for bit on this version. */
  readonly version: string;
  /** The engine contract. */
  readonly contract: '2';
  /** The seed of the run's generator, a 32-bit unsigned integer. */
  readonly seed: number;
  /** Every param at the start, clamped and with defaults filled in. */
  readonly params: RecordValues;
  /**
   * The structured model the run used (ADR 0027), as plain JSON. Absent: the engine's first
   * example model, or no model for an engine that takes none.
   */
  readonly model?: JsonValue;
  /**
   * The state to start from. Absent: the run starts from `init` with `seed` and `params`.
   * Present: from the saved state, with `seed` and `params` as they were when it was saved.
   */
  readonly start?: RecordedStart;
  /** Steps between checkpoints. */
  readonly every: number;
  /** Steps in the run. */
  readonly steps: number;
  /** In order of step, and at one step in the order the host made them. */
  readonly events: readonly RunEvent[];
  /** At every multiple of `every`, and at `steps`, in order of step. */
  readonly checkpoints: readonly Checkpoint[];
}

/** A number as a run record writes it. */
export function encodeNumber(x: number): RecordNumber {
  if (Number.isNaN(x)) return 'NaN';
  if (x === Infinity) return 'Infinity';
  if (x === -Infinity) return '-Infinity';
  if (Object.is(x, -0)) return '-0';
  return x;
}

/** A number from a run record. Throws on anything `encodeNumber` does not write. */
export function decodeNumber(v: RecordNumber): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  switch (v) {
    case '-0':
      return -0;
    case 'NaN':
      return NaN;
    case 'Infinity':
      return Infinity;
    case '-Infinity':
      return -Infinity;
  }
  throw new Error(`Not a run record number: ${JSON.stringify(v)}`);
}

export function encodeValues(values: Readonly<Record<string, number>>): RecordValues {
  const out: Record<string, RecordNumber> = {};
  for (const [k, x] of Object.entries(values)) out[k] = encodeNumber(x);
  return out;
}

export function decodeValues(values: RecordValues): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(values)) out[k] = decodeNumber(v);
  return out;
}

const isRecordNumber = (v: unknown): v is RecordNumber =>
  (typeof v === 'number' && Number.isFinite(v) && !Object.is(v, -0)) ||
  v === '-0' ||
  v === 'NaN' ||
  v === 'Infinity' ||
  v === '-Infinity';

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Plain JSON: what JSON.parse can give, with finite numbers. */
function isJson(v: unknown): boolean {
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (Array.isArray(v)) return v.every(isJson);
  return isObject(v) && Object.values(v).every(isJson);
}

const isCount = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

const isSeed = (v: unknown): v is number => isCount(v) && v <= 0xffffffff;

function valueProblems(where: string, v: unknown, out: string[]): void {
  if (!isObject(v)) {
    out.push(`${where} is not an object`);
    return;
  }
  for (const [k, x] of Object.entries(v))
    if (!isRecordNumber(x)) out.push(`${where}.${k} is not a run record number`);
}

function listProblems(where: string, v: unknown, out: string[]): void {
  if (!Array.isArray(v)) out.push(`${where} is not an array`);
  else if (!v.every(isRecordNumber)) out.push(`${where} holds something other than numbers`);
}

/**
 * Problems with a run record, each as one sentence; empty when it is well formed. The same
 * rules as the JSON Schema, plus the order of events and checkpoints, which a schema cannot
 * state.
 */
export function checkRunRecord(value: unknown): string[] {
  const out: string[] = [];
  if (!isObject(value)) return ['a run record is a JSON object'];
  const r = value;
  if (r.format !== RUN_RECORD_FORMAT)
    out.push(`format is ${JSON.stringify(r.format)}, not "${RUN_RECORD_FORMAT}"`);
  if (typeof r.engine !== 'string' || r.engine === '') out.push('engine is not a non-empty string');
  if (typeof r.version !== 'string' || r.version === '')
    out.push('version is not a non-empty string');
  if (r.contract !== '2') out.push('contract is not "2"');
  if (!isSeed(r.seed)) out.push('seed is not a 32-bit unsigned integer');
  valueProblems('params', r.params, out);
  if ('model' in r && !isJson(r.model)) out.push('model is not plain JSON');
  if (r.start !== undefined) {
    if (!isObject(r.start)) out.push('start is not an object');
    else {
      if (r.start.inputs !== null) valueProblems('start.inputs', r.start.inputs, out);
      listProblems('start.rng', r.start.rng, out);
      listProblems('start.state', r.start.state, out);
    }
  }
  if (!isCount(r.every) || r.every < 1) out.push('every is not a positive integer');
  if (!isCount(r.steps)) out.push('steps is not a whole number');
  const steps = isCount(r.steps) ? r.steps : Infinity;

  if (!Array.isArray(r.events)) out.push('events is not an array');
  else {
    let last = 0;
    r.events.forEach((e: unknown, i) => {
      const at = `events[${i}]`;
      if (!isObject(e)) return void out.push(`${at} is not an object`);
      if (!isCount(e.step)) return void out.push(`${at}.step is not a whole number`);
      if (e.step < last) out.push(`${at} is at step ${e.step}, before the event before it`);
      if (e.step > steps) out.push(`${at} is at step ${e.step}, after the run's ${steps} steps`);
      last = e.step;
      switch (e.type) {
        case 'params':
          valueProblems(`${at}.params`, e.params, out);
          break;
        case 'inputs':
          valueProblems(`${at}.inputs`, e.inputs, out);
          break;
        case 'action':
          if (typeof e.name !== 'string' || e.name === '')
            out.push(`${at}.name is not a non-empty string`);
          listProblems(`${at}.args`, e.args, out);
          break;
        case 'reset':
          if (!isSeed(e.seed)) out.push(`${at}.seed is not a 32-bit unsigned integer`);
          break;
        default:
          out.push(`${at}.type is ${JSON.stringify(e.type)}, not params, inputs, action or reset`);
      }
    });
  }

  if (!Array.isArray(r.checkpoints)) out.push('checkpoints is not an array');
  else {
    let last = -1;
    r.checkpoints.forEach((c: unknown, i) => {
      const at = `checkpoints[${i}]`;
      if (!isObject(c)) return void out.push(`${at} is not an object`);
      if (!isCount(c.step)) return void out.push(`${at}.step is not a whole number`);
      if (c.step <= last) out.push(`${at} is at step ${c.step}, not after the one before it`);
      if (c.step > steps) out.push(`${at} is at step ${c.step}, after the run's ${steps} steps`);
      last = c.step;
      valueProblems(`${at}.obs`, c.obs, out);
    });
  }
  return out;
}

/** Read a run record from JSON text, or throw with every problem found. */
export function parseRunRecord(json: string): RunRecord {
  const value: unknown = JSON.parse(json);
  const problems = checkRunRecord(value);
  if (problems.length) throw new Error(`Not a valid run record: ${problems.join('; ')}`);
  return value as RunRecord;
}
