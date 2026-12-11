/**
 * The no-allocation budget for `step` (v1 contract: "hot loop: must not allocate"). Measured
 * with V8's GC profiler: bytes allocated = heap growth + bytes freed by the collections that
 * ran meanwhile.
 */

import { GCProfiler } from 'node:v8';
import { clampParams, createRng, defaultParams } from '@simengr/kernel';
import type { AnyEngine, Values } from './run.js';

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
  const state: unknown = engine.init(params, rng);
  const dt = engine.timestep(params);
  const step = () => engine.step(state, params, dt, rng);
  for (let i = 0; i < (opts.warmup ?? 5000); i++) step();
  const budget = opts.budget ?? 32;
  const bytes = bytesPerCall(step, opts.steps ?? 10_000);
  return bytes > budget
    ? [`step allocates ${bytes.toFixed(1)} bytes per call on average; the budget is ${budget}`]
    : [];
}
