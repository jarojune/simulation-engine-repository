/**
 * EngineDriver: owns one engine's state, parameters, inputs and seeded PRNG, and advances it
 * in ticks. The same class runs inside a worker and on the main thread, so both modes produce
 * identical frames for identical commands.
 *
 * The driver takes the engine object, not an id (P3-D6), so a host bundles only the engines it
 * runs. For a contract v2 engine it also holds live inputs, applied before every step once
 * any is set, and reports the engine's diagnostics with each frame.
 */

import {
  clampInputs,
  clampParams,
  createRng,
  defaultParams,
  isEngineV2,
  jsonEquals,
  prepareModel,
  rngFromState,
} from '@simengr/kernel';
import type { Diagnostic, Engine, EngineV2, JsonValue, Observables, Rng } from '@simengr/kernel';
import {
  RUN_RECORD_FORMAT,
  encodeNumber,
  encodeValues,
  type Checkpoint,
  type RecordValues,
  type RecordedStart,
  type RunEvent,
  type RunRecord,
} from './run-record.js';

export type Params = Record<string, number>;
/** Any engine, whatever its params, state and observables. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the driver treats state generically
export type AnyEngine = Engine<any, any, any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- as above
type AnyEngineV2 = EngineV2<any, any, any, any, any>;

/** What the host receives after each tick. All physical values are SI. */
export interface Frame {
  /** Frame counter since the driver was created. */
  readonly seq: number;
  /** Increments whenever the state is re-initialised (reset, or a structural change). */
  readonly epoch: number;
  /**
   * Increments on every change of params or inputs, on every action and on reset:
   * measurements across a change are not comparable.
   */
  readonly paramsVersion: number;
  readonly seed: number;
  readonly params: Params;
  /** The live inputs in effect (contract v2), or null until the host sets any. */
  readonly inputs: Params | null;
  /** Instantaneous observables at the end of the tick. */
  readonly obs: Observables;
  /** Interval measurements over this tick (engine.measure), {} on the first frame. */
  readonly measured: Observables;
  /** The engine's diagnostics at the end of the tick (contract v2), [] for a v1 engine. */
  readonly diagnostics: readonly Diagnostic[];
  /** Render data (transferred from the worker), or null if not requested. */
  readonly snapshot: Float32Array | null;
  /** Physics steps taken in this tick. */
  readonly steps: number;
  /** Wall-clock milliseconds spent stepping. */
  readonly stepMs: number;
}

/** The step budget of `runUntil`. */
export interface RunBudget {
  /** Steps after which it gives up. */
  readonly maxSteps: number;
  /** Steps between checks of the predicate. Default 1. */
  readonly every?: number;
}

/** How `runUntil` ended. */
export interface RunResult {
  /** Whether the predicate held before the budget ran out. */
  readonly reached: boolean;
  /** Steps taken. */
  readonly steps: number;
  /** The last frame checked, without a snapshot. */
  readonly frame: Frame;
}

export interface DriverOptions {
  /** Overrides of the engine's default params; clamped to the schema. */
  readonly params?: Partial<Params>;
  /** Seed of the run's generator. Default 1. */
  readonly seed?: number;
  /**
   * The structured model, for an engine that takes one (ADR 0027). Omitted: the manifest's
   * first example. Checked against the schema; a model that fails is refused.
   */
  readonly model?: JsonValue;
}

/**
 * A driver's run, saved (P4-D3): everything `restore` needs to carry on as if the run had never
 * stopped. Plain data: the engine's state is the numbers its own `save` wrote, in its own
 * layout, which is why the engine's version is kept beside them.
 */
export interface SavedRun {
  /** The engine's id. */
  readonly engine: string;
  /** The engine package's version: `restore` refuses a state saved by another version. */
  readonly version: string;
  readonly seed: number;
  readonly params: Params;
  /** The live inputs in effect, or null if none had been set. */
  readonly inputs: Params | null;
  /** The generator's state, `rng.state()`: four words, and a held normal deviate if any. */
  readonly rng: readonly number[];
  /** What the engine's `save` returned. */
  readonly state: Float64Array;
  /**
   * The run's structured model (ADR 0027): `restore` gives it back to the engine. Present
   * exactly when the engine takes a model.
   */
  readonly model?: JsonValue;
}

/**
 * The model a driver gives `init` (ADR 0027): `model`, or the first example, checked and
 * frozen; undefined for an engine that takes none. Throws for a model that fails the schema,
 * and for a model given to an engine that takes none.
 */
export function driverModel(engine: AnyEngine, model?: JsonValue): JsonValue | undefined {
  if (!isEngineV2(engine)) {
    if (model !== undefined) throw new Error(`Engine "${engine.id}" takes no model`);
    return undefined;
  }
  return prepareModel(engine.manifest, model);
}

/** How `startRecording` records a run. */
export interface RecordOptions {
  /** Steps between checkpoints. Default 100. */
  readonly every?: number;
}

/** A recording under way. */
interface Recording {
  readonly every: number;
  readonly seed: number;
  readonly params: Params;
  readonly start: RecordedStart | undefined;
  readonly events: RunEvent[];
  readonly checkpoints: Checkpoint[];
  /** Steps since the recording started. */
  steps: number;
}

const clock = (globalThis as { performance?: { now(): number } }).performance;
const now = () => clock?.now() ?? Date.now();

/** An engine's inputs at their defaults, with each mirrored param's value (P2-D3). */
function startInputs(engine: AnyEngineV2, params: Params): Params {
  const out: Params = {};
  for (const spec of engine.manifest.inputs ?? [])
    out[spec.key] = spec.param !== undefined ? (params[spec.param] ?? spec.default) : spec.default;
  return clampInputs(engine.manifest, out);
}

const sameValues = (a: Params, b: Params) => Object.keys(a).every((k) => a[k] === b[k]);

/** The values of `next` that differ from `prev`. */
function changed(prev: Params, next: Params): RecordValues {
  const out: Params = {};
  for (const k of Object.keys(next)) if (!Object.is(next[k], prev[k])) out[k] = next[k]!;
  return encodeValues(out);
}
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/**
 * The inputs after setting `partial` on top of `current` (or, before any were set, on top of
 * the defaults with each mirrored param's value), clamped to their declared ranges. Throws
 * for an engine without inputs or a key it does not declare. The driver and SimHost share
 * this rule, so the host's view matches the engine's.
 */
export function nextInputs(
  engine: AnyEngine,
  params: Params,
  current: Params | null,
  partial: Partial<Params>,
): Params {
  if (!isEngineV2(engine) || !engine.applyInputs || !engine.manifest.inputs?.length)
    throw new Error(`Engine "${engine.id}" takes no inputs`);
  for (const k of Object.keys(partial))
    if (!engine.manifest.inputs.some((s) => s.key === k))
      throw new Error(`Engine "${engine.id}" has no input "${k}"`);
  return clampInputs(engine.manifest, { ...(current ?? startInputs(engine, params)), ...partial });
}

/** Held inputs after a param change: an input that mirrors a changed param follows it (P2-D3). */
export function followParams(
  engine: AnyEngine,
  inputs: Params,
  prev: Params,
  next: Params,
): Params {
  if (!isEngineV2(engine)) return inputs;
  const mirrored: Params = {};
  for (const spec of engine.manifest.inputs ?? [])
    if (spec.param !== undefined && next[spec.param] !== prev[spec.param])
      mirrored[spec.key] = next[spec.param]!;
  return clampInputs(engine.manifest, { ...inputs, ...mirrored });
}

export class EngineDriver {
  readonly engine: AnyEngine;
  private _params: Params;
  private _inputs: Params | null = null;
  private _seed: number;
  private _model: JsonValue | undefined;
  private state: unknown;
  private rng!: Rng;
  private dt!: number;
  /** Time owed to `advance` from earlier calls: less than one step. */
  private carry = 0;
  private lastObs: Observables | null = null;
  private seq = 0;
  private epoch = 0;
  private paramsVersion = 0;
  /** True from `init` until the state moves on from what `init` made. */
  private fresh = true;
  private recording: Recording | null = null;

  constructor(engine: AnyEngine, params: Partial<Params> = {}, seed = 1, model?: JsonValue) {
    this.engine = engine;
    this._model = driverModel(engine, model);
    this._params = clampParams(this.engine.params, {
      ...defaultParams(this.engine.params),
      ...params,
    });
    this._seed = seed >>> 0;
    this.init();
  }

  get params(): Params {
    return this._params;
  }

  /** The live inputs in effect, or null until any is set. */
  get inputs(): Params | null {
    return this._inputs;
  }

  get seed(): number {
    return this._seed;
  }

  /**
   * The run's structured model (ADR 0027), checked and frozen, or undefined for an engine that
   * takes none. Fixed while the run goes on: only `restore`, which replaces the run, changes
   * it.
   */
  get model(): JsonValue | undefined {
    return this._model;
  }

  /**
   * The engine's per-element results now (ADR 0027), copied, so they stay as they are while
   * the run goes on; null for an engine without `results`.
   */
  results(): Record<string, Float64Array> | null {
    const engine = this.engine as AnyEngineV2;
    if (!isEngineV2(engine) || !engine.results) return null;
    const out: Record<string, Float64Array> = {};
    for (const [k, v] of Object.entries(engine.results(this.state))) out[k] = Float64Array.from(v);
    return out;
  }

  private init(): void {
    this.rng = createRng(this._seed);
    this.state =
      this._model === undefined
        ? this.engine.init(this._params, this.rng)
        : (this.engine as AnyEngineV2).init(this._params, this.rng, this._model);
    this.dt = this.engine.timestep(this._params);
    this.carry = 0;
    this.lastObs = null;
    this.fresh = true;
    this.epoch++;
  }

  /** Apply a parameter change; returns true if the state had to be re-initialised. */
  setParams(partial: Partial<Params>): boolean {
    const next = clampParams(this.engine.params, { ...this._params, ...partial });
    if (Object.keys(next).every((k) => next[k] === this._params[k])) return false;
    const prev = this._params;
    this._params = next;
    this.paramsVersion++;
    this.note({ type: 'params', params: changed(prev, next) });
    if (this._inputs) this._inputs = followParams(this.engine, this._inputs, prev, next);
    const kept = this.engine.reconfigure?.(this.state, prev, next, this.rng) ?? false;
    if (!kept) {
      this.init();
      return true;
    }
    this.dt = this.engine.timestep(next);
    this.carry = 0;
    this.lastObs = null; // start a fresh measurement interval
    this.fresh = false;
    return false;
  }

  /**
   * Set live inputs (contract v2), clamped to their declared ranges. From the first call on,
   * the inputs in effect are applied before every step; inputs not given keep their value,
   * starting from the defaults, with each mirrored param's value (P2-D3).
   */
  setInputs(partial: Partial<Params>): void {
    const next = nextInputs(this.engine, this._params, this._inputs, partial);
    if (this._inputs && sameValues(next, this._inputs)) return;
    this.note({
      type: 'inputs',
      inputs: this._inputs ? changed(this._inputs, next) : encodeValues(next),
    });
    this._inputs = next;
    this.paramsVersion++;
    this.lastObs = null;
  }

  /** Re-initialise with the same parameters (and the same seed unless one is given). */
  reset(seed?: number): void {
    if (seed !== undefined) this._seed = seed >>> 0;
    this.paramsVersion++;
    this.note({ type: 'reset', seed: this._seed });
    this.init();
  }

  dispatch(action: string, args?: readonly number[]): void {
    const fn = this.engine.actions?.[action];
    if (!fn) throw new Error(`Engine "${this.engine.id}" has no action "${action}"`);
    fn(this.state, this._params, this.rng, args ?? []);
    this.paramsVersion++;
    this.lastObs = null;
    this.fresh = false;
    this.note({ type: 'action', name: action, args: (args ?? []).map(encodeNumber) });
  }

  /** Run an action, as `dispatch`. */
  action(name: string, args?: readonly number[]): void {
    this.dispatch(name, args);
  }

  /**
   * Save the run (P4-D3): params, inputs, seed, the generator's state and the engine's own
   * state. Changes nothing. Throws for an engine without `save`.
   */
  save(): SavedRun {
    const engine = this.engine as AnyEngineV2;
    if (!isEngineV2(engine) || !engine.save)
      throw new Error(`Engine "${this.engine.id}" cannot save its state`);
    return {
      engine: engine.id,
      version: engine.manifest.version,
      seed: this._seed,
      params: { ...this._params },
      inputs: this._inputs && { ...this._inputs },
      rng: [...this.rng.state()],
      state: engine.save(this.state, this._params),
      ...(this._model === undefined ? {} : { model: this._model }),
    };
  }

  /**
   * Carry on from a saved run: stepping on gives the same numbers, bit for bit, as the run that
   * was saved. Starts a new epoch and a fresh measurement interval, as a reset does, so the
   * first frame after it has no interval measurements. Throws if the run was saved from another
   * engine or another version of it, or for an engine without `restore`. The run takes on the
   * saved run's model (ADR 0027), which is checked against the schema first.
   */
  restore(saved: SavedRun): void {
    const engine = this.engine as AnyEngineV2;
    if (!isEngineV2(engine) || !engine.restore)
      throw new Error(`Engine "${this.engine.id}" cannot restore a saved state`);
    if (this.recording)
      throw new Error(
        'Cannot restore while recording: a run record has no event for it. Take the record first, then start a new recording after restoring.',
      );
    if (saved.engine !== engine.id)
      throw new Error(`Saved run is of engine "${saved.engine}", not "${engine.id}"`);
    if (saved.version !== engine.manifest.version)
      throw new Error(
        `Saved run is of ${engine.id} ${saved.version}; this is ${engine.manifest.version}, which may lay out its state differently`,
      );
    const model = driverModel(engine, saved.model);
    const params = clampParams(engine.params, { ...defaultParams(engine.params), ...saved.params });
    const rng = rngFromState(saved.rng);
    const state: unknown =
      model === undefined
        ? engine.restore(saved.state, params)
        : engine.restore(saved.state, params, model);
    this._params = params;
    this._inputs = saved.inputs && clampInputs(engine.manifest, saved.inputs);
    this._seed = saved.seed >>> 0;
    this._model = model;
    this.rng = rng;
    this.state = state;
    this.dt = engine.timestep(params);
    this.carry = 0;
    this.lastObs = null;
    this.fresh = false;
    this.epoch++;
    this.paramsVersion++;
  }

  /** Whether a recording is under way. */
  get recordingRun(): boolean {
    return this.recording !== null;
  }

  /**
   * Start recording the run (P4-D2), replacing any recording under way. From here on every
   * change of params or inputs, every action and every reset is logged at the step count where
   * it took effect, and the observables are kept every `every` steps. A driver still in the
   * state `init` made records its seed and params; any other records a saved state to start
   * from, so it needs an engine with `save` (P4-D3).
   */
  startRecording(options: RecordOptions = {}): void {
    const every = Math.floor(options.every ?? 100);
    if (!(every >= 1)) throw new Error('startRecording: every must be at least 1');
    let start: RecordedStart | undefined;
    if (!this.fresh) {
      this.recording = null;
      const saved = this.save();
      start = {
        inputs: saved.inputs && encodeValues(saved.inputs),
        rng: saved.rng.map(encodeNumber),
        state: Array.from(saved.state, encodeNumber),
      };
    }
    this.recording = {
      every,
      seed: this._seed,
      params: { ...this._params },
      start,
      events: [],
      checkpoints: [],
      steps: 0,
    };
    // Inputs already set on a fresh driver are its first event.
    if (!start && this._inputs) this.note({ type: 'inputs', inputs: encodeValues(this._inputs) });
  }

  /** Stop recording, and return the record (null if none was under way). */
  stopRecording(): RunRecord | null {
    const out = this.recording && this.record();
    this.recording = null;
    return out;
  }

  /**
   * The run recorded so far, as plain JSON-ready data, ending with a checkpoint at the current
   * step. Recording carries on. Throws if no recording is under way.
   */
  record(): RunRecord {
    const r = this.recording;
    if (!r) throw new Error('record: no recording under way; call startRecording first');
    const engine = this.engine as AnyEngineV2;
    const checkpoints = [...r.checkpoints];
    if (checkpoints.at(-1)?.step !== r.steps)
      checkpoints.push({
        step: r.steps,
        obs: encodeValues(engine.observe(this.state, this._params)),
      });
    return {
      format: RUN_RECORD_FORMAT,
      engine: engine.id,
      version: engine.manifest.version,
      contract: '2',
      seed: r.seed,
      params: encodeValues(r.params),
      ...(this.recordedModel() && { model: this._model }),
      ...(r.start && { start: r.start }),
      every: r.every,
      steps: r.steps,
      events: [...r.events],
      checkpoints,
    };
  }

  /** Whether a run record carries the model: only when it is not the default (ADR 0027). */
  private recordedModel(): boolean {
    if (this._model === undefined) return false;
    const engine = this.engine as AnyEngineV2;
    return !jsonEquals(this._model, engine.manifest.modelInput?.examples[0]?.model);
  }

  /** Log an event at the current step, if recording. */
  private note(event: DistributiveOmit<RunEvent, 'step'>): void {
    const r = this.recording;
    if (r) r.events.push({ step: r.steps, ...event } as RunEvent);
  }

  /** Timestep for the current parameters, in the engine's time unit (s unless it says). */
  get timestep(): number {
    return this.dt;
  }

  /** Advance by a whole number of steps and report a frame. */
  tick(steps: number, withSnapshot = true): Frame {
    const n = Math.max(0, Math.floor(steps));
    const engine = this.engine as AnyEngineV2;
    const inputs = this._inputs;
    const start = now();
    const r = this.recording;
    if (r) {
      // The checkpoint at a step is taken just before the next step, so that it follows every
      // event at that step, as a replay applies them.
      for (let i = 0; i < n; i++) {
        if (r.steps % r.every === 0 && r.checkpoints.at(-1)?.step !== r.steps)
          r.checkpoints.push({
            step: r.steps,
            obs: encodeValues(engine.observe(this.state, this._params)),
          });
        if (inputs) engine.applyInputs!(this.state, inputs, this._params);
        engine.step(this.state, this._params, this.dt, this.rng);
        r.steps++;
      }
    } else {
      for (let i = 0; i < n; i++) {
        if (inputs) engine.applyInputs!(this.state, inputs, this._params);
        engine.step(this.state, this._params, this.dt, this.rng);
      }
    }
    if (n > 0) this.fresh = false;
    const stepMs = now() - start;
    const obs = engine.observe(this.state, this._params);
    const measured =
      this.lastObs && n > 0 && engine.measure ? engine.measure(this.lastObs, obs) : {};
    if (n > 0 || !this.lastObs) this.lastObs = obs;
    return {
      seq: this.seq++,
      epoch: this.epoch,
      paramsVersion: this.paramsVersion,
      seed: this._seed,
      params: this._params,
      inputs,
      obs,
      measured,
      diagnostics:
        isEngineV2(engine) && engine.diagnostics
          ? engine.diagnostics(this.state, this._params)
          : [],
      snapshot: withSnapshot && engine.snapshot ? engine.snapshot(this.state) : null,
      steps: n,
      stepMs,
    };
  }

  /**
   * Advance by `time` in the engine's time unit: as many whole steps as fit, carrying the
   * remainder to the next call, so many short calls keep pace with simulated time.
   */
  advance(time: number, withSnapshot = false): Frame {
    const owed = Math.max(0, time) + this.carry;
    // The small allowance stops 0.3 / 0.1 = 2.9999999999999996 from losing a step.
    const n = Math.floor((owed / this.dt) * (1 + 1e-12));
    this.carry = Math.max(0, owed - n * this.dt);
    return this.tick(n, withSnapshot);
  }

  /**
   * Step until `until(frame)` holds, checking every `budget.every` steps, or until
   * `budget.maxSteps` steps are taken: for steady states and events.
   */
  runUntil(until: (frame: Frame) => boolean, budget: RunBudget): RunResult {
    const every = Math.max(1, Math.floor(budget.every ?? 1));
    const max = Math.max(0, Math.floor(budget.maxSteps));
    let steps = 0;
    let frame = this.tick(0, false);
    if (until(frame)) return { reached: true, steps, frame };
    while (steps < max) {
      const n = Math.min(every, max - steps);
      frame = this.tick(n, false);
      steps += n;
      if (until(frame)) return { reached: true, steps, frame };
    }
    return { reached: false, steps, frame };
  }
}

/** A driver for `engine` (concept, "How host programs consume an engine"). */
export function createDriver(engine: AnyEngine, options: DriverOptions = {}): EngineDriver {
  return new EngineDriver(engine, options.params ?? {}, options.seed ?? 1, options.model);
}
