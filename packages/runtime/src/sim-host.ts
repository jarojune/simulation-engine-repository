/**
 * SimHost (architecture §7): play / pause / step / reset / setParams / dispatch / subscribe
 * around one engine. It runs the engine in a Web Worker or on the main thread; the API and
 * the frames are the same either way.
 *
 * Timing: one tick per animation frame. In worker mode at most one tick is in flight, so a
 * slow engine lowers the frame rate instead of building a queue (back-pressure). The number
 * of physics steps per tick adapts to a time budget, so a heavy setting slows simulated time
 * rather than the page.
 */

import { clampParams } from '@thermo/core';
import { EngineDriver, type Frame, type Params, getEngine } from './driver';
import type { FromWorker, ToWorker } from './protocol';

export type SimMode = 'worker' | 'main';

/** The subset of Worker that SimHost uses (lets tests substitute an in-process fake). */
export interface WorkerLike {
  postMessage(msg: ToWorker): void;
  onmessage: ((e: { data: FromWorker }) => void) | null;
  onerror: ((e: unknown) => void) | null;
  terminate(): void;
}

export interface Scheduler {
  request(cb: (time: number) => void): number;
  cancel(handle: number): void;
}

export interface SimHostOptions {
  engine: string;
  params?: Partial<Params>;
  seed?: number;
  /** 'auto' (default) uses a worker when the platform has one. */
  mode?: SimMode | 'auto';
  /** Requested physics steps per frame (the speed control). */
  stepsPerFrame?: number;
  /** Milliseconds of stepping allowed per frame before steps are reduced. */
  budgetMs?: number;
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

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export const defaultScheduler: Scheduler =
  typeof requestAnimationFrame === 'function'
    ? { request: (cb) => requestAnimationFrame(cb), cancel: (h) => cancelAnimationFrame(h) }
    : {
        request: (cb) => setTimeout(() => cb(now()), 16) as unknown as number,
        cancel: (h) => clearTimeout(h),
      };

function defaultWorker(): WorkerLike {
  return new Worker(new URL('./engine-worker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as WorkerLike;
}

const smooth = (prev: number, next: number, a = 0.1) =>
  Number.isFinite(prev) && prev > 0 ? prev + a * (next - prev) : next;

export class SimHost {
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
  private _seed: number;
  private requested: number;
  private budgetMs: number;
  private lastFrameAt = 0;
  private destroyed = false;
  private _stats: SimStats;
  private last: Frame | null = null;

  constructor(opts: SimHostOptions) {
    this.engineId = opts.engine;
    this._seed = opts.seed ?? 1;
    this.scheduler = opts.scheduler ?? defaultScheduler;
    this.requested = opts.stepsPerFrame ?? 20;
    this.budgetMs = opts.budgetMs ?? 8;
    // The local driver validates the engine id and parameters even in worker mode.
    const local = new EngineDriver(opts.engine, opts.params ?? {}, this._seed);
    this._params = local.params;
    const mode = opts.mode ?? 'auto';
    const wantWorker =
      mode === 'worker' ||
      (mode === 'auto' && (opts.createWorker !== undefined || typeof Worker !== 'undefined'));
    let started = false;
    if (wantWorker) {
      try {
        this.startWorker(opts.createWorker ?? defaultWorker);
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
    w.postMessage({ type: 'init', engine: this.engineId, params: this._params, seed: this._seed });
    this.worker = w;
  }

  /** A failed worker (e.g. blocked by policy) degrades to the main thread, same state. */
  private fallBackToMain(): void {
    if (!this.worker) return;
    this.worker.terminate();
    this.worker = null;
    this.inFlight = false;
    this.driver = new EngineDriver(this.engineId, this._params, this._seed);
    this._stats = { ...this._stats, mode: 'main' };
    this.refresh();
  }

  private onWorkerMessage(msg: FromWorker): void {
    if (this.destroyed) return;
    if (msg.type === 'error') {
      console.error(`[SimHost ${this.engineId}] ${msg.message}`);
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
  get seed(): number {
    return this._seed;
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
    const next = clampParams(getEngine(this.engineId).params, { ...this._params, ...partial });
    if (Object.keys(next).every((k) => next[k] === this._params[k])) return;
    this._params = next;
    this.driver?.setParams(next);
    this.worker?.postMessage({ type: 'params', params: next });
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
  }
}
