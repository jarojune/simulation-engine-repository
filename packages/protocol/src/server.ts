/**
 * The simengr protocol, version 1 (docs/protocol.md; docs/phase-4-plan.md, P4-D4): one JSON
 * request per line, one JSON reply per line, matched by `id`. A server holds any number of
 * runs, each an `EngineDriver`, named by the `run` that `open` returns.
 *
 * `ProtocolServer` knows nothing of stdio: `handleLine` takes a line and returns the reply's
 * line, so the same server runs behind `simengr serve` or in a test.
 */

import { exampleModel, isEngineV2 } from '@simengr/kernel';
import type { JsonValue } from '@simengr/kernel';
import {
  EngineDriver,
  driverModel,
  checkRunRecord,
  decodeNumber,
  replay,
  type AnyEngine,
  type EngineRegistry,
  type Frame,
  type RunRecord,
  type SavedRun,
} from '@simengr/runtime';

/** The protocol's version, which `hello` reports. A change in meaning is version 2. */
export const PROTOCOL_VERSION = 1;

/** What a request's `id` may be: echoed in the reply as it came. */
export type RequestId = string | number | null;

export type ErrorCode =
  /** The line is not JSON. */
  | 'parse-error'
  /** The request is not an object with an `op`, or a field is missing or of the wrong type. */
  | 'bad-request'
  /** No such operation. */
  | 'unknown-op'
  /** No engine with that id. */
  | 'unknown-engine'
  /** No open run with that id. */
  | 'unknown-run'
  /** The client asked for a protocol version this server does not speak. */
  | 'protocol-version'
  /** The engine or the driver refused: an unknown action or input, a record of another version. */
  | 'failed';

export type Reply =
  | { readonly id: RequestId; readonly ok: true; readonly result: unknown }
  | {
      readonly id: RequestId;
      readonly ok: false;
      readonly error: { readonly code: ErrorCode; readonly message: string };
    };

/** An error with a protocol error code. */
export class ProtocolError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/**
 * JSON for the wire. JSON has no −0, NaN or infinities, so those numbers are written as the
 * strings "-0", "NaN", "Infinity" and "-Infinity", as in a run record; every other number
 * prints in the shortest form that reads back to the same double.
 */
export function toWire(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (typeof v !== 'number') return v;
    if (Number.isNaN(v)) return 'NaN';
    if (v === Infinity) return 'Infinity';
    if (v === -Infinity) return '-Infinity';
    if (Object.is(v, -0)) return '-0';
    return v;
  });
}

/** The snapshot's bytes as base64: float32, little-endian, whatever the machine's order. */
export function encodeSnapshot(data: Float32Array): string {
  const bytes = new Uint8Array(data.length * 4);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < data.length; i++) view.setFloat32(i * 4, data[i]!, true);
  return Buffer.from(bytes).toString('base64');
}

type Fields = Readonly<Record<string, unknown>>;

const bad = (message: string) => new ProtocolError('bad-request', message);

/** A wire number: a JSON number or one of the strings for −0, NaN and the infinities. */
function wireNumber(v: unknown, what: string): number {
  if (typeof v === 'number') return v;
  if (v === '-0' || v === 'NaN' || v === 'Infinity' || v === '-Infinity') return decodeNumber(v);
  throw bad(`${what} must be a number`);
}

function str(req: Fields, key: string): string {
  const v = req[key];
  if (typeof v !== 'string' || v === '') throw bad(`"${key}" must be a non-empty string`);
  return v;
}

function optInt(req: Fields, key: string, fallback: number): number {
  const v = req[key];
  if (v === undefined) return fallback;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0)
    throw bad(`"${key}" must be a whole number, at least 0`);
  return v;
}

function values(req: Fields, key: string, required: boolean): Record<string, number> {
  const v = req[key];
  if (v === undefined && !required) return {};
  if (!v || typeof v !== 'object' || Array.isArray(v))
    throw bad(`"${key}" must be an object of numbers`);
  const out: Record<string, number> = {};
  for (const [k, x] of Object.entries(v)) out[k] = wireNumber(x, `"${key}.${k}"`);
  return out;
}

function numbers(v: unknown, what: string): number[] {
  if (!Array.isArray(v)) throw bad(`${what} must be an array of numbers`);
  return v.map((x, i) => wireNumber(x, `${what}[${i}]`));
}

/**
 * A model from a request, checked against the engine's schema (ADR 0027): one that fails is a
 * bad request, which names each problem.
 */
function checkedModel(engine: AnyEngine, model: JsonValue | undefined): JsonValue | undefined {
  try {
    return driverModel(engine, model);
  } catch (e) {
    throw bad((e as Error).message);
  }
}

/** One open run. */
interface Run {
  readonly driver: EngineDriver;
  /** Steps taken since `open`. */
  steps: number;
}

/** What `list` and `hello` say about an engine. */
function describe(engine: AnyEngine) {
  const v2 = isEngineV2(engine);
  return {
    id: engine.id,
    title: engine.title,
    version: v2 ? engine.manifest.version : null,
    contract: v2 ? '2' : '1',
    params: engine.params,
    actions: Object.keys(engine.actions ?? {}),
    cumulative: engine.cumulative ?? [],
    manifest: v2 ? engine.manifest : null,
  };
}

export interface ServerInfo {
  /** The serving package's name and version, for `hello`. */
  readonly name: string;
  readonly version: string;
}

/** A protocol server over a set of engines. Requests are handled one at a time, in order. */
export class ProtocolServer {
  private readonly runs = new Map<string, Run>();
  private nextRun = 1;

  constructor(
    readonly engines: EngineRegistry,
    readonly info: ServerInfo = { name: '@simengr/protocol', version: '0.0.0' },
  ) {}

  /** The reply to one line of input, as one line of JSON (without the newline). */
  handleLine(line: string): string {
    let request: unknown;
    try {
      request = JSON.parse(line);
    } catch (e) {
      return toWire({
        id: null,
        ok: false,
        error: { code: 'parse-error', message: `Not JSON: ${(e as Error).message}` },
      } satisfies Reply);
    }
    return toWire(this.handle(request));
  }

  /** The reply to one request, already parsed. */
  handle(request: unknown): Reply {
    let id: RequestId = null;
    try {
      if (!request || typeof request !== 'object' || Array.isArray(request))
        throw bad('A request is a JSON object with an "op"');
      const req = request as Fields;
      const rid = req.id;
      if (rid !== undefined) {
        if (rid !== null && typeof rid !== 'string' && typeof rid !== 'number')
          throw bad('"id" must be a string, a number or null');
        id = rid;
      }
      return { id, ok: true, result: this.dispatch(str(req, 'op'), req) };
    } catch (e) {
      const error =
        e instanceof ProtocolError
          ? { code: e.code, message: e.message }
          : { code: 'failed' as const, message: e instanceof Error ? e.message : String(e) };
      return { id, ok: false, error };
    }
  }

  /** How many runs are open. */
  get openRuns(): number {
    return this.runs.size;
  }

  private engine(id: string): AnyEngine {
    const engine = this.engines[id];
    if (!engine) throw new ProtocolError('unknown-engine', `No engine "${id}"`);
    return engine;
  }

  private run(req: Fields): Run {
    const id = str(req, 'run');
    const run = this.runs.get(id);
    if (!run) throw new ProtocolError('unknown-run', `No open run "${id}"`);
    return run;
  }

  private frame(run: Run, frame: Frame) {
    run.steps += frame.steps;
    return {
      steps: frame.steps,
      step: run.steps,
      obs: frame.obs,
      measured: frame.measured,
      diagnostics: frame.diagnostics,
      ...(frame.snapshot && {
        snapshot: { length: frame.snapshot.length, data: encodeSnapshot(frame.snapshot) },
      }),
    };
  }

  private dispatch(op: string, req: Fields): unknown {
    switch (op) {
      case 'hello': {
        if (req.protocol !== undefined && req.protocol !== PROTOCOL_VERSION)
          throw new ProtocolError(
            'protocol-version',
            `This server speaks protocol ${PROTOCOL_VERSION}, not ${String(req.protocol)}`,
          );
        return {
          protocol: PROTOCOL_VERSION,
          server: this.info,
          engines: Object.values(this.engines).map((e) => ({
            id: e.id,
            version: isEngineV2(e) ? e.manifest.version : null,
          })),
        };
      }
      case 'list': {
        const all = Object.values(this.engines);
        const wanted = req.engine === undefined ? all : [this.engine(str(req, 'engine'))];
        return { engines: wanted.map(describe) };
      }
      case 'open': {
        const engine = this.engine(str(req, 'engine'));
        let params: Record<string, number> = {};
        let example: string | undefined;
        if (req.preset !== undefined) {
          const presetId = str(req, 'preset');
          const preset = isEngineV2(engine)
            ? engine.manifest.presets?.find((p) => p.id === presetId)
            : undefined;
          if (!preset) throw bad(`Engine "${engine.id}" has no preset "${presetId}"`);
          params = { ...preset.params };
          example = preset.model;
        }
        if (req.example !== undefined) example = str(req, 'example');
        if (req.example !== undefined && req.model !== undefined)
          throw bad('Give "model" or "example", not both');
        let model = req.model as JsonValue | undefined;
        if (example !== undefined && model === undefined) {
          const found = isEngineV2(engine) ? exampleModel(engine.manifest, example) : undefined;
          if (!found) throw bad(`Engine "${engine.id}" has no example model "${example}"`);
          model = found.model;
        }
        for (const [k, v] of Object.entries(values(req, 'params', false))) {
          if (!(k in engine.params)) throw bad(`Engine "${engine.id}" has no param "${k}"`);
          params[k] = v;
        }
        const seed = optInt(req, 'seed', 1);
        const driver = new EngineDriver(engine, params, seed, checkedModel(engine, model));
        const id = `r${this.nextRun++}`;
        const run: Run = { driver, steps: 0 };
        this.runs.set(id, run);
        const frame = driver.tick(0, false);
        return {
          run: id,
          engine: engine.id,
          version: isEngineV2(engine) ? engine.manifest.version : null,
          seed: driver.seed,
          params: driver.params,
          inputs: driver.inputs,
          ...(driver.model !== undefined && { model: driver.model }),
          timestep: driver.timestep,
          timeUnit: (isEngineV2(engine) && engine.manifest.timeUnit) || 's',
          obs: frame.obs,
          diagnostics: frame.diagnostics,
        };
      }
      case 'setParams': {
        const { driver } = this.run(req);
        const params = values(req, 'params', true);
        for (const k of Object.keys(params))
          if (!(k in driver.engine.params))
            throw bad(`Engine "${driver.engine.id}" has no param "${k}"`);
        const reinitialised = driver.setParams(params);
        return {
          reinitialised,
          params: driver.params,
          inputs: driver.inputs,
          timestep: driver.timestep,
        };
      }
      case 'setInputs': {
        const { driver } = this.run(req);
        driver.setInputs(values(req, 'inputs', true));
        return { inputs: driver.inputs };
      }
      case 'action': {
        const { driver } = this.run(req);
        driver.dispatch(
          str(req, 'name'),
          req.args === undefined ? [] : numbers(req.args, '"args"'),
        );
        return {};
      }
      case 'reset': {
        const { driver } = this.run(req);
        driver.reset(req.seed === undefined ? undefined : optInt(req, 'seed', 0));
        return { seed: driver.seed };
      }
      case 'step': {
        const run = this.run(req);
        const n = req.n;
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 0)
          throw bad('"n" must be a whole number of steps, at least 0');
        return this.frame(run, run.driver.tick(n, req.snapshot === true));
      }
      case 'advance': {
        const run = this.run(req);
        const time = wireNumber(req.time, '"time"');
        if (!(time >= 0) || !Number.isFinite(time))
          throw bad('"time" must be a finite number, at least 0');
        return this.frame(run, run.driver.advance(time, req.snapshot === true));
      }
      case 'observe': {
        const run = this.run(req);
        const frame = run.driver.tick(0, false);
        return { step: run.steps, obs: frame.obs, diagnostics: frame.diagnostics };
      }
      case 'snapshot': {
        const run = this.run(req);
        const engine = run.driver.engine;
        if (!engine.snapshot)
          throw new ProtocolError('failed', `Engine "${engine.id}" has no snapshot`);
        const frame = run.driver.tick(0, true);
        const data = frame.snapshot!;
        return {
          step: run.steps,
          length: data.length,
          data: encodeSnapshot(data),
        };
      }
      case 'save': {
        const { driver } = this.run(req);
        const saved = driver.save();
        return { saved: { ...saved, state: Array.from(saved.state) } };
      }
      case 'restore': {
        const { driver } = this.run(req);
        const s = req.saved;
        if (!s || typeof s !== 'object' || Array.isArray(s))
          throw bad('"saved" must be a saved run, as "save" returned it');
        const f = s as Fields;
        const inputs = f.inputs === null ? null : values(f, 'inputs', true);
        const saved: SavedRun = {
          engine: str(f, 'engine'),
          version: str(f, 'version'),
          seed: optInt(f, 'seed', 0),
          params: values(f, 'params', true),
          inputs,
          rng: numbers(f.rng, '"saved.rng"'),
          state: Float64Array.from(numbers(f.state, '"saved.state"')),
          ...(f.model !== undefined && {
            model: checkedModel(driver.engine, f.model as JsonValue),
          }),
        };
        driver.restore(saved);
        return {};
      }
      case 'results': {
        const run = this.run(req);
        const results = run.driver.results();
        if (!results)
          throw new ProtocolError(
            'failed',
            `Engine "${run.driver.engine.id}" has no per-element results`,
          );
        const out: Record<string, number[]> = {};
        for (const [k, v] of Object.entries(results)) out[k] = Array.from(v);
        return { step: run.steps, results: out };
      }
      case 'record': {
        const { driver } = this.run(req);
        const mode = req.mode ?? 'take';
        if (mode === 'start') {
          const every = req.every === undefined ? undefined : optInt(req, 'every', 100);
          driver.startRecording(every === undefined ? {} : { every });
          return {};
        }
        if (mode === 'take') return { record: driver.record() };
        if (mode === 'stop') return { record: driver.stopRecording() };
        throw bad('"mode" must be "start", "take" or "stop"');
      }
      case 'replay': {
        const record = req.record;
        const problems = checkRunRecord(record);
        if (problems.length) throw bad(`Not a valid run record: ${problems.join('; ')}`);
        const r = record as RunRecord;
        const result = replay(this.engine(r.engine), r);
        return {
          matched: result.matched,
          compared: result.compared,
          difference: result.difference,
          ...(req.includeRecord === true && { record: result.record }),
        };
      }
      case 'close': {
        const id = str(req, 'run');
        if (!this.runs.delete(id)) throw new ProtocolError('unknown-run', `No open run "${id}"`);
        return {};
      }
      default:
        throw new ProtocolError('unknown-op', `No operation "${op}"`);
    }
  }
}
