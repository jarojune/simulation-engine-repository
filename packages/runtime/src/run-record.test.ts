import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { EngineDriver } from './driver.js';
import { walkers } from './fixtures/walkers.js';
import { replay } from './replay.js';
import {
  type RunRecord,
  checkRunRecord,
  decodeNumber,
  encodeNumber,
  parseRunRecord,
} from './run-record.js';
import { SimHost } from './sim-host.js';
import { InProcessWorker, ManualScheduler } from './test-utils.js';

const schema: object = JSON.parse(
  readFileSync(new URL('../schema/run-record.schema.json', import.meta.url), 'utf8'),
);
const validate = new Ajv2020({ allErrors: true, strict: true }).compile(schema);

/** A driver with a recording that has a change of each kind, some at one step. */
function scripted(every = 50): EngineDriver {
  const d = new EngineDriver(walkers, { N: 40 }, 7);
  d.setInputs({ bias: 0.2 }); // before recording starts: the record's first event
  d.startRecording({ every });
  d.tick(120);
  d.setParams({ D: 0.5 }); // changed in place
  d.dispatch('kick', [0.75]);
  d.tick(30);
  d.setInputs({ bias: -0.3 });
  d.advance(0.255); // 25 steps, 0.005 s carried over
  d.advance(0.255); // 26 steps
  d.setParams({ N: 30 }); // re-initialises
  d.tick(49);
  d.reset(9);
  d.tick(51);
  return d;
}

/** Through JSON and back, as a record travels. */
const roundTrip = (r: RunRecord) => parseRunRecord(JSON.stringify(r));

describe('run record numbers', () => {
  it('survive JSON, including -0, NaN, infinities and the extremes of a double', () => {
    const xs = [
      0,
      -0,
      NaN,
      Infinity,
      -Infinity,
      0.1,
      1 / 3,
      -2.5e-308,
      5e-324,
      1.7976931348623157e308,
    ];
    const back = (JSON.parse(JSON.stringify(xs.map(encodeNumber))) as never[]).map(decodeNumber);
    back.forEach((x, i) => expect(Object.is(x, xs[i])).toBe(true));
  });

  it('refuse what encodeNumber never writes', () => {
    expect(() => decodeNumber('nan' as never)).toThrow();
    expect(() => decodeNumber(null as never)).toThrow();
  });
});

describe('recording a run (P4-D2)', () => {
  it('logs each change at the step where it took effect, in order', () => {
    const r = scripted().record();
    expect(r).toMatchObject({
      format: 'simengr-run/1',
      engine: 'walkers',
      version: walkers.manifest.version,
      contract: '2',
      seed: 7,
      params: { N: 40, L: 10, D: 1 },
      every: 50,
      steps: 301,
    });
    expect(r.start).toBeUndefined();
    expect(r.events).toEqual([
      { step: 0, type: 'inputs', inputs: { D: 1, bias: 0.2 } },
      { step: 120, type: 'params', params: { D: 0.5 } },
      { step: 120, type: 'action', name: 'kick', args: [0.75] },
      { step: 150, type: 'inputs', inputs: { bias: -0.3 } },
      { step: 201, type: 'params', params: { N: 30 } },
      { step: 250, type: 'reset', seed: 9 },
    ]);
    expect(r.checkpoints.map((c) => c.step)).toEqual([0, 50, 100, 150, 200, 250, 300, 301]);
    expect(checkRunRecord(r)).toEqual([]);
    expect(validate(roundTrip(r)), JSON.stringify(validate.errors)).toBe(true);
  });

  it('takes a checkpoint after every event at its step', () => {
    const d = new EngineDriver(walkers, { N: 40 }, 3);
    d.startRecording({ every: 10 });
    d.tick(10);
    d.dispatch('kick', [2]);
    const after = d.tick(0, false).obs;
    d.tick(5);
    const c = d.record().checkpoints.find((x) => x.step === 10)!;
    expect(c.obs.xMean).toBe(after.xMean);
  });

  it('changes no number of the run', () => {
    const plain = new EngineDriver(walkers, { N: 40 }, 7);
    const rec = new EngineDriver(walkers, { N: 40 }, 7);
    rec.startRecording({ every: 3 });
    const strip = (f: ReturnType<EngineDriver['tick']>) => ({ ...f, stepMs: 0 });
    for (let i = 0; i < 5; i++)
      expect(strip(rec.tick(17, true))).toEqual(strip(plain.tick(17, true)));
  });

  it('starts from a saved state when the run is under way', () => {
    const d = new EngineDriver(walkers, { N: 40 }, 7);
    d.tick(33);
    d.setInputs({ bias: 0.1 });
    d.startRecording({ every: 20 });
    d.tick(40);
    const r = d.record();
    expect(r.start).toBeDefined();
    expect(r.start!.inputs).toEqual({ D: 1, bias: 0.1 });
    expect(r.events).toEqual([]);
    expect(replay(walkers, roundTrip(r)).matched).toBe(true);
    expect(validate(r)).toBe(true);
  });

  it('carries on after record(), and stops on stopRecording()', () => {
    const d = scripted();
    const first = d.record();
    d.dispatch('kick', [1]);
    d.tick(10);
    const second = d.stopRecording()!;
    expect(second.steps).toBe(first.steps + 10);
    expect(second.events.slice(0, first.events.length)).toEqual(first.events);
    expect(d.recordingRun).toBe(false);
    expect(() => d.record()).toThrow(/no recording/);
    expect(replay(walkers, first).matched).toBe(true);
    expect(replay(walkers, second).matched).toBe(true);
  });

  it('refuses a restore while recording', () => {
    const d = new EngineDriver(walkers, {}, 1);
    const saved = d.save();
    d.startRecording();
    expect(() => d.restore(saved)).toThrow(/recording/);
  });
});

describe('replaying a run record (P4-D2)', () => {
  it('reproduces every checkpoint bit for bit, through JSON', () => {
    const r = roundTrip(scripted(7).record());
    const out = replay(walkers, r);
    expect(out.difference).toBeNull();
    expect(out.matched).toBe(true);
    expect(out.compared).toBe(r.checkpoints.length);
    expect(out.record).toEqual(r);
  });

  it('does not depend on how the run split its time', () => {
    const a = new EngineDriver(walkers, {}, 5);
    const b = new EngineDriver(walkers, {}, 5);
    a.startRecording({ every: 10 });
    b.startRecording({ every: 10 });
    for (let i = 0; i < 30; i++) a.advance(0.037); // 111 steps in uneven ticks
    b.tick(111);
    expect(a.record()).toEqual(b.record());
  });

  it('reports the first observable that differs', () => {
    const r = scripted().record();
    const bad = structuredClone(r) as unknown as {
      checkpoints: { step: number; obs: Record<string, unknown> }[];
    };
    bad.checkpoints[3]!.obs.x2 = 1;
    bad.checkpoints[5]!.obs.xMean = 2;
    const out = replay(walkers, bad as unknown as RunRecord);
    expect(out.matched).toBe(false);
    expect(out.compared).toBe(4);
    expect(out.difference).toEqual({
      step: 150,
      key: 'x2',
      recorded: 1,
      replayed: r.checkpoints[3]!.obs.x2,
    });
  });

  it('tells -0 from 0', () => {
    const r = structuredClone(scripted().record()) as unknown as {
      checkpoints: { obs: Record<string, unknown> }[];
    };
    r.checkpoints[0]!.obs.hits = '-0';
    expect(replay(walkers, r as unknown as RunRecord).difference).toMatchObject({
      step: 0,
      key: 'hits',
      recorded: '-0',
      replayed: 0,
    });
  });

  it('reports a checkpoint missing from either side', () => {
    const r = scripted().record();
    const out = replay(walkers, { ...r, checkpoints: r.checkpoints.filter((c) => c.step !== 100) });
    expect(out.difference).toEqual({
      step: 100,
      key: null,
      recorded: undefined,
      replayed: undefined,
    });
  });

  it('refuses a record of another engine or version, or one badly formed', () => {
    const r = scripted().record();
    expect(() => replay(walkers, { ...r, engine: 'heat-grid' })).toThrow(/heat-grid/);
    expect(() => replay(walkers, { ...r, version: '9.9.9' })).toThrow(/9\.9\.9/);
    expect(() => replay(walkers, { ...r, steps: 10 })).toThrow(/after the run/);
  });
});

describe('checkRunRecord and the JSON Schema', () => {
  const good = scripted().record();
  const cases: [string, unknown, RegExp][] = [
    ['not an object', [], /JSON object/],
    ['another format', { ...good, format: 'simengr-run/2' }, /format/],
    ['a negative seed', { ...good, seed: -1 }, /seed/],
    ['a NaN as a number', { ...good, params: { N: NaN } }, /params\.N/],
    ['every 0', { ...good, every: 0 }, /every/],
    ['an unknown event', { ...good, events: [{ step: 0, type: 'jump' }] }, /type/],
    [
      'an action without args',
      { ...good, events: [{ step: 0, type: 'action', name: 'kick' }] },
      /args/,
    ],
    ['start without state', { ...good, start: { inputs: null, rng: [] } }, /start\.state/],
  ];
  it.for(cases)('both refuse %s', ([, value, problem]) => {
    expect(checkRunRecord(value).join('; ')).toMatch(problem);
    expect(validate(value)).toBe(false);
  });

  it('checkRunRecord also checks the order of events and checkpoints', () => {
    const events = [...good.events].reverse();
    expect(checkRunRecord({ ...good, events }).join('; ')).toMatch(/before the event before it/);
    const checkpoints = [...good.checkpoints].reverse();
    expect(checkRunRecord({ ...good, checkpoints }).join('; ')).toMatch(/not after the one before/);
  });
});

describe('SimHost records (P4-D2)', () => {
  const script: ((h: SimHost) => void)[] = [
    (h) => h.startRecording({ every: 25 }),
    (h) => h.step(60),
    (h) => h.setInputs({ bias: 0.3 }),
    (h) => h.step(80),
    (h) => h.setParams({ D: 0.2 }),
    (h) => h.dispatch('kick', [1.5]),
    (h) => h.step(40),
    (h) => h.setParams({ N: 90 }),
    (h) => h.step(60),
    (h) => h.reset(12),
    (h) => h.step(30),
  ];

  /** Run the script, delivering the worker's messages after each command. */
  async function run(mode: 'worker' | 'main') {
    let worker = null as InProcessWorker | null;
    const host = new SimHost({
      engine: walkers,
      params: { N: 120 },
      seed: 11,
      mode,
      scheduler: new ManualScheduler(),
      createWorker: () => (worker = new InProcessWorker({ walkers })),
    });
    for (const command of script) {
      command(host);
      worker?.deliver();
    }
    const pending = host.record();
    worker?.deliver();
    return { host, record: await pending, deliver: () => worker?.deliver() };
  }

  it('a run in the worker records the same as one on the main thread, and replays', async () => {
    const there = await run('worker');
    const here = await run('main');
    expect(there.host.stats.mode).toBe('worker');
    expect(there.record).toEqual(here.record);
    expect(there.record.steps).toBe(270);
    expect(replay(walkers, roundTrip(there.record)).matched).toBe(true);
  });

  it('saves and restores through the host, in the worker and on the main thread', async () => {
    for (const mode of ['worker', 'main'] as const) {
      const { host, deliver } = await run(mode);
      host.stopRecording();
      const saving = host.save();
      deliver();
      const saved = await saving;
      host.step(20);
      deliver();
      const ahead = host.lastFrame!.obs;
      host.step(5);
      host.restore(saved);
      expect(host.params.N).toBe(90);
      expect(host.seed).toBe(12);
      host.step(20);
      deliver();
      deliver(); // the 20 steps were held back while the 5 were in flight
      expect(host.lastFrame!.obs).toEqual(ahead);
      host.startRecording();
      expect(() => host.restore(saved)).toThrow(/recording/);
      host.destroy();
    }
  });

  it('rejects record() without a recording, in the worker too', async () => {
    for (const mode of ['worker', 'main'] as const) {
      let worker = null as InProcessWorker | null;
      const host = new SimHost({
        engine: walkers,
        mode,
        scheduler: new ManualScheduler(),
        createWorker: () => (worker = new InProcessWorker({ walkers })),
      });
      const pending = host.record();
      worker?.deliver();
      await expect(pending).rejects.toThrow(/no recording/);
      host.destroy();
    }
  });

  it('keeps recording on the main thread after the worker fails', async () => {
    let worker = null as InProcessWorker | null;
    const host = new SimHost({
      engine: walkers,
      seed: 4,
      mode: 'worker',
      scheduler: new ManualScheduler(),
      createWorker: () => (worker = new InProcessWorker({ walkers })),
    });
    host.setInputs({ bias: 0.1 });
    host.startRecording({ every: 10 });
    host.step(30);
    const pending = host.record(); // never answered by the worker
    worker!.onerror!(new Error('worker crashed'));
    expect(host.stats.mode).toBe('main');
    const r = await pending;
    expect(r.steps).toBe(0);
    expect(r.events).toEqual([{ step: 0, type: 'inputs', inputs: { D: 1, bias: 0.1 } }]);
    host.step(25);
    const later = await host.record();
    expect(later.steps).toBe(25);
    expect(replay(walkers, later).matched).toBe(true);
    host.destroy();
  });
  it('replays a record through the host and carries on from its end, in the worker and on the main thread', async () => {
    // The run straight through: the recorded run, then 40 more steps.
    const straight = scripted(20);
    const record = roundTrip(straight.record());
    straight.tick(40);
    const expected = straight.record();
    for (const mode of ['worker', 'main'] as const) {
      let worker = null as InProcessWorker | null;
      const host = new SimHost({
        engine: walkers,
        params: { N: 5 },
        seed: 1,
        mode,
        scheduler: new ManualScheduler(),
        createWorker: () => (worker = new InProcessWorker({ walkers })),
      });
      host.setInputs({ bias: 0.4 }); // dropped by the replay, which starts afresh
      host.step(10);
      const replaying = host.replay(record);
      worker?.deliver();
      const result = await replaying;
      expect(result.matched, mode).toBe(true);
      expect(result.compared).toBe(record.checkpoints.length);
      expect(host.stats.mode).toBe(mode);
      expect(host.params).toEqual(straight.params);
      expect(host.inputs).toEqual(straight.inputs);
      expect(host.seed).toBe(9);
      host.step(40);
      worker?.deliver();
      worker?.deliver(); // the 40 steps were held back while the replay's refresh was in flight
      const taking = host.record();
      worker?.deliver();
      expect(await taking, mode).toEqual(expected);
      host.destroy();
    }
  });

  it('rejects a replay of another engine or a malformed record, and the run carries on', async () => {
    const record = scripted().record();
    for (const mode of ['worker', 'main'] as const) {
      let worker = null as InProcessWorker | null;
      const host = new SimHost({
        engine: walkers,
        mode,
        scheduler: new ManualScheduler(),
        createWorker: () => (worker = new InProcessWorker({ walkers })),
      });
      host.startRecording({ every: 5 });
      host.step(12);
      const other = host.replay({ ...record, engine: 'other' });
      const broken = host.replay({ ...record, every: 0 });
      worker?.deliver();
      await expect(other).rejects.toThrow(/engine "other"/);
      await expect(broken).rejects.toThrow(/every/);
      const taking = host.record();
      worker?.deliver();
      expect((await taking).steps, mode).toBe(12);
      host.destroy();
    }
  });
});
