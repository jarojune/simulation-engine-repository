import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { afterEach, describe, expect, it } from 'vitest';
import type { Frame } from './driver.js';
import { walkers } from './fixtures/walkers.js';
import type { FromWorker, ToWorker } from './protocol.js';
import { SimHost, type WorkerLike } from './sim-host.js';
import { ManualScheduler } from './test-utils.js';

/** A worker_threads worker running fixtures/walkers-worker.ts through tsx, as a WorkerLike. */
function threadWorker(): WorkerLike & { readonly thread: Worker } {
  const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx/esm/api')).href;
  const entry = new URL('./fixtures/walkers-worker.ts', import.meta.url).href;
  const thread = new Worker(
    `const { register } = await import(${JSON.stringify(tsx)}); register(); await import(${JSON.stringify(entry)});`,
    { eval: true },
  );
  const w = {
    thread,
    onmessage: null as ((e: { data: FromWorker }) => void) | null,
    onerror: null as ((e: unknown) => void) | null,
    postMessage: (msg: ToWorker) => thread.postMessage(msg),
    terminate: () => void thread.terminate(),
  };
  thread.on('message', (data: FromWorker) => w.onmessage?.({ data }));
  thread.on('error', (e) => w.onerror?.(e));
  return w;
}

const hosts: SimHost[] = [];
afterEach(() => {
  for (const h of hosts.splice(0)) h.destroy();
});

/** The next frame the host delivers. */
const nextFrame = (host: SimHost) =>
  new Promise<Frame>((resolve) => {
    const off = host.subscribe((f) => {
      off();
      resolve(f);
    });
  });

describe('SimHost across threads (P3-D5)', () => {
  it('a worker_threads worker gives exactly the main thread’s frames', async () => {
    const opts = {
      engine: walkers,
      params: { N: 120 },
      seed: 11,
      scheduler: new ManualScheduler(),
    };
    const there = new SimHost({ ...opts, mode: 'worker', createWorker: threadWorker });
    const here = new SimHost({ ...opts, mode: 'main' });
    hosts.push(there, here);
    expect(there.stats.mode).toBe('worker');

    const script: ((h: SimHost) => void)[] = [
      (h) => h.step(50),
      (h) => h.setInputs({ bias: 0.3 }),
      (h) => h.step(80),
      (h) => h.setParams({ D: 0.2 }),
      (h) => h.dispatch('kick', [1.5]),
      (h) => h.step(40),
      (h) => h.setParams({ N: 90 }), // re-initialises
      (h) => h.step(60),
      (h) => h.reset(12),
      (h) => h.step(30),
    ];
    const run = async (h: SimHost) => {
      const frames: Frame[] = [];
      for (const command of script) {
        const next = nextFrame(h);
        command(h);
        frames.push(await next);
      }
      return frames;
    };
    const a = await run(there);
    const b = await run(here);
    const strip = (f: Frame) => ({ ...f, stepMs: 0, snapshot: [...(f.snapshot ?? [])] });
    expect(a.map(strip)).toEqual(b.map(strip));
    expect(a.at(-1)!.epoch).toBe(3);
    expect(there.stats.mode).toBe('worker'); // no silent fall-back to the main thread
  });
});
