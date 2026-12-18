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
  /** Steps measured. Default 10 000. */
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

export function checkAllocation(engine: AnyEngine, opts: AllocationOptions = {}): string[] {
  const params = clampParams(engine.params, { ...defaultParams(engine.params), ...opts.params });
  const rng = createRng((opts.seed ?? 1) >>> 0);
  const state: unknown = initRun(engine, params, rng, runModel(engine));
  const dt = engine.timestep(params);
  const step = () => engine.step(state, params, dt, rng);
  for (let i = 0; i < (opts.warmup ?? 5000); i++) step();
  const budget = opts.budget ?? 32;
  const out: string[] = [];
  const bytes = bytesPerCall(step, opts.steps ?? 10_000);
  if (bytes > budget)
    out.push(
      `step allocates ${bytes.toFixed(1)} bytes per call on average; the budget is ${budget}`,
    );
  // Per-element results (ADR 0027): read as often as a host draws, so held to the same budget.
  const results = isEngineV2(engine) ? engine.results : undefined;
  if (results) {
    const read = () => void results.call(engine, state);
    for (let i = 0; i < (opts.warmup ?? 5000); i++) read();
    const perRead = bytesPerCall(read, opts.steps ?? 10_000);
    if (perRead > budget)
      out.push(
        `results allocates ${perRead.toFixed(1)} bytes per call on average; the budget is ${budget}`,
      );
  }
  return out;
}
