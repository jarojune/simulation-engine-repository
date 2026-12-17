/**
 * Run records of every preset of every engine (docs/phase-4-plan.md, step 3): each run changes
 * an input, a param and runs every action mid-run, then resets. Recorded on the main thread and
 * in a worker_threads worker, the two records must be identical, and each must replay bit for
 * bit in Node, through JSON.
 */

import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { clampParams, isEngineV2 } from '@simengr/kernel';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import type { AnyEngine } from './driver.js';
import { engines } from './fixtures/engines.js';
import type { FromWorker, ToWorker } from './protocol.js';
import { replay } from './replay.js';
import { parseRunRecord } from './run-record.js';
import { SimHost, type WorkerLike } from './sim-host.js';
import { ManualScheduler } from './test-utils.js';

/** A worker_threads worker running fixtures/engines-worker.ts through tsx, as a WorkerLike. */
function threadWorker(): WorkerLike {
  const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx/esm/api')).href;
  const entry = new URL('./fixtures/engines-worker.ts', import.meta.url).href;
  const thread = new Worker(
    `const { register } = await import(${JSON.stringify(tsx)}); register(); await import(${JSON.stringify(entry)});`,
    { eval: true },
  );
  const w: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage: (msg: ToWorker) => thread.postMessage(msg),
    terminate: () => void thread.terminate(),
  };
  thread.on('message', (data: FromWorker) => w.onmessage?.({ data }));
  thread.on('error', (e) => w.onerror?.(e));
  return w;
}

type Command = (h: SimHost) => void;

/**
 * The script for one preset: steps, then an input, a param and every action mid-run, then a
 * reset. The input moves to the middle of its range, and a non-integer param the preset does
 * not set moves a quarter of the way to its minimum, so each is a real change.
 */
function script(engine: AnyEngine, preset: Record<string, number>, seed: number): Command[] {
  const params = clampParams(engine.params, preset);
  const out: Command[] = [(h) => h.step(40)];
  const input = isEngineV2(engine) && engine.applyInputs ? engine.manifest.inputs?.[0] : undefined;
  if (input) {
    const value = (input.min + input.max) / 2;
    out.push(
      (h) => h.setInputs({ [input.key]: value }),
      (h) => h.step(30),
    );
  }
  const spec = Object.values(engine.params).find(
    (s) => !s.integer && !(s.key in preset) && s.min < params[s.key]!,
  );
  if (spec) {
    const value = params[spec.key]! - 0.25 * (params[spec.key]! - spec.min);
    out.push(
      (h) => h.setParams({ [spec.key]: value }),
      (h) => h.step(30),
    );
  }
  for (const name of Object.keys(engine.actions ?? {}))
    out.push(
      (h) => h.dispatch(name, [3, 3, 2]),
      (h) => h.step(15),
    );
  out.push(
    (h) => h.reset((seed + 1) >>> 0),
    (h) => h.step(20),
  );
  return out;
}

async function recordRun(
  engine: AnyEngine,
  params: Record<string, number>,
  seed: number,
  mode: 'worker' | 'main',
) {
  const host = new SimHost({
    engine,
    params,
    seed,
    mode,
    scheduler: new ManualScheduler(),
    ...(mode === 'worker' && { createWorker: threadWorker }),
  });
  try {
    host.startRecording({ every: 25 });
    for (const command of script(engine, params, seed)) {
      command(host);
      // A round trip: the worker has answered every command sent before it, so no steps are
      // held back by a tick in flight, and the next command lands after them, as on the main
      // thread.
      await host.record();
    }
    expect(host.stats.mode).toBe(mode); // no silent fall-back to the main thread
    return await host.record();
  } finally {
    host.destroy();
  }
}

const cases = Object.values(engines).flatMap((engine, e) =>
  (isEngineV2(engine) ? (engine.manifest.presets ?? []) : []).map((preset, p) => ({
    name: `${engine.id} ${preset.id}`,
    engine,
    params: preset.params,
    n: 100 * e + p,
  })),
);

describe('run records of every preset of every engine (P4-D2)', () => {
  it('covers all six engines', () => {
    expect(new Set(cases.map((c) => c.engine.id)).size).toBe(6);
  });

  it.for(cases)(
    '$name: records the same in a worker thread as on the main thread, and replays bit for bit',
    async ({ engine, params, n }) => {
      const seed = testSeed(n);
      const here = await recordRun(engine, params, seed, 'main');
      const there = await recordRun(engine, params, seed, 'worker');
      expect(there).toEqual(here);
      expect(here.events.length).toBeGreaterThan(1);
      const out = replay(engine, parseRunRecord(JSON.stringify(here)));
      expect(out.difference).toBeNull();
      expect(out.compared).toBe(here.checkpoints.length);
    },
  );
});
