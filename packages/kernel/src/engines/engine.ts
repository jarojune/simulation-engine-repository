/**
 * Contracts for time-stepped engines (architecture §3.4, §4). Engines live in core because
 * they are pure: they run unchanged in Node tests, on the main thread, or in a Web Worker.
 * Implementations arrive with Phase 0 M3 (Particle Lab v0) and Phase 2.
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
  readonly label?: string;
}

export type ParamSchema<P> = { readonly [K in keyof P]: ParamSpec };

/** Measurements keyed by quantity id, so overlays can line them up with registry equations. */
export type Observables = Readonly<Record<string, number>>;

export interface Engine<P, S, O extends Observables = Observables> {
  readonly id: string;
  readonly params: ParamSchema<P>;
  /** Seeded: the same parameters and seed reproduce a run exactly. */
  init(params: P, rng: Rng): S;
  /** Advance in place by dt (hot loop: must not allocate). */
  step(state: S, params: P, dt: number, rng: Rng): void;
  observe(state: S, params: P): O;
  readonly actions?: Readonly<Record<string, (state: S, params: P, arg?: unknown) => void>>;
  /** Compact render data for the UI, e.g. particle positions. */
  snapshot?(state: S): ArrayBufferLike;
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
