// Structured models in the runtime (ADR 0027): the driver, saved runs, run records, replay,
// SimHost's worker messages and sweeps, on the tanks fixture.

import { checkManifest, type JsonValue } from '@simengr/kernel';
import { describe, expect, it } from 'vitest';
import { type AnyEngine, EngineDriver, createDriver } from './driver.js';
import { tanks, tanksManifest } from './fixtures/tanks.js';
import { walkers } from './fixtures/walkers.js';
import { createWorkerEndpoint, type FromWorker } from './protocol.js';
import { replay } from './replay.js';
import { checkRunRecord, parseRunRecord } from './run-record.js';
import { SimHost } from './sim-host.js';
import { sweep } from './sweep.js';
import { InProcessWorker, ManualScheduler } from './test-utils.js';

const three = tanksManifest.modelInput!.examples[1]!.model;
const custom = {
  tanks: [
    { id: 'x', level: 4 },
    { id: 'y', level: 8 },
  ],
};

describe('a driver with a model', () => {
  it('the fixture is consistent', () => expect(checkManifest(tanks)).toEqual([]));

  it('starts from the first example, or the model given, checked and frozen', () => {
    const d = new EngineDriver(tanks);
    expect(d.model).toEqual(tanksManifest.modelInput!.examples[0]!.model);
    const e = createDriver(tanks, { model: custom });
    expect(e.model).toEqual(custom);
    expect(e.model).not.toBe(custom);
    expect(Object.isFrozen(e.model)).toBe(true);
    expect(e.results()).toEqual({ levels: Float64Array.of(4, 8) });
    expect(() => createDriver(tanks, { model: { tanks: [] } })).toThrow(
      'tanks: the model does not match its schema: /tanks: fewer than 1 items',
    );
  });

  it('refuses a model for an engine that takes none', () => {
    expect(() => new EngineDriver(walkers, {}, 1, { tanks: [] })).toThrow(
      'walkers takes no model, but one was given',
    );
  });

  it('results are copies, so they keep the moment they were taken', () => {
    const d = createDriver(tanks, { model: custom });
    const before = d.results()!;
    d.tick(10);
    expect(before.levels).toEqual(Float64Array.of(4, 8));
    expect(d.results()!.levels[0]).toBeLessThan(4);
  });

  it('saves the model with the run, and a restore takes it on', () => {
    const a = createDriver(tanks, { model: three, seed: 3 });
    a.setInputs({ inflow: 0.2 });
    a.tick(17);
    const saved = a.save();
    expect(saved.model).toEqual(three);
    const b = new EngineDriver(tanks);
    b.restore(saved);
    expect(b.model).toEqual(three);
    expect(b.tick(5).obs).toEqual(a.tick(5).obs);
    expect(b.results()).toEqual(a.results());
    expect(() => b.restore({ ...saved, model: custom })).toThrow(
      'tanks: saved state has 3 tanks, but the model has 2',
    );
  });

  it('records the model when it is not the default, and replays it', () => {
    const d = createDriver(tanks, { model: custom });
    d.startRecording({ every: 5 });
    d.tick(3);
    d.setInputs({ inflow: 0.5 });
    d.tick(9);
    const record = d.record();
    expect(record.model).toEqual(custom);
    expect(checkRunRecord(JSON.parse(JSON.stringify(record)))).toEqual([]);
    expect(replay(tanks, parseRunRecord(JSON.stringify(record))).matched).toBe(true);
    // A record without the model replays on the default, so it differs.
    const { model: _, ...without } = record;
    expect(replay(tanks, without).matched).toBe(false);

    const plain = new EngineDriver(tanks);
    plain.startRecording();
    plain.tick(2);
    expect('model' in plain.record()).toBe(false);
  });

  it('a record whose model is not JSON, or breaks the schema, is refused', () => {
    const d = createDriver(tanks, { model: custom });
    d.startRecording();
    d.tick(2);
    const record = d.record();
    expect(checkRunRecord({ ...record, model: { x: Number.NaN } })).toEqual([
      'model is not plain JSON',
    ]);
    expect(() => replay(tanks, { ...record, model: { tanks: 'none' } })).toThrow(
      'tanks: the model does not match its schema: /tanks: string where array belongs',
    );
  });
});

describe('the worker endpoint and sweeps', () => {
  it('a worker starts with the model and reports it after a replay', () => {
    const out: FromWorker[] = [];
    const handle = createWorkerEndpoint({ tanks }, (m) => out.push(m));
    handle({ type: 'init', engine: 'tanks', params: {}, seed: 1, model: custom });
    handle({ type: 'save', id: 1 });
    const saved = out.find((m) => m.type === 'saved');
    expect(saved && saved.type === 'saved' && saved.saved.model).toEqual(custom);

    const d = createDriver(tanks, { model: three });
    d.startRecording();
    d.tick(4);
    handle({ type: 'replay', id: 2, record: d.record() });
    const replayed = out.find((m) => m.type === 'replayed');
    expect(replayed && replayed.type === 'replayed' && replayed.model).toEqual(three);
  });

  it('a worker refuses a model that breaks the schema', () => {
    const out: FromWorker[] = [];
    const handle = createWorkerEndpoint({ tanks }, (m) => out.push(m));
    handle({ type: 'init', engine: 'tanks', params: {}, seed: 1, model: { tanks: [{}] } });
    expect(out[0]).toMatchObject({ type: 'error', fatal: true });
  });

  it('a sweep runs every row on its model', () => {
    const spec = { grid: { rate: [0.1, 0.5] }, seeds: [1], until: { steps: 10 }, model: custom };
    const table = sweep(tanks, spec);
    const one = sweep(tanks, { ...spec, model: undefined });
    expect(table.rows[0]!.final.total).not.toEqual(one.rows[0]!.final.total);
    expect(() => sweep(tanks, { ...spec, model: { tanks: [] } })).toThrow(/fewer than 1 items/);
  });
});

describe('SimHost.results (ADR 0027)', () => {
  const modes = ['worker', 'main'] as const;

  function start(engine: AnyEngine, mode: 'worker' | 'main', model?: JsonValue) {
    let worker = null as InProcessWorker | null;
    const host = new SimHost({
      engine,
      mode,
      scheduler: new ManualScheduler(),
      createWorker: () => (worker = new InProcessWorker({ [engine.id]: engine })),
      ...(model === undefined ? {} : { model }),
    });
    return { host, worker };
  }

  it.for(modes)('gives what the driver gives, after the commands before it (%s)', async (mode) => {
    const { host, worker } = start(tanks, mode, custom);
    const driver = createDriver(tanks, { model: custom });
    host.setInputs({ inflow: 0.2 });
    worker?.deliver();
    driver.setInputs({ inflow: 0.2 });
    const before = host.results();
    host.step(10);
    const after = host.results();
    worker?.deliver();
    expect(await before).toEqual(driver.results());
    driver.tick(10);
    expect(await after).toEqual(driver.results());
    expect((await before)!.levels).not.toEqual((await after)!.levels);
    expect(host.stats.mode).toBe(mode);

    // The arrays are the caller's own: writing to them leaves the run alone.
    (await after)!.levels!.fill(0);
    const again = host.results();
    worker?.deliver();
    expect(await again).toEqual(driver.results());
    host.destroy();
  });

  it.for(modes)('gives null for an engine without results (%s)', async (mode) => {
    const { host, worker } = start(walkers, mode);
    const asked = host.results();
    worker?.deliver();
    expect(await asked).toBeNull();
    host.destroy();
  });

  it.for(modes)(
    'rejects with the error an engine throws, and the run carries on (%s)',
    async (mode) => {
      const broken: AnyEngine = Object.assign({}, tanks, {
        results: () => {
          throw new Error('no levels today');
        },
      });
      const { host, worker } = start(broken, mode);
      const asked = host.results();
      worker?.deliver();
      await expect(asked).rejects.toThrow('no levels today');
      host.step(3);
      worker?.deliver();
      expect(host.lastFrame!.steps).toBe(3);
      host.destroy();
    },
  );

  it('is answered on the main thread if the worker fails first, and rejects once destroyed', async () => {
    const { host, worker } = start(tanks, 'worker', custom);
    const asked = host.results();
    worker!.onerror!(new Error('worker crashed'));
    expect(host.stats.mode).toBe('main');
    expect(await asked).toEqual({ levels: Float64Array.of(4, 8) });
    host.destroy();
    await expect(host.results()).rejects.toThrow('destroyed');
  });
});
