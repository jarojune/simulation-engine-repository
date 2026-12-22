/**
 * Phase 5, step 7 spike: the driver's part of steps of varying length (ADR 0029), prototyped
 * outside the runtime so that `EngineDriver`, run records, replay and the protocol run
 * unmodified. `landing` wraps an engine so that each step has the length ADR 0029's driver
 * would give it; `Clock` counts time beside the driver as `advance` and `cover` would inside.
 *
 * A length the host chose goes through an action, `setNextStep`, because actions are what run
 * records already log; ADR 0029 gives it an event of its own.
 */

import type { AnyEngine, EngineDriver, Frame } from '../../packages/runtime/src/index.js';

/** The shortest step taken for an event, as a share of the engine's timestep. */
export const FLOOR = 1e-9;
/** And in units in the last place of the time so far. */
export const FLOOR_ULPS = 4;
/** Steps that may pass without covering one timestep before `advance` and `cover` stop. */
export const STALL = 10_000;

/** The gap between the double t and the next one up. */
export function ulp(t: number): number {
  const a = Math.abs(t);
  let u = 2 ** (Math.floor(Math.log2(a || Number.MIN_VALUE)) - 52);
  // log2 may round up to the next power at the top of a binade.
  if (a + u / 2 > a && u > Number.MIN_VALUE * 4) u /= 2;
  while (a + u === a) u = u === 0 ? Number.MIN_VALUE : u * 2;
  return u;
}

export const shortest = (dt: number, t: number, floor = FLOOR, ulps = FLOOR_ULPS) =>
  Math.max(floor * dt, ulps * ulp(t));

export interface Floors {
  readonly share: number;
  readonly ulps: number;
}
const FLOORS: Floors = { share: FLOOR, ulps: FLOOR_ULPS };

/** The length of the next step: the timestep, or less to land on the engine's next event. */
export function stepLength(
  engine: AnyEngine,
  state: unknown,
  params: Record<string, number>,
  dt: number,
  t: number,
  floors = FLOORS,
): number {
  const { maxStep } = engine as {
    maxStep?(state: unknown, params: Record<string, number>): number;
  };
  if (!maxStep) return dt;
  const m = maxStep(state, params);
  // Not `Math.min`: a NaN must not become the step.
  return m < dt ? Math.min(dt, Math.max(m, shortest(dt, t, floors.share, floors.ulps))) : dt;
}

/** A running sum kept to about 32 digits, so that adding many steps loses nothing. */
export class Sum {
  hi = 0;
  lo = 0;
  add(x: number): this {
    const s = this.hi + x;
    const b = s - this.hi;
    const e = this.hi - (s - b) + (x - b) + this.lo;
    this.hi = s + e;
    this.lo = e - (this.hi - s);
    return this;
  }
  /** This sum less another, as a double. */
  minus(o: Sum): number {
    return this.hi - o.hi + (this.lo - o.lo);
  }
}

export interface Landed {
  readonly engine: AnyEngine;
  /** Lengths of the steps taken, s. */
  readonly lengths: number[];
  /** Time covered since `init`. */
  time: Sum;
  /** While covering: the time left to the host's target. */
  left: number;
  /** Called just before a step whose length the host chose. */
  onHostLength: (h: number) => void;
}

export function landing(engine: AnyEngine, floors = FLOORS): Landed {
  let next = NaN;
  const landed: Landed = {
    lengths: [],
    time: new Sum(),
    left: Infinity,
    onHostLength: () => {},
    engine: {
      ...engine,
      init(...args: Parameters<AnyEngine['init']>) {
        landed.time = new Sum();
        return engine.init(...args);
      },
      step(state, params, dt, rng) {
        const t = landed.time.hi;
        const { left } = landed;
        let h = next;
        if (!(h > 0)) {
          const own = stepLength(engine, state, params, dt, t, floors);
          h = own;
          // End on the target, and never leave a sliver before it.
          if (left <= own) h = left;
          else if (left - own < shortest(dt, t)) h = left <= dt ? left : left / 2;
          if (h !== own) landed.onHostLength(h);
        }
        next = NaN;
        landed.lengths.push(h);
        landed.time.add(h);
        engine.step(state, params, h, rng);
      },
      actions: {
        ...engine.actions,
        setNextStep(_state, _params, _rng, args) {
          next = args![0]!;
        },
      },
    } as AnyEngine,
  };
  return landed;
}

/** What `advance` and `cover` return beside the frame. */
export interface Passed {
  readonly frame: Frame;
  /** All the time asked for since the run began, and all the time covered, s. */
  readonly requested: number;
  readonly achieved: number;
  /** Whether the run got where it was asked to. */
  readonly reached: boolean;
}

export class Clock {
  private readonly asked = new Sum();
  constructor(
    readonly driver: EngineDriver,
    private readonly landed: Landed,
  ) {
    landed.onHostLength = (h) => driver.dispatch('setNextStep', [h]);
  }

  private pass(time: number, exact: boolean): Passed {
    this.asked.add(time);
    const dt = this.driver.timestep;
    let mark = this.landed.time.hi;
    let count = 0;
    let reached = true;
    for (;;) {
      const now = this.landed.time.hi;
      const left = this.asked.minus(this.landed.time);
      if (exact ? !(now + left > now) : left < dt * (1 - 1e-12)) break;
      if (now - mark >= dt) {
        mark = now;
        count = 0;
      }
      if (count++ >= STALL || dt < FLOOR_ULPS * ulp(now)) {
        reached = false;
        break;
      }
      this.landed.left = exact ? left : Infinity;
      this.driver.tick(1, false);
    }
    this.landed.left = Infinity;
    return {
      frame: this.driver.tick(0, false),
      requested: this.asked.hi,
      achieved: this.landed.time.hi,
      reached,
    };
  }

  /** The time totals, for a saved run, and a clock that carries on from them. */
  save(): number[] {
    const { asked } = this;
    const { time } = this.landed;
    return [asked.hi, asked.lo, time.hi, time.lo];
  }
  restore(saved: readonly number[]): void {
    [this.asked.hi, this.asked.lo] = saved as [number, number];
    const { time } = this.landed;
    [, , time.hi, time.lo] = saved as [number, number, number, number];
  }

  /** ADR 0029's `advance`: a step whenever a whole timestep is owed. */
  advance(time: number): Passed {
    return this.pass(time, false);
  }

  /** ADR 0029's `cover`: all the time owed, ending on it. */
  cover(time: number): Passed {
    return this.pass(time, true);
  }
}
