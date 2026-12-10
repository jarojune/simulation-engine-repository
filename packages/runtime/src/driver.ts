/**
 * EngineDriver: owns one engine's state, parameters and seeded PRNG, and advances it in
 * ticks. The same class runs inside the Web Worker and on the main thread, so both modes
 * produce identical frames for identical commands.
 */

import {
  type Engine,
  type Observables,
  type Rng,
  ENGINES,
  clampParams,
  createRng,
  defaultParams,
} from '@thermo/core';

export type Params = Record<string, number>;
export type AnyEngine = Engine<Params, unknown, Observables>;

export function getEngine(id: string): AnyEngine {
  const engine = (ENGINES as Record<string, unknown>)[id];
  if (!engine) throw new Error(`Unknown engine "${id}"`);
  return engine as AnyEngine;
}

/** What the host receives after each tick. All physical values are SI. */
export interface Frame {
  /** Frame counter since the driver was created. */
  readonly seq: number;
  /** Increments whenever the state is re-initialised (reset, or a structural change). */
  readonly epoch: number;
  /** Increments on every parameter change; measurements across a change are not comparable. */
  readonly paramsVersion: number;
  readonly seed: number;
  readonly params: Params;
  /** Instantaneous observables at the end of the tick. */
  readonly obs: Observables;
  /** Interval measurements over this tick (engine.measure), {} on the first frame. */
  readonly measured: Observables;
  /** Render data (transferred from the worker), or null if not requested. */
  readonly snapshot: Float32Array | null;
  /** Physics steps taken in this tick. */
  readonly steps: number;
  /** Wall-clock milliseconds spent stepping. */
  readonly stepMs: number;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class EngineDriver {
  readonly engine: AnyEngine;
  private _params: Params;
  private _seed: number;
  private state: unknown;
  private rng!: Rng;
  private dt!: number;
  private lastObs: Observables | null = null;
  private seq = 0;
  private epoch = 0;
  private paramsVersion = 0;

  constructor(engine: AnyEngine | string, params: Partial<Params> = {}, seed = 1) {
    this.engine = typeof engine === 'string' ? getEngine(engine) : engine;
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

  get seed(): number {
    return this._seed;
  }

  private init(): void {
    this.rng = createRng(this._seed);
    this.state = this.engine.init(this._params, this.rng);
    this.dt = this.engine.timestep(this._params);
    this.lastObs = null;
    this.epoch++;
  }

  /** Apply a parameter change; returns true if the state had to be re-initialised. */
  setParams(partial: Partial<Params>): boolean {
    const next = clampParams(this.engine.params, { ...this._params, ...partial });
    if (Object.keys(next).every((k) => next[k] === this._params[k])) return false;
    const prev = this._params;
    this._params = next;
    this.paramsVersion++;
    const kept = this.engine.reconfigure?.(this.state, prev, next, this.rng) ?? false;
    if (!kept) {
      this.init();
      return true;
    }
    this.dt = this.engine.timestep(next);
    this.lastObs = null; // start a fresh measurement interval
    return false;
  }

  /** Re-initialise with the same parameters (and the same seed unless one is given). */
  reset(seed?: number): void {
    if (seed !== undefined) this._seed = seed >>> 0;
    this.paramsVersion++;
    this.init();
  }

  dispatch(action: string, args?: readonly number[]): void {
    const fn = this.engine.actions?.[action];
    if (!fn) throw new Error(`Engine "${this.engine.id}" has no action "${action}"`);
    fn(this.state, this._params, this.rng, args ?? []);
    this.paramsVersion++;
    this.lastObs = null;
  }

  /** Timestep for the current parameters, s. */
  get timestep(): number {
    return this.dt;
  }

  /** Advance by a whole number of steps and report a frame. */
  tick(steps: number, withSnapshot = true): Frame {
    const n = Math.max(0, Math.floor(steps));
    const start = now();
    for (let i = 0; i < n; i++) this.engine.step(this.state, this._params, this.dt, this.rng);
    const stepMs = now() - start;
    const obs = this.engine.observe(this.state, this._params);
    const measured =
      this.lastObs && n > 0 && this.engine.measure ? this.engine.measure(this.lastObs, obs) : {};
    if (n > 0 || !this.lastObs) this.lastObs = obs;
    return {
      seq: this.seq++,
      epoch: this.epoch,
      paramsVersion: this.paramsVersion,
      seed: this._seed,
      params: this._params,
      obs,
      measured,
      snapshot: withSnapshot && this.engine.snapshot ? this.engine.snapshot(this.state) : null,
      steps: n,
      stepMs,
    };
  }
}
