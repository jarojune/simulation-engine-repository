/**
 * An engine without any motion, through every kind of host (docs/phase-6-plan.md, step 4; gap G11).
 * Torsional Modes is the first engine marked `steady` (ADR 0031). Its frequencies, critical speeds
 * and response are read from the driver, a worker, a replayed run record and the protocol, which
 * loads the engine by path as `simengr serve --engine` does. Nothing here is written for it.
 */

import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import {
  EngineDriver,
  type Frame,
  type FromWorker,
  SimHost,
  type ToWorker,
  type WorkerLike,
  parseRunRecord,
  replayRun,
} from '@simengr/runtime';
import { torsionalModes } from '@simengr/torsional-modes';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import { loadEngines } from './engines.js';
import { ProtocolServer } from './server.js';

const model = torsionalModes.manifest.modelInput!.examples.find(
  (e) => e.id === 'engine-generator',
)!.model;
const params = { dampingRatio: 0.02 };
const seed = testSeed(1);

/** What a host of a steady engine does (ADR 0031): one step after each change, here of speed. */
function reference(): EngineDriver {
  const d = new EngineDriver(torsionalModes, params, seed, model);
  d.startRecording({ every: 1 });
  d.tick(1);
  d.setInputs({ speed: 72 });
  d.tick(1);
  return d;
}

/** A worker_threads worker running the fixture through tsx, as a WorkerLike. */
function threadWorker(): WorkerLike {
  const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx/esm/api')).href;
  const entry = new URL('./fixtures/torsional-modes-worker.ts', import.meta.url).href;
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

describe('Torsional Modes through every host (gap G11)', () => {
  it('the driver gives every result, before the first step too', () => {
    const before = new EngineDriver(torsionalModes, { ...params, speed: 72 }, seed, model);
    expect(Object.keys(before.results()!)).toEqual(
      torsionalModes.manifest.results!.map((r) => r.key),
    );
    expect(before.results()).toEqual(reference().results());
  });

  it('a run record, through JSON, replays to the same results', () => {
    const d = reference();
    const out = replayRun(torsionalModes, parseRunRecord(JSON.stringify(d.record())));
    expect(out.result.difference).toBeNull();
    expect(out.driver.results()).toEqual(d.results());
  });

  it('the protocol gives the same results, number for number', async () => {
    const url = new URL('../../../engines/torsional-modes/src/torsional-modes.ts', import.meta.url);
    const server = new ProtocolServer(await loadEngines([url.href]));
    const ok = (req: Record<string, unknown>) => {
      const reply = JSON.parse(server.handleLine(JSON.stringify(req))) as {
        ok: boolean;
        result: Record<string, unknown>;
      };
      expect(reply.ok, JSON.stringify(reply)).toBe(true);
      return reply.result;
    };
    const { run } = ok({ op: 'open', engine: 'torsional-modes', params, model, seed });
    ok({ op: 'step', run, n: 1 });
    ok({ op: 'setInputs', run, inputs: { speed: 72 } });
    ok({ op: 'step', run, n: 1 });
    const expected = Object.fromEntries(
      Object.entries(reference().results()!).map(([k, v]) => [k, Array.from(v)]),
    );
    expect(ok({ op: 'results', run }).results).toEqual(expected);
  });

  it('a worker gives the same results through SimHost', async () => {
    const host = new SimHost({
      engine: torsionalModes,
      params,
      model,
      seed,
      mode: 'worker',
      createWorker: threadWorker,
      scheduler: { request: () => 1, cancel: () => {} }, // stepped by hand, never by the clock
    });
    try {
      const after = (command: () => void) =>
        new Promise<Frame>((resolve) => {
          const off = host.subscribe((f) => (off(), resolve(f)));
          command();
        });
      await after(() => host.step(1));
      await after(() => host.setInputs({ speed: 72 }));
      await after(() => host.step(1));
      const results = await host.results();
      expect(host.stats.mode).toBe('worker'); // no silent fall-back to the main thread
      expect(results).toEqual(reference().results());
    } finally {
      host.destroy();
    }
  });
});
