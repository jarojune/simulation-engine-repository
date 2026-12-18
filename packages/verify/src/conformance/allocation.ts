/**
 * The no-allocation budget for `step` (v1 contract: "hot loop: must not allocate"), and for
 * `results` (ADR 0027). Measured
 * with V8's GC profiler: bytes allocated = heap growth + bytes freed by the collections that
 * ran meanwhile.
 */

import { GCProfiler } from 'node:v8';
import { clampParams, createRng, defaultParams, isEngineV2 } from '@simengr/kernel';
import { type AnyEngine, type Values, initRun, runModel } from './run.js';

export interface AllocationOptions {
  /** Params to measure at (overrides of the defaults). */
  readonly params?: Values;
  readonly seed?: number;
  /** Steps before measuring, so the code is optimised first. Default 5000. */
  readonly warmup?: number;
  /** Steps in each reading. Default 10 000. A reading over the budget is taken again for 1 s. */
  readonly steps?: number;
  /**
   * Allowed bytes per step, on average. Default 32: room for a boxed number or two, but not for
   * an object, an array or a typed-array view per step.
   */
  readonly budget?: number;
}

/** Bytes allocated per call of `fn`, on average over `n` calls. */
export function bytesPerCall(fn: () => void, n: number): number {
  const profiler = new GCProfiler();
  const before = process.memoryUsage().heapUsed;
  profiler.start();
  for (let i = 0; i < n; i++) fn();
  const after = process.memoryUsage().heapUsed;
  let freed = 0;
  for (const gc of profiler.stop()?.statistics ?? [])
    freed += gc.beforeGC.heapStatistics.usedHeapSize - gc.afterGC.heapStatistics.usedHeapSize;
  return (after - before + freed) / n;
}

/** How long to keep measuring a call that reads over the budget, ms. */
const SETTLE_MS = 1000;
/** Readings in a row within the budget that show a call has settled there. */
const SETTLED = 3;

/**
 * Bytes per call once the code has settled, from repeated readings: the first reading if it is
 * within the budget; else the last of three in a row within it; else, when none come in
 * `limitMs`, the median of them all.
 *
 * V8 compiles hot code on another thread, and until that code arrives every intermediate number
 * is boxed: 240 bytes a step for the cooling fixture, which allocates nothing once compiled. A
 * count of warm-up steps cannot wait for it, since thousands of cheap steps take under a
 * millisecond, less than a busy machine may take to compile them.
 *
 * One low reading does not clear a call that read high. A reading now and then misses memory
 * that V8 sweeps outside the collections the profiler reports, and comes out far too low, even
 * negative. Hence three in a row, each no further than the budget from zero on either side.
 */
export function settledReading(read: () => number, budget: number, limitMs = SETTLE_MS): number {
  const start = performance.now();
  const readings = [read()];
  if (readings[0]! <= budget) return readings[0]!;
  let within = 0;
  while (readings.length <= SETTLED || performance.now() - start < limitMs) {
    const bytes = read();
    readings.push(bytes);
    within = Math.abs(bytes) <= budget ? within + 1 : 0;
    if (within === SETTLED) return bytes;
  }
  readings.sort((x, y) => x - y);
  return readings[readings.length >> 1]!;
}

export function checkAllocation(engine: AnyEngine, opts: AllocationOptions = {}): string[] {
  const params = clampParams(engine.params, { ...defaultParams(engine.params), ...opts.params });
  const rng = createRng((opts.seed ?? 1) >>> 0);
  const state: unknown = initRun(engine, params, rng, runModel(engine));
  const dt = engine.timestep(params);
  const step = () => engine.step(state, params, dt, rng);
  for (let i = 0; i < (opts.warmup ?? 5000); i++) step();
  const budget = opts.budget ?? 32;
  const out: string[] = [];
  const bytes = settledReading(() => bytesPerCall(step, opts.steps ?? 10_000), budget);
  if (bytes > budget)
    out.push(
      `step allocates ${bytes.toFixed(1)} bytes per call on average; the budget is ${budget}`,
    );
  // Per-element results (ADR 0027): read as often as a host draws, so held to the same budget.
  const results = isEngineV2(engine) ? engine.results : undefined;
  if (results) {
    const read = () => void results.call(engine, state);
    for (let i = 0; i < (opts.warmup ?? 5000); i++) read();
    const perRead = settledReading(() => bytesPerCall(read, opts.steps ?? 10_000), budget);
    if (perRead > budget)
      out.push(
        `results allocates ${perRead.toFixed(1)} bytes per call on average; the budget is ${budget}`,
      );
  }
  return out;
}
