/**
 * Results that are not in time, through every kind of host (docs/phase-6-plan.md, step 3: the
 * go/no-go for gap G11). Beam's static deflection, natural frequencies and mode shapes are read
 * from the driver, a worker, a replayed run record and the protocol. Everything here is what a
 * host does with any engine; nothing is written for Beam.
 */

import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { beam } from '@simengr/beam';
import { decodeSnapshot } from '@simengr/kernel';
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
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import { builtInEngines } from './engines.js';
import { ProtocolServer } from './server.js';

const params = { supports: 1, loadPosition: 0.5, elements: 12 };
const loads = { pointLoad: 80, uniformLoad: -30 };
const seed = testSeed(1);

/** The run every host makes: 50 steps, a change of loads, 50 more. */
function reference(): EngineDriver {
  const d = new EngineDriver(beam, params, seed);
  d.startRecording({ every: 10 });
  d.tick(50);
  d.setInputs(loads);
  d.tick(50);
  return d;
}

/** A worker_threads worker running fixtures/beam-worker.ts through tsx, as a WorkerLike. */
function threadWorker(): WorkerLike {
  const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx/esm/api')).href;
  const entry = new URL('./fixtures/beam-worker.ts', import.meta.url).href;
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

describe('Beam through every host (gap G11)', () => {
  it('the driver gives the static deflection, the frequencies and the mode shapes', () => {
    const r = reference().results()!;
    expect(Object.keys(r)).toEqual(beam.manifest.results!.map((s) => s.key));
    expect(r.frequencies!.length).toBe(6);
    expect(r.modeShapes!.length).toBe(6 * r.positions!.length);
    expect(r.staticDeflections!.some((w) => w > 0)).toBe(true);
  });

  it('they are there before the first step', () => {
    const d = new EngineDriver(beam, params, seed);
    expect(d.results()!.frequencies).toEqual(reference().results()!.frequencies);
  });

  it('a run record, through JSON, replays to the same results', () => {
    const d = reference();
    const out = replayRun(beam, parseRunRecord(JSON.stringify(d.record())));
    expect(out.result.difference).toBeNull();
    expect(out.driver.results()).toEqual(d.results());
  });

  it('the protocol gives the same results, number for number', () => {
    const server = new ProtocolServer(builtInEngines);
    const ok = (req: Record<string, unknown>) => {
      const reply = JSON.parse(server.handleLine(JSON.stringify(req))) as {
        ok: boolean;
        result: Record<string, unknown>;
      };
      expect(reply.ok, JSON.stringify(reply)).toBe(true);
      return reply.result;
    };
    const { run } = ok({ op: 'open', engine: 'beam', params, seed });
    ok({ op: 'step', run, n: 50 });
    ok({ op: 'setInputs', run, inputs: loads });
    ok({ op: 'step', run, n: 50 });
    const expected = Object.fromEntries(
      Object.entries(reference().results()!).map(([k, v]) => [k, Array.from(v)]),
    );
    expect(ok({ op: 'results', run }).results).toEqual(expected);
  });

  it('a worker’s frames carry them in the snapshot, in float32, and its saved run in full', async () => {
    const host = new SimHost({
      engine: beam,
      params,
      seed,
      mode: 'worker',
      createWorker: threadWorker,
      scheduler: { request: () => 1, cancel: () => {} }, // stepped by hand, never by the clock
    });
    try {
      // One command at a time, each answered by its frame before the next is sent.
      const after = (command: () => void) =>
        new Promise<Frame>((resolve) => {
          const off = host.subscribe((f) => (off(), resolve(f)));
          command();
        });
      await after(() => host.step(50));
      await after(() => host.setInputs(loads));
      const frame = await after(() => host.step(50));
      const saved = await host.save();
      expect(host.stats.mode).toBe('worker'); // no silent fall-back to the main thread

      const expected = reference().results()!;
      const { arrays } = decodeSnapshot(beam.manifest.snapshot!, frame.snapshot!);
      expect(arrays.frequencies).toEqual(Float32Array.from(expected.frequencies!));
      const fields = beam.manifest.snapshot!.arrays!.find((a) => a.key === 'beam')!.fields!;
      const column = (key: string) =>
        arrays.beam!.filter((_, i) => i % fields.length === fields.indexOf(key));
      expect(column('deflection')).toEqual(Float32Array.from(expected.deflections!));
      expect(column('staticDeflection')).toEqual(Float32Array.from(expected.staticDeflections!));
      const nodes = expected.positions!.length;
      expect(column('mode2')).toEqual(
        Float32Array.from(expected.modeShapes!.subarray(nodes, 2 * nodes)),
      );

      // SimHost has no call for `results`. A host that needs them in double precision saves the
      // run and restores it beside itself.
      const here = new EngineDriver(beam);
      here.restore(saved);
      expect(here.results()).toEqual(expected);
    } finally {
      host.destroy();
    }
  });
});
