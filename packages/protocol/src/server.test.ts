/**
 * The protocol server in process (docs/protocol.md): every operation, its errors, and that a
 * run driven through it gives the same numbers, bit for bit, as the runtime's driver.
 */

import { isEngineV2 } from '@simengr/kernel';
import { EngineDriver, type RunRecord } from '@simengr/runtime';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import { builtInEngines } from './engines.js';
import { PROTOCOL_VERSION, ProtocolServer, encodeSnapshot, toWire } from './server.js';

type Json = Record<string, unknown>;

/** A server, and `call`, which sends a request through JSON and returns the parsed reply. */
function setup() {
  const server = new ProtocolServer(builtInEngines, { name: 'test', version: '1.2.3' });
  let id = 0;
  const call = (req: Json): Json =>
    JSON.parse(server.handleLine(JSON.stringify({ id: ++id, ...req }))) as Json;
  const ok = (req: Json): Json => {
    const reply = call(req);
    expect(reply.ok, JSON.stringify(reply.error)).toBe(true);
    return reply.result as Json;
  };
  const error = (req: Json): string => {
    const reply = call(req);
    expect(reply.ok).toBe(false);
    return (reply.error as { code: string }).code;
  };
  return { server, call, ok, error };
}

/** What the wire makes of a value: the same JSON a client reads. */
const wire = (value: unknown): unknown => JSON.parse(toWire(value));

describe('the wire format', () => {
  it('writes −0, NaN and the infinities as strings, and every other number exactly', () => {
    expect(toWire({ a: -0, b: NaN, c: Infinity, d: -Infinity, e: 0.1 + 0.2, f: [1e-310] })).toBe(
      '{"a":"-0","b":"NaN","c":"Infinity","d":"-Infinity","e":0.30000000000000004,"f":[1e-310]}',
    );
  });

  it('encodes a snapshot as little-endian float32 in base64', () => {
    const data = Float32Array.of(1, -2.5, NaN, 3.4028234663852886e38);
    const bytes = Buffer.from(encodeSnapshot(data), 'base64');
    expect(bytes.length).toBe(16);
    expect(bytes.readFloatLE(4)).toBe(-2.5);
    expect(bytes.readFloatLE(12)).toBe(data[3]);
  });
});

describe('hello, list and errors', () => {
  it('says which protocol, server and engines it has', () => {
    const { ok } = setup();
    const hello = ok({ op: 'hello', protocol: 1 });
    expect(hello.protocol).toBe(PROTOCOL_VERSION);
    expect(hello.server).toEqual({ name: 'test', version: '1.2.3' });
    expect((hello.engines as Json[]).map((e) => e.id)).toEqual(Object.keys(builtInEngines));
  });

  it('lists every engine with its params and manifest, or one engine', () => {
    const { ok } = setup();
    const all = ok({ op: 'list' }).engines as Json[];
    expect(all).toHaveLength(Object.keys(builtInEngines).length);
    for (const e of all) {
      const engine = builtInEngines[e.id as string]!;
      expect(e.version).toBe(isEngineV2(engine) ? engine.manifest.version : null);
      expect(e.params).toEqual(wire(engine.params));
      expect(e.manifest).toEqual(wire(isEngineV2(engine) ? engine.manifest : null));
    }
    const one = ok({ op: 'list', engine: 'heat-grid' }).engines as Json[];
    expect(one.map((e) => e.id)).toEqual(['heat-grid']);
  });

  it('answers each kind of bad request with its error code, echoing the id', () => {
    const { server, call, error } = setup();
    expect(JSON.parse(server.handleLine('{not json'))).toMatchObject({
      id: null,
      ok: false,
      error: { code: 'parse-error' },
    });
    expect(JSON.parse(server.handleLine('[1,2]'))).toMatchObject({
      error: { code: 'bad-request' },
    });
    expect(JSON.parse(server.handleLine('{"id":"x"}'))).toMatchObject({
      id: 'x',
      error: { code: 'bad-request' },
    });
    expect(error({ op: 'hello', protocol: 2 })).toBe('protocol-version');
    expect(error({ op: 'fly' })).toBe('unknown-op');
    expect(error({ op: 'open', engine: 'warp-drive' })).toBe('unknown-engine');
    expect(error({ op: 'step', run: 'r9', n: 1 })).toBe('unknown-run');
    expect(error({ op: 'open', engine: 'heat-grid', params: { nope: 1 } })).toBe('bad-request');
    expect(error({ op: 'open', engine: 'heat-grid', preset: 'nope' })).toBe('bad-request');
    const run = (call({ op: 'open', engine: 'heat-grid' }).result as Json).run;
    expect(error({ op: 'step', run, n: -1 })).toBe('bad-request');
    expect(error({ op: 'step', run, n: 1.5 })).toBe('bad-request');
    expect(error({ op: 'advance', run, time: 'soon' })).toBe('bad-request');
    expect(error({ op: 'setParams', run, params: { nope: 1 } })).toBe('bad-request');
    expect(error({ op: 'setInputs', run, inputs: { nope: 1 } })).toBe('failed');
    expect(error({ op: 'action', run, name: 'explode' })).toBe('failed');
    expect(error({ op: 'record', run, mode: 'take' })).toBe('failed');
    expect(error({ op: 'record', run, mode: 'pause' })).toBe('bad-request');
    // A failed request leaves the server serving.
    expect(call({ op: 'observe', run }).ok).toBe(true);
  });
});

describe('a run through the protocol', () => {
  it('gives the same numbers as the runtime driver, bit for bit', () => {
    const { ok } = setup();
    const seed = testSeed(1);
    const opened = ok({
      op: 'open',
      engine: 'piston-lab',
      preset: 'insulated',
      seed,
      params: { N: 80 },
    });
    const engine = builtInEngines['piston-lab']!;
    const driver = new EngineDriver(engine, { N: 80 }, seed);
    // `open` observes the fresh state, so the first step already has an interval to measure.
    expect(opened.obs).toEqual(wire(driver.tick(0, false).obs));
    expect(opened.params).toEqual(wire(driver.params));
    expect(opened.timestep).toBe(driver.timestep);

    const run = opened.run;
    expect(ok({ op: 'step', run, n: 25 })).toEqual(
      wire({ steps: 25, step: 25, ...pick(driver.tick(25, false)) }),
    );
    ok({ op: 'setInputs', run, inputs: { u: 50 } });
    driver.setInputs({ u: 50 });
    ok({ op: 'action', run, name: Object.keys(engine.actions!)[0] });
    driver.dispatch(Object.keys(engine.actions!)[0]!);
    const t = driver.timestep * 7.5;
    expect(ok({ op: 'advance', run, time: t })).toEqual(
      wire({ steps: 7, step: 32, ...pick(driver.advance(t)) }),
    );
    expect(ok({ op: 'setParams', run, params: { T: 400 } }).reinitialised).toBe(
      driver.setParams({ T: 400 }),
    );
    ok({ op: 'reset', run, seed: seed + 1 });
    driver.reset(seed + 1);
    expect(ok({ op: 'step', run, n: 10 }).obs).toEqual(wire(driver.tick(10, false).obs));
    expect(ok({ op: 'observe', run }).obs).toEqual(wire(driver.tick(0, false).obs));

    const snap = ok({ op: 'snapshot', run });
    const expected = driver.tick(0, true).snapshot!;
    expect(snap.length).toBe(expected.length);
    expect(snap.data).toBe(encodeSnapshot(expected));
    const stepped = ok({ op: 'step', run, n: 1, snapshot: true });
    expect((stepped.snapshot as Json).data).toBe(encodeSnapshot(driver.tick(1, true).snapshot!));

    ok({ op: 'close', run });
    expect(setup().error({ op: 'close', run })).toBe('unknown-run');
  });

  it('saves a run and restores it into another, which carries on bit for bit', () => {
    const { ok, server } = setup();
    const seed = testSeed(2);
    const a = ok({ op: 'open', engine: 'quanta-exchange', seed }).run;
    ok({ op: 'step', run: a, n: 300 });
    const { saved } = ok({ op: 'save', run: a });
    const straight = ok({ op: 'step', run: a, n: 300 }).obs;

    const b = ok({ op: 'open', engine: 'quanta-exchange', seed: seed + 7 }).run;
    // The saved run goes through JSON, as a client would send it back.
    ok({ op: 'restore', run: b, saved: JSON.parse(JSON.stringify(saved)) });
    expect(ok({ op: 'step', run: b, n: 300 }).obs).toEqual(straight);
    expect(server.openRuns).toBe(2);
  });

  it('records a run and replays the record, and finds a changed checkpoint', () => {
    const { ok } = setup();
    const run = ok({
      op: 'open',
      engine: 'monte-carlo',
      preset: 'near-critical',
      seed: testSeed(3),
    }).run;
    ok({ op: 'record', run, mode: 'start', every: 10 });
    ok({ op: 'step', run, n: 25 });
    ok({ op: 'setParams', run, params: { kT: 2.0 } });
    ok({ op: 'step', run, n: 20 });
    const { record } = ok({ op: 'record', run, mode: 'stop' }) as { record: RunRecord };
    expect(record.steps).toBe(45);
    expect(record.checkpoints.map((c) => c.step)).toEqual([0, 10, 20, 30, 40, 45]);

    const replayed = ok({ op: 'replay', record });
    expect(replayed).toEqual({ matched: true, compared: 6, difference: null });

    const obs = { ...record.checkpoints[3]!.obs, e: 123 };
    const changed = {
      ...record,
      checkpoints: record.checkpoints.map((c, i) => (i === 3 ? { ...c, obs } : c)),
    };
    const bad = ok({ op: 'replay', record: changed });
    expect(bad.matched).toBe(false);
    expect(bad.difference).toMatchObject({ step: 30, key: 'e', recorded: 123 });
  });

  it('records and replays the first preset of every engine', () => {
    const { ok } = setup();
    for (const engine of Object.values(builtInEngines)) {
      if (!isEngineV2(engine)) continue;
      const preset = engine.manifest.presets![0]!;
      const run = ok({ op: 'open', engine: engine.id, preset: preset.id, seed: testSeed(4) }).run;
      ok({ op: 'record', run, mode: 'start', every: 5 });
      ok({ op: 'step', run, n: 12 });
      const { record } = ok({ op: 'record', run, mode: 'take' });
      expect(ok({ op: 'replay', record }).matched, `${engine.id}/${preset.id}`).toBe(true);
    }
  });
});

/** The parts of a frame the protocol returns. */
function pick(frame: ReturnType<EngineDriver['tick']>) {
  return { obs: frame.obs, measured: frame.measured, diagnostics: frame.diagnostics };
}
