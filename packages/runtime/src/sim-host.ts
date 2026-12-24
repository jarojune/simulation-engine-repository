/**
 * SimHost (architecture §7): play / pause / step / reset / setParams / dispatch / subscribe
 * around one engine. It runs the engine in a Web Worker or on the main thread; the API and
 * the frames are the same either way.
 *
 * Timing: one tick per animation frame. In worker mode at most one tick is in flight, so a
 * slow engine lowers the frame rate instead of building a queue (back-pressure). The number
 * of physics steps per tick adapts to a time budget, so a heavy setting slows simulated time
 * rather than the page.
 *
 * The host passes the engine object, and for worker mode a function that creates the worker
 * (P3-D6), whose module calls `serveEngines` with the same engine. SimHost never creates a
 * worker itself, and touches nothing of the DOM, so it runs in Node.
 */

import { clampInputs, clampParams, defaultParams, isEngineV2 } from '@simengr/kernel';
import type { JsonValue } from '@simengr/kernel';
import {
  type AnyEngine,
  EngineDriver,
  driverModel,
  type Frame,
  type Params,
  type RecordOptions,
  type SavedRun,
  followParams,
  nextInputs,
} from './driver.js';
import type { FromWorker, ToWorker } from './protocol.js';
import { type ReplayResult, replayRun } from './replay.js';
import type { RunRecord } from './run-record.js';

export type SimMode = 'worker' | 'main';

/**
 * A message handler, declared as a method so its parameter is checked bivariantly: a DOM
 * `Worker`, whose handler takes a full `MessageEvent`, is then assignable to `WorkerLike`.
 */
type Handler<E> = { bivariant(e: E): void }['bivariant'];

/** The subset of Worker that SimHost uses (lets tests substitute an in-process fake). */
export interface WorkerLike {
  postMessage(msg: ToWorker): void;
  onmessage: Handler<{ data: FromWorker }> | null;
  onerror: Handler<unknown> | null;
  terminate(): void;
}

export interface Scheduler {
  request(cb: (time: number) => void): number;
  cancel(handle: number): void;
}

export interface SimHostOptions {
  engine: AnyEngine;
  params?: Partial<Params>;
  seed?: number;
  /** The structured model, for an engine that takes one (ADR 0027). Omitted: the first example. */
  model?: JsonValue;
  /** 'auto' (default) uses a worker when `createWorker` is given. */
  mode?: SimMode | 'auto';
  /** Requested physics steps per frame (the speed control). */
  stepsPerFrame?: number;
  /** Milliseconds of stepping allowed per frame before steps are reduced. */
  budgetMs?: number;
  /** Creates a worker whose module serves this engine (`serveEngines`). */
  createWorker?: () => WorkerLike;
  scheduler?: Scheduler;
}

export interface SimStats {
  mode: SimMode;
  /** Frames delivered per second (smoothed). */
  fps: number;
  /** Steps actually taken in the last frame. */
  steps: number;
  /** Milliseconds per physics step (smoothed). */
  msPerStep: number;
  /** Round trip from tick request to frame arrival, ms (smoothed; includes stepping). */
  latencyMs: number;
}

export type FrameListener = (frame: Frame, stats: SimStats) => void;

// The globals SimHost uses, which exist in a browser, a worker or Node, typed here so the
// package needs neither the DOM's nor Node's type declarations.
const env = globalThis as unknown as {
  performance?: { now(): number };
  requestAnimationFrame?: (cb: (time: number) => void) => number;
  cancelAnimationFrame?: (handle: number) => void;
  setTimeout(cb: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  console: { error(...args: unknown[]): void };
};

const now = () => env.performance?.now() ?? Date.now();

export const defaultScheduler: Scheduler =
  typeof env.requestAnimationFrame === 'function'
    ? {
        request: (cb) => env.requestAnimationFrame!(cb),
        cancel: (h) => env.cancelAnimationFrame!(h),
      }
    : {
        request: (cb) => env.setTimeout(() => cb(now()), 16) as number,
        cancel: (h) => env.clearTimeout(h),
      };

const smooth = (prev: number, next: number, a = 0.1) =>
  Number.isFinite(prev) && prev > 0 ? prev + a * (next - prev) : next;

type Request =
  | { kind: 'record'; resolve(r: RunRecord): void; reject(e: Error): void }
  | { kind: 'save'; resolve(s: SavedRun): void; reject(e: Error): void }
  | {
      kind: 'results';
      resolve(r: Record<string, Float64Array> | null): void;
      reject(e: Error): void;
    }
  | {
      kind: 'replay';
      record: RunRecord;
      resolve(r: ReplayResult): void;
      reject(e: Error): void;
    };

export class SimHost {
  readonly engine: AnyEngine;
  readonly engineId: string;
  private driver: EngineDriver | null = null;
  private worker: WorkerLike | null = null;
  private listeners = new Set<FrameListener>();
  private scheduler: Scheduler;
  private handle: number | null = null;
  private inFlight = false;
  /** Steps requested while a tick was in flight (null: none). */
  private pending: number | null = null;
  private _running = false;
  private _params: Params;
  private _inputs: Params | null = null;
  private _seed: number;
  private _model: JsonValue | undefined;
  private requested: number;
  private budgetMs: number;
  private lastFrameAt = 0;
  private destroyed = false;
  private _stats: SimStats;
  private last: Frame | null = null;
  /** The recording under way, if any, so a fall-back to the main thread can carry it on. */
  private recordOptions: RecordOptions | null = null;
  private requests = new Map<number, Request>();
  private nextRequest = 1;

  constructor(opts: SimHostOptions) {
    this.engine = opts.engine;
    this.engineId = opts.engine.id;
    this._seed = opts.seed ?? 1;
    this.scheduler = opts.scheduler ?? defaultScheduler;
    this.requested = opts.stepsPerFrame ?? 20;
    this.budgetMs = opts.budgetMs ?? 8;
    // The local driver validates the parameters even in worker mode.
    const local = new EngineDriver(opts.engine, opts.params ?? {}, this._seed, opts.model);
    this._params = local.params;
    this._model = local.model;
    const mode = opts.mode ?? 'auto';
    if (mode === 'worker' && !opts.createWorker)
      throw new Error("SimHost: mode 'worker' needs createWorker");
    let started = false;
    if (mode !== 'main' && opts.createWorker) {
      try {
        this.startWorker(opts.createWorker);
        started = true;
      } catch {
        // Fall back to the main thread below.
      }
    }
    if (!started) this.driver = local;
    this._stats = {
      mode: started ? 'worker' : 'main',
      fps: 0,
      steps: 0,
      msPerStep: NaN,
      latencyMs: 0,
    };
  }

  private startWorker(create: () => WorkerLike): void {
    const w = create();
    w.onmessage = (e) => this.onWorkerMessage(e.data);
    w.onerror = () => this.fallBackToMain();
    w.postMessage({
      type: 'init',
      engine: this.engineId,
      params: this._params,
      seed: this._seed,
      ...(this._model === undefined ? {} : { model: this._model }),
    });
    this.worker = w;
  }

  /**
   * A failed worker (blocked by policy, or not serving this engine) degrades to the main
   * thread with the same params, inputs and seed. Actions run in the worker are not replayed.
   */
  private fallBackToMain(): void {
    if (!this.worker) return;
    this.worker.terminate();
    this.worker = null;
    this.inFlight = false;
    this.pending = null;
    this.driver = new EngineDriver(this.engine, this._params, this._seed, this._model);
    if (this._inputs) this.driver.setInputs(this._inputs);
    // The worker's recording is lost with it; the new run is recorded from here.
    if (this.recordOptions) this.driver.startRecording(this.recordOptions);
    this._stats = { ...this._stats, mode: 'main' };
    for (const [id, req] of this.requests) {
      this.requests.delete(id);
      this.answer(req);
    }
    this.refresh();
  }

  /** Answer a request from the main-thread driver. */
  private answer(req: Request): void {
    try {
      if (req.kind === 'record') req.resolve(this.driver!.record());
      else if (req.kind === 'save') req.resolve(this.driver!.save());
      else if (req.kind === 'results') req.resolve(this.driver!.results());
      else {
        const { result, driver } = replayRun(this.engine, req.record);
        this.driver = driver;
        this.replayed(driver.params, driver.inputs, driver.seed, req.record.every, driver.model);
        req.resolve(result);
      }
    } catch (err) {
      req.reject(err instanceof Error ? err : new Error(String(err)));
    }
  }

  /** Take on the params, inputs and seed a replay ended with, and show its last frame. */
  private replayed(
    params: Params,
    inputs: Params | null,
    seed: number,
    every: number,
    model: JsonValue | undefined,
  ): void {
    this._params = params;
    this._model = model;
    this._inputs = inputs;
    this._seed = seed;
    this.recordOptions = { every };
    this.refresh();
  }

  /** Send a request to the worker, or answer it here on the main thread. */
  private request(req: Request): void {
    if (this.destroyed) return req.reject(new Error('SimHost: destroyed'));
    if (!this.worker) return this.answer(req);
    const id = this.nextRequest++;
    this.requests.set(id, req);
    this.worker.postMessage(
      req.kind === 'replay' ? { type: 'replay', id, record: req.record } : { type: req.kind, id },
    );
  }

  private onWorkerMessage(msg: FromWorker): void {
    if (this.destroyed) return;
    if (
      msg.type === 'record' ||
      msg.type === 'saved' ||
      msg.type === 'results' ||
      msg.type === 'replayed'
    ) {
      const req = this.requests.get(msg.id);
      this.requests.delete(msg.id);
      if (req?.kind === 'record' && msg.type === 'record') req.resolve(msg.record);
      else if (req?.kind === 'save' && msg.type === 'saved') req.resolve(msg.saved);
      else if (req?.kind === 'results' && msg.type === 'results') req.resolve(msg.results);
      else if (req?.kind === 'replay' && msg.type === 'replayed') {
        this.replayed(msg.params, msg.inputs, msg.seed, req.record.every, msg.model);
        req.resolve(msg.result);
      }
      return;
    }
    if (msg.type === 'error' && msg.id !== undefined) {
      const req = this.requests.get(msg.id);
      this.requests.delete(msg.id);
      req?.reject(new Error(msg.message));
      return;
    }
    if (msg.type === 'error') {
      env.console.error(`[SimHost ${this.engineId}] ${msg.message}`);
      if (msg.fatal) {
        this.fallBackToMain();
        return;
      }
      this.inFlight = false;
      return;
    }
    this.inFlight = false;
    this._stats.latencyMs = smooth(this._stats.latencyMs, now() - msg.sentAt);
    this.deliver(msg.frame);
    if (this.pending !== null && !this._running) {
      const steps = this.pending;
      this.pending = null;
      this.tick(steps);
    }
    this.pending = null;
  }

  private deliver(frame: Frame): void {
    const t = now();
    if (this.lastFrameAt > 0 && this._running) {
      this._stats.fps = smooth(this._stats.fps, 1000 / Math.max(1, t - this.lastFrameAt));
    }
    this.lastFrameAt = t;
    this._stats.steps = frame.steps;
    if (frame.steps > 0) {
      this._stats.msPerStep = smooth(this._stats.msPerStep, frame.stepMs / frame.steps, 0.2);
    }
    this.last = frame;
    for (const l of this.listeners) l(frame, this._stats);
  }

  /** Steps for the next tick: the requested speed, capped by the time budget. */
  private stepsForTick(): number {
    const ms = this._stats.msPerStep;
    const cap = Number.isFinite(ms) && ms > 0 ? Math.max(1, Math.floor(this.budgetMs / ms)) : 4;
    return Math.min(this.requested, cap);
  }

  private tick(steps: number): void {
    if (this.destroyed) return;
    if (this.worker) {
      if (this.inFlight) {
        this.pending = (this.pending ?? 0) + steps;
        return;
      }
      this.inFlight = true;
      this.worker.postMessage({ type: 'tick', steps, snapshot: true, sentAt: now() });
    } else if (this.driver) {
      const sentAt = now();
      const frame = this.driver.tick(steps, true);
      this._stats.latencyMs = smooth(this._stats.latencyMs, now() - sentAt);
      this.deliver(frame);
    }
  }

  private loop = (): void => {
    this.handle = null;
    if (!this._running || this.destroyed) return;
    if (!this.inFlight) this.tick(this.stepsForTick());
    this.handle = this.scheduler.request(this.loop);
  };

  /** Ask for a frame without advancing (after a change while paused). */
  private refresh(): void {
    if (!this._running) this.tick(0);
  }

  get running(): boolean {
    return this._running;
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
  /** The run's structured model (ADR 0027), or undefined for an engine that takes none. */
  get model(): JsonValue | undefined {
    return this._model;
  }
  get stats(): Readonly<SimStats> {
    return this._stats;
  }
  get lastFrame(): Frame | null {
    return this.last;
  }
  get stepsPerFrame(): number {
    return this.requested;
  }

  play(): void {
    if (this._running || this.destroyed) return;
    this._running = true;
    this.lastFrameAt = 0;
    this.handle = this.scheduler.request(this.loop);
  }

  pause(): void {
    this._running = false;
    if (this.handle !== null) this.scheduler.cancel(this.handle);
    this.handle = null;
  }

  /** Advance by n physics steps (useful while paused). */
  step(n = 1): void {
    this.tick(n);
  }

  setSpeed(stepsPerFrame: number): void {
    this.requested = Math.max(1, Math.round(stepsPerFrame));
  }

  setParams(partial: Partial<Params>): void {
    // Clamp locally with the same rule the driver uses, so the host's view matches the engine's.
    const next = clampParams(this.engine.params, { ...this._params, ...partial });
    if (Object.keys(next).every((k) => next[k] === this._params[k])) return;
    if (this._inputs) this._inputs = followParams(this.engine, this._inputs, this._params, next);
    this._params = next;
    this.driver?.setParams(next);
    this.worker?.postMessage({ type: 'params', params: next });
    this.refresh();
  }

  /** Set live inputs (contract v2), as `EngineDriver.setInputs`. */
  setInputs(partial: Partial<Params>): void {
    const next = nextInputs(this.engine, this._params, this._inputs, partial);
    if (this._inputs && Object.keys(next).every((k) => next[k] === this._inputs![k])) return;
    this._inputs = next;
    this.driver?.setInputs(next);
    this.worker?.postMessage({ type: 'inputs', inputs: next });
    this.refresh();
  }

  reset(seed?: number): void {
    if (seed !== undefined) this._seed = seed >>> 0;
    if (this.driver) this.driver.reset(seed);
    this.worker?.postMessage(seed === undefined ? { type: 'reset' } : { type: 'reset', seed });
    this.refresh();
  }

  dispatch(name: string, args?: number[]): void {
    if (this.driver) this.driver.dispatch(name, args);
    this.worker?.postMessage(args ? { type: 'action', name, args } : { type: 'action', name });
    this.refresh();
  }

  /**
   * Start recording the run (P4-D2), as `EngineDriver.startRecording`. The recording lives
   * with the driver, in the worker or here, so changes are logged at the step count where the
   * driver took them, and a run in a worker records the same as one on the main thread.
   */
  startRecording(options: RecordOptions = {}): void {
    if (this.destroyed) return;
    this.recordOptions = { ...options };
    this.driver?.startRecording(options);
    this.worker?.postMessage(
      options.every === undefined
        ? { type: 'record-start' }
        : { type: 'record-start', every: options.every },
    );
  }

  /** Stop recording. Take the record first with `record()` if it is wanted. */
  stopRecording(): void {
    this.recordOptions = null;
    this.driver?.stopRecording();
    this.worker?.postMessage({ type: 'record-stop' });
  }

  /**
   * The run recorded so far, after every command sent before this call, as
   * `EngineDriver.record`. Rejects if no recording is under way.
   */
  record(): Promise<RunRecord> {
    return new Promise((resolve, reject) => this.request({ kind: 'record', resolve, reject }));
  }

  /** Save the run (P4-D3), after every command sent before this call, as `EngineDriver.save`. */
  save(): Promise<SavedRun> {
    return new Promise((resolve, reject) => this.request({ kind: 'save', resolve, reject }));
  }

  /**
   * The engine's per-element results (ADR 0027), after every command sent before this call, as
   * `EngineDriver.results`: copies, or null for an engine without `results`. Steps asked for
   * while a tick was in flight, and not yet sent, are not in them.
   */
  results(): Promise<Record<string, Float64Array> | null> {
    return new Promise((resolve, reject) => this.request({ kind: 'results', resolve, reject }));
  }

  /**
   * Replace the run with a replay of `record` (P4-D2), where the engine runs, and resolve with
   * the comparison of every checkpoint, as `replay`. The run then carries on from the record's
   * last step, recording with the record's `every`, so `record()` goes on from the replayed
   * run. Steps asked for while a tick was in flight, and not yet sent, are dropped. Rejects if
   * the record is not well formed or is of another engine or version, and the run carries on
   * as it was. The host's params, inputs and seed follow the replay when it resolves.
   */
  replay(record: RunRecord): Promise<ReplayResult> {
    // Steps held back while a tick is in flight belong to the run being replaced.
    this.pending = null;
    return new Promise((resolve, reject) =>
      this.request({ kind: 'replay', record, resolve, reject }),
    );
  }

  /**
   * Carry on from a saved run, as `EngineDriver.restore`; throws here, before anything is sent,
   * if it is of another engine or version, or if a recording is under way.
   */
  restore(saved: SavedRun): void {
    const engine = this.engine;
    if (!isEngineV2(engine) || !engine.restore)
      throw new Error(`Engine "${engine.id}" cannot restore a saved state`);
    if (saved.engine !== engine.id)
      throw new Error(`Saved run is of engine "${saved.engine}", not "${engine.id}"`);
    if (saved.version !== engine.manifest.version)
      throw new Error(
        `Saved run is of ${engine.id} ${saved.version}, not ${engine.manifest.version}`,
      );
    if (this.recordOptions) throw new Error('Cannot restore while recording');
    const model = driverModel(engine, saved.model);
    this.driver?.restore(saved);
    this.worker?.postMessage({ type: 'restore', saved });
    this._params = clampParams(engine.params, { ...defaultParams(engine.params), ...saved.params });
    this._inputs = saved.inputs && clampInputs(engine.manifest, saved.inputs);
    this._seed = saved.seed >>> 0;
    this._model = model;
    this.refresh();
  }

  subscribe(listener: FrameListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  destroy(): void {
    this.pause();
    this.destroyed = true;
    this.worker?.terminate();
    this.worker = null;
    this.listeners.clear();
    for (const req of this.requests.values()) req.reject(new Error('SimHost: destroyed'));
    this.requests.clear();
  }
}
