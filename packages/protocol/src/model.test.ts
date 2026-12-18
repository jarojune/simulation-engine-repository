/**
 * Structured models through the protocol (ADR 0027): `open` with a model or an example, a model
 * refused with each problem named, `results`, save and restore, replay, and sweep files.
 */

import { describe, expect, it } from 'vitest';
import { builtInEngines } from './engines.js';
import { tanks } from './fixtures/tanks.js';
import { ProtocolServer } from './server.js';
import { readSweepFile } from './sweep.js';

type Json = Record<string, unknown>;
const custom = {
  tanks: [
    { id: 'x', level: 4 },
    { id: 'y', level: 8 },
  ],
};

function setup() {
  const server = new ProtocolServer({ ...builtInEngines, tanks });
  const call = (req: Json): Json => JSON.parse(server.handleLine(JSON.stringify(req))) as Json;
  const ok = (req: Json): Json => {
    const reply = call(req);
    expect(reply.ok, JSON.stringify(reply.error)).toBe(true);
    return reply.result as Json;
  };
  return { call, ok };
}

describe('models through the protocol', () => {
  it('open takes a model or an example, and reports the model', () => {
    const { ok } = setup();
    const a = ok({ op: 'open', engine: 'tanks', model: custom });
    expect(a.model).toEqual(custom);
    expect(ok({ op: 'results', run: a.run })).toEqual({ step: 0, results: { levels: [4, 8] } });
    const b = ok({ op: 'open', engine: 'tanks', example: 'three' });
    expect((ok({ op: 'results', run: b.run }).results as Json).levels).toEqual([1, 2, 3]);
    const c = ok({ op: 'open', engine: 'tanks' });
    expect(c.model).toEqual(tanks.manifest.modelInput!.examples[0]!.model);
    expect('model' in ok({ op: 'open', engine: 'heat-grid' })).toBe(false);
  });

  it('refuses a model that breaks the schema, an unknown example, and both at once', () => {
    const { call } = setup();
    expect(call({ op: 'open', engine: 'tanks', model: { tanks: [{ id: 1 }] } }).error).toEqual({
      code: 'bad-request',
      message:
        'tanks: the model does not match its schema: /tanks/0: "level" is missing; /tanks/0/id: number where string belongs',
    });
    expect(call({ op: 'open', engine: 'tanks', example: 'nine' }).error).toEqual({
      code: 'bad-request',
      message: 'Engine "tanks" has no example model "nine"',
    });
    expect(
      (call({ op: 'open', engine: 'tanks', example: 'three', model: custom }).error as Json).code,
    ).toBe('bad-request');
    expect(call({ op: 'open', engine: 'heat-grid', model: custom }).error).toEqual({
      code: 'bad-request',
      message: 'heat-grid takes no model, but one was given',
    });
    const run = (call({ op: 'open', engine: 'heat-grid' }).result as Json).run;
    expect((call({ op: 'results', run }).error as Json).code).toBe('failed');
  });

  it('save carries the model, and restore and replay take it on', () => {
    const { ok } = setup();
    const a = ok({ op: 'open', engine: 'tanks', model: custom, seed: 2 });
    ok({ op: 'record', run: a.run, mode: 'start', every: 5 });
    ok({ op: 'step', run: a.run, n: 6 });
    ok({ op: 'setInputs', run: a.run, inputs: { inflow: 0.5 } });
    ok({ op: 'step', run: a.run, n: 6 });
    const { saved } = ok({ op: 'save', run: a.run }) as { saved: Json };
    expect(saved.model).toEqual(custom);
    const b = ok({ op: 'open', engine: 'tanks' });
    ok({ op: 'restore', run: b.run, saved });
    expect(ok({ op: 'results', run: b.run }).results).toEqual(
      ok({ op: 'results', run: a.run }).results,
    );
    const { record } = ok({ op: 'record', run: a.run, mode: 'stop' }) as { record: Json };
    expect(record.model).toEqual(custom);
    expect(ok({ op: 'replay', record }).matched).toBe(true);
  });

  it('a sweep file may give the model', () => {
    const file = { engine: 'tanks', seeds: [1], until: { steps: 3 }, model: custom };
    expect(readSweepFile(file).spec.model).toEqual(custom);
  });
});
