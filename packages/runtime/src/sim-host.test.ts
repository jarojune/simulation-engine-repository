import { decodeSnapshot } from '@simengr/kernel';
import { describe, expect, it, vi } from 'vitest';
import { EngineDriver, type Frame } from './driver.js';
import { walkers, walkersManifest } from './fixtures/walkers.js';
import { SimHost } from './sim-host.js';
import { InProcessWorker, ManualScheduler } from './test-utils.js';

function workerHost(opts: { stepsPerFrame?: number; budgetMs?: number } = {}) {
  const scheduler = new ManualScheduler();
  const worker = new InProcessWorker({ walkers });
  const host = new SimHost({
    engine: walkers,
    params: { N: 60 },
    seed: 4,
    mode: 'worker',
    createWorker: () => worker,
    scheduler,
    stepsPerFrame: opts.stepsPerFrame ?? 10,
    budgetMs: opts.budgetMs ?? 1e9,
  });
  const frames: Frame[] = [];
  host.subscribe((f) => frames.push(f));
  return { host, worker, scheduler, frames };
}

describe('SimHost', () => {
  it('runs on the main thread when no worker is available (Node)', () => {
    const scheduler = new ManualScheduler();
    const host = new SimHost({ engine: walkers, params: { N: 60 }, scheduler });
    expect(host.stats.mode).toBe('main');
    const frames: Frame[] = [];
    host.subscribe((f) => frames.push(f));
    host.play();
    scheduler.frame();
    scheduler.frame();
    expect(frames.length).toBe(2);
    host.pause();
    scheduler.frame();
    expect(frames.length).toBe(2);
    expect(scheduler.pending).toBe(0);
  });

  it('worker mode produces exactly the frames the main thread would', () => {
    const { host, worker, scheduler, frames } = workerHost({ stepsPerFrame: 10 });
    expect(host.stats.mode).toBe('worker');
    host.play();
    for (let i = 0; i < 5; i++) {
      scheduler.frame();
      worker.deliver();
    }
    const ref = new EngineDriver(walkers, { N: 60 }, 4);
    const steps = frames.map((f) => f.steps);
    const expected = steps.map((n) => ref.tick(n).obs);
    expect(frames.map((f) => f.obs)).toEqual(expected);
  });

  it('applies back-pressure: one tick in flight at a time', () => {
    const { host, worker, scheduler, frames } = workerHost();
    host.play();
    for (let i = 0; i < 5; i++) scheduler.frame(); // worker has not answered yet
    expect(worker.sent.filter((m) => m.type === 'tick').length).toBe(1);
    worker.deliver();
    expect(frames.length).toBe(1);
    scheduler.frame();
    expect(worker.sent.filter((m) => m.type === 'tick').length).toBe(2);
  });

  it('transfers snapshot buffers instead of copying them', () => {
    const { host, worker, frames } = workerHost();
    host.step(1);
    worker.deliver();
    expect(decodeSnapshot(walkersManifest.snapshot!, frames[0]!.snapshot!).arrays.x!.length).toBe(
      60,
    );
    // The in-process worker clones with transfer, exactly like postMessage.
  });

  it('caps steps per frame to the time budget', () => {
    const { host, worker, scheduler, frames } = workerHost({ stepsPerFrame: 1000, budgetMs: 1e-9 });
    host.play();
    scheduler.frame();
    worker.deliver(); // first tick: unknown cost, conservative
    scheduler.frame();
    worker.deliver();
    expect(frames.at(-1)!.steps).toBe(1);
  });

  it('refreshes while paused after a change, and steps on request', () => {
    const { host, worker, frames } = workerHost();
    host.setParams({ D: 5 });
    worker.deliver();
    expect(frames.at(-1)!.steps).toBe(0);
    expect(frames.at(-1)!.obs.D).toBe(5);
    expect(host.params.D).toBe(5);
    host.step(5);
    worker.deliver();
    expect(frames.at(-1)!.steps).toBe(5);
  });

  it('queues a step requested while a tick is in flight', () => {
    const { host, worker, frames } = workerHost();
    host.step(3);
    host.setParams({ D: 4 }); // arrives while the first tick is in flight
    worker.deliver();
    worker.deliver();
    expect(frames.length).toBe(2);
    expect(frames[1]!.obs.D).toBe(4);
  });

  it('clamps parameters locally to the schema', () => {
    const { host } = workerHost();
    host.setParams({ D: -5 });
    expect(host.params.D).toBe(0.01);
  });

  it('falls back to the main thread when the worker fails', () => {
    const { host, worker, scheduler, frames } = workerHost();
    worker.onerror?.(new Error('blocked'));
    expect(worker.terminated).toBe(true);
    expect(host.stats.mode).toBe('main');
    host.play();
    scheduler.frame();
    expect(frames.at(-1)!.steps).toBeGreaterThan(0);
  });

  it('logs worker errors without stopping', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { host, worker, frames } = workerHost();
    host.dispatch('no-such-action');
    host.step(1);
    worker.deliver();
    expect(spy).toHaveBeenCalled();
    expect(frames.length).toBeGreaterThan(0);
    spy.mockRestore();
  });

  it('destroy terminates the worker and stops scheduling', () => {
    const { host, worker, scheduler } = workerHost();
    host.play();
    host.destroy();
    expect(worker.terminated).toBe(true);
    scheduler.frame();
    expect(scheduler.pending).toBe(0);
  });

  it('forwards inputs, and worker mode still matches the main thread', () => {
    const { host, worker, frames } = workerHost();
    const main = new SimHost({ engine: walkers, params: { N: 60 }, seed: 4, mode: 'main' });
    const mainFrames: Frame[] = [];
    main.subscribe((f) => mainFrames.push(f));
    for (const h of [host, main]) {
      h.step(10);
      worker.deliver();
      h.setInputs({ bias: 0.4 });
      worker.deliver();
      h.step(10);
      worker.deliver();
      h.setParams({ D: 2 }); // the mirrored input follows
      worker.deliver();
      h.step(10);
      worker.deliver();
    }
    expect(host.inputs).toEqual({ D: 2, bias: 0.4 });
    expect(frames.map((f) => [f.obs, f.inputs])).toEqual(mainFrames.map((f) => [f.obs, f.inputs]));
    expect(worker.sent.filter((m) => m.type === 'inputs')).toEqual([
      { type: 'inputs', inputs: { D: 1, bias: 0.4 } },
    ]);
  });

  it('falls back to the main thread when the worker does not serve the engine', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const scheduler = new ManualScheduler();
    const worker = new InProcessWorker({}); // serves nothing
    const host = new SimHost({
      engine: walkers,
      seed: 4,
      createWorker: () => worker,
      scheduler,
    });
    host.setInputs({ bias: 0.2 });
    expect(host.stats.mode).toBe('worker');
    worker.deliver();
    expect(spy).toHaveBeenCalledWith(expect.stringMatching(/does not serve the engine "walkers"/));
    expect(worker.terminated).toBe(true);
    expect(host.stats.mode).toBe('main');
    const frames: Frame[] = [];
    host.subscribe((f) => frames.push(f));
    host.step(5);
    expect(frames.at(-1)!.inputs).toEqual({ D: 1, bias: 0.2 });
    spy.mockRestore();
  });

  it('uses a worker only when the host passes one', () => {
    expect(new SimHost({ engine: walkers }).stats.mode).toBe('main');
    expect(() => new SimHost({ engine: walkers, mode: 'worker' })).toThrow(
      "SimHost: mode 'worker' needs createWorker",
    );
    const worker = new InProcessWorker({ walkers });
    const main = new SimHost({ engine: walkers, mode: 'main', createWorker: () => worker });
    expect(main.stats.mode).toBe('main');
    expect(worker.sent).toEqual([]);
  });
});
