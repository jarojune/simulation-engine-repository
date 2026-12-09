/**
 * Contracts for time-stepped engines (architecture §3.4, §4). Engines live in core because
 * they are pure: they run unchanged in Node tests, on the main thread, or in a Web Worker.
 */

import type { Rng } from '../numerics/rng';

/** One adjustable parameter; drives generated controls, URL state and presets. */
export interface ParamSpec {
  readonly key: string;
  /** Quantity id from the quantity registry (supplies symbol, unit and dimension). */
  readonly quantity: string;
  readonly min: number;
  readonly max: number;
  readonly default: number;
  readonly step?: number;
  readonly scale?: 'linear' | 'log';
  /** Round to whole numbers (e.g. particle counts). */
  readonly integer?: boolean;
  readonly label?: string;
  /** Display unit for controls (defaults to the quantity's first display unit). */
  readonly unit?: string;
}

export type ParamSchema<P> = { readonly [K in keyof P]: ParamSpec };

/**
 * Measurements, in SI. Keys that name a physical quantity use its quantity id (T, P2, A …),
 * so overlays can line measurements up with registry equations. Other keys are documented by
 * the engine.
 */
export type Observables = Readonly<Record<string, number>>;

/**
 * A time-stepped simulation. Its public face is SI: parameters, timestep and observables are
 * SI values, whatever units the engine uses internally (decisions D8).
 */
export interface Engine<P extends Record<string, number>, S, O extends Observables = Observables> {
  readonly id: string;
  readonly title: string;
  readonly params: ParamSchema<P>;
  /** Seeded: the same parameters and seed reproduce a run exactly. */
  init(params: P, rng: Rng): S;
  /** Timestep to use for these parameters, s. */
  timestep(params: P): number;
  /** Advance in place by dt seconds (hot loop: must not allocate). */
  step(state: S, params: P, dt: number, rng: Rng): void;
  observe(state: S, params: P): O;
  /**
   * Measurements over an interval between two observations, e.g. pressure from the wall
   * impulse delivered in between. SI, keyed like observables.
   */
  measure?(prev: O, next: O): Observables;
  /**
   * Apply a parameter change to a running state. Return false if the change needs a fresh
   * init (e.g. a different particle count). Omitted: every change re-initialises.
   */
  reconfigure?(state: S, prev: P, next: P, rng: Rng): boolean;
  /** Observables that are running totals (e.g. impulse): recorded for CSV, never averaged. */
  readonly cumulative?: readonly string[];
  readonly actions?: Readonly<Record<string, (state: S, params: P, rng: Rng) => void>>;
  /** Compact render data for the UI. The buffer is transferred to the main thread. */
  snapshot?(state: S): Float32Array;
}

/** Default parameter values from a schema. */
export function defaultParams<P extends Record<string, number>>(schema: ParamSchema<P>): P {
  const out: Record<string, number> = {};
  for (const [k, spec] of Object.entries(schema) as [string, ParamSpec][]) out[k] = spec.default;
  return out as P;
}

/** Clamp each parameter into its schema range (and round integer-stepped ones). */
export function clampParams<P extends Record<string, number>>(
  schema: ParamSchema<P>,
  values: Partial<P>,
): P {
  const out: Record<string, number> = {};
  for (const [k, spec] of Object.entries(schema) as [string, ParamSpec][]) {
    let v = values[k as keyof P] as number | undefined;
    if (v === undefined || !Number.isFinite(v)) v = spec.default;
    v = Math.min(spec.max, Math.max(spec.min, v));
    if (spec.integer) v = Math.round(v);
    out[k] = v;
  }
  return out as P;
}

/** Engines planned in docs/architecture.md §4. Concept frontmatter may only reference these. */
export const ENGINE_IDS = [
  'particle-lab',
  'process-explorer',
  'thermal-network',
  'quanta-exchange',
  'monte-carlo',
  'heat-grid',
  'radiation',
] as const;

export type EngineId = (typeof ENGINE_IDS)[number];
