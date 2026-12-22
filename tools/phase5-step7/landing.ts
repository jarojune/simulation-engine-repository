/**
 * Phase 5, step 7 spike: the driver's part of steps of varying length (ADR 0029), prototyped
 * outside the runtime so that `EngineDriver`, run records, replay and the protocol run
 * unmodified. `landing` wraps an engine so that each step has the length ADR 0029's driver
 * would give it; `Clock` counts time beside the driver as `advance` and `cover` would inside.
 *
 * The host's limit on one step goes through an action, `limitStep`, because actions are what run
 * records already log; ADR 0029 gives it an event of its own.
 */

import type { AnyEngine, EngineDriver, Frame } from '../../packages/runtime/src/index.js';

/** The shortest step taken for an event, as a share of the engine's timestep. */
export const FLOOR = 1e-9;

/** The length of the next step: the timestep, or less to land on the engine's next event. */
export function stepLength(
  engine: AnyEngine,
  state: unknown,
  params: Record<string, number>,
  dt: number,
  floor = FLOOR,
): number {
  const { maxStep } = engine as {
    maxStep?(state: unknown, params: Record<string, number>): number;
  };
  if (!maxStep) return dt;
  const m = maxStep(state, params);
  // Not `Math.min`: a NaN must not become the step.
  return m < dt ? Math.max(m, floor * dt) : dt;
}

export interface Landed {
  readonly engine: AnyEngine;
  /** Lengths of the steps taken, s. */
  readonly lengths: number[];
}

export function landing(engine: AnyEngine, floor = FLOOR): Landed {
  const lengths: number[] = [];
  let limit = Infinity;
  return {
    lengths,
    engine: {
      ...engine,
      step(state, params, dt, rng) {
        const h = Math.min(stepLength(engine, state, params, dt, floor), limit);
        limit = Infinity;
        lengths.push(h);
        engine.step(state, params, h, rng);
      },
      actions: {
        ...engine.actions,
        limitStep(_state, _params, _rng, args) {
          limit = args![0]!;
        },
      },
    } as AnyEngine,
  };
}

export class Clock {
  private owed = 0;
  constructor(
    readonly driver: EngineDriver,
    private readonly landed: Landed,
  ) {}

  private one(): number {
    this.driver.tick(1, false);
    return this.landed.lengths.at(-1)!;
  }

  /** ADR 0029's `advance`: a step whenever a whole timestep is owed. */
  advance(time: number): Frame {
    this.owed += time;
    const dt = this.driver.timestep;
    while (this.owed >= dt * (1 - 1e-12)) this.owed -= this.one();
    return this.driver.tick(0, false);
  }

  /** ADR 0029's `cover`: all the time owed, the last step shortened to end on it. */
  cover(time: number): Frame {
    this.owed += time;
    const dt = this.driver.timestep;
    while (this.owed > FLOOR * dt) {
      if (this.owed < dt) this.driver.dispatch('limitStep', [this.owed]);
      this.owed -= this.one();
    }
    return this.driver.tick(0, false);
  }
}
