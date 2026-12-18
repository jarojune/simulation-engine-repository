/**
 * Driving an engine the way a host does (thermo-explore's EngineDriver), from a run case: a
 * start, a number of steps, and changes at given steps. Golden traces, determinism and the
 * observable checks all go through this one driver.
 */

import {
  clampInputs,
  clampParams,
  createRng,
  defaultParams,
  isEngineV2,
  prepareModel,
} from '@simengr/kernel';
import type { Engine, EngineV2, JsonValue, Observables, Rng } from '@simengr/kernel';

export type Values = Readonly<Record<string, number>>;

/** Any engine, whatever its type parameters. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the checks treat params, state and observables generically
export type AnyEngine = Engine<any, any, any>;

/** Any v2 engine. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- as above
export type AnyEngineV2 = EngineV2<any, any, any, any, any>;

/** Something a host does just before step `at` (at 0: before the first step). */
export interface RunEvent {
  readonly at: number;
  /** Param changes, applied through `reconfigure` (a fresh `init` when it returns false). */
  readonly params?: Values;
  /** Input changes (v2). From the first one on, inputs are applied before every step. */
  readonly inputs?: Values;
  readonly action?: string;
  readonly args?: readonly number[];
}

export interface RunCase {
  readonly name: string;
  /** Overrides of the engine's default params. */
  readonly params: Values;
  readonly steps: number;
  /** Checkpoint every this many steps, and after the last step. */
  readonly every: number;
  readonly events?: readonly RunEvent[];
  /**
   * The structured model, for an engine that takes one (ADR 0027). Omitted: the manifest's
   * first example. A model that does not match the schema is refused: `simulate` throws.
   */
  readonly model?: JsonValue;
}

/** Where a run is at a checkpoint. */
export interface RunPoint {
  /** Steps done. */
  readonly step: number;
  /** Times the state was (re-)initialised so far. */
  readonly epoch: number;
  readonly state: unknown;
  readonly params: Values;
  /** The run's model, checked and frozen; undefined for an engine that takes none. */
  readonly model: JsonValue | undefined;
}

/**
 * Something done to a run just before step `at`, before that step's events: `replace` returns
 * the state and generator to carry on with. The save and restore check swaps in a restored
 * state here.
 */
export interface RunInterrupt {
  readonly at: number;
  replace(
    state: unknown,
    params: Values,
    rng: Rng,
    model: JsonValue | undefined,
  ): { state: unknown; rng: Rng };
}

/**
 * The model a run of this engine uses: `model` (or the first example) checked against the
 * schema and frozen, as a host does before `init`. Undefined for an engine that takes none.
 * Throws for a model that does not match the schema.
 */
export function runModel(engine: AnyEngine, model?: JsonValue): JsonValue | undefined {
  if (!isEngineV2(engine)) {
    if (model !== undefined) throw new Error(`${engine.id} is a v1 engine: it takes no model`);
    return undefined;
  }
  return prepareModel(engine.manifest, model);
}

/**
 * `init`, with the model when there is one. An engine that takes no model is called with two
 * arguments, exactly as before ADR 0027.
 */
export function initRun(
  engine: AnyEngine,
  params: Values,
  rng: Rng,
  model: JsonValue | undefined,
): unknown {
  return model === undefined
    ? engine.init(params, rng)
    : (engine as AnyEngineV2).init(params, rng, model);
}

/**
 * Run a case: params clamped, a param change goes through `reconfigure` (a fresh `init` with
 * the same seed when that returns false), the timestep is recomputed after every change, and
 * actions run between steps. A case that sets inputs holds an input record, starting from the
 * defaults with mirrored params (P2-D3) taken from the params, and applies it before every
 * step; a case that sets none never calls `applyInputs`, as a v1 host would not. An
 * `interrupt` replaces the state and generator before one step.
 */
export function simulate(
  engine: AnyEngine,
  c: RunCase,
  seed: number,
  onCheckpoint: (point: RunPoint) => void,
  interrupt?: RunInterrupt,
): RunPoint {
  let params = clampParams(engine.params, { ...defaultParams(engine.params), ...c.params });
  const model = runModel(engine, c.model);
  let rng: Rng = createRng(seed >>> 0);
  let state: unknown = initRun(engine, params, rng, model);
  let dt = engine.timestep(params);
  let epoch = 1;
  let inputs: Record<string, number> | undefined;
  const applyInputs = isEngineV2(engine) ? engine.applyInputs : undefined;
  const events = c.events ?? [];

  const apply = (e: RunEvent) => {
    if (e.params) {
      const next = clampParams(engine.params, { ...params, ...e.params });
      if (Object.keys(next).some((k) => next[k] !== params[k])) {
        const prev = params;
        params = next;
        if (!(engine.reconfigure?.(state, prev, next, rng) ?? false)) {
          rng = createRng(seed >>> 0);
          state = initRun(engine, params, rng, model);
          epoch++;
        }
        dt = engine.timestep(params);
      }
    }
    if (e.inputs) {
      if (!isEngineV2(engine) || !applyInputs)
        throw new Error(`${engine.id}: case "${c.name}" sets inputs, but the engine takes none`);
      inputs = clampInputs(engine.manifest, {
        ...(inputs ?? startInputs(engine, params)),
        ...e.inputs,
      });
    }
    if (e.action) {
      const fn = engine.actions?.[e.action];
      if (!fn) throw new Error(`${engine.id} has no action "${e.action}"`);
      fn(state, params, rng, e.args ?? []);
    }
  };

  let point: RunPoint = { step: 0, epoch, state, params, model };
  for (let step = 0; step < c.steps; step++) {
    if (interrupt?.at === step) ({ state, rng } = interrupt.replace(state, params, rng, model));
    for (const e of events) if (e.at === step) apply(e);
    if (inputs) applyInputs!.call(engine, state, inputs, params);
    engine.step(state, params, dt, rng);
    const done = step + 1;
    if (done % c.every === 0 || done === c.steps) {
      point = { step: done, epoch, state, params, model };
      onCheckpoint(point);
    }
  }
  return point;
}

/** An engine's inputs at their defaults, with each mirrored param's value (P2-D3). */
export function startInputs(engine: AnyEngine, params: Values): Record<string, number> {
  if (!isEngineV2(engine)) return {};
  const out: Record<string, number> = {};
  for (const spec of engine.manifest.inputs ?? [])
    out[spec.key] = spec.param !== undefined ? (params[spec.param] ?? spec.default) : spec.default;
  return clampInputs(engine.manifest, out);
}

/**
 * Per-element results, copied (an engine returns the same arrays every call), or undefined for
 * an engine without `results`.
 */
export function results(
  engine: AnyEngine,
  state: unknown,
): Record<string, Float64Array> | undefined {
  if (!isEngineV2(engine) || !engine.results) return undefined;
  const out: Record<string, Float64Array> = {};
  for (const [k, v] of Object.entries(engine.results(state))) out[k] = Float64Array.from(v);
  return out;
}

/** Observables, as a plain object (some engines reuse one). */
export function observe(engine: AnyEngine, state: unknown, params: Values): Observables {
  return { ...(engine.observe(state, params) as Observables) };
}
