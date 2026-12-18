/**
 * The `simengr` command, run as a Node child process (docs/phase-4-plan.md, step 5): `serve`
 * driven over stdio, `list`, `replay` of records written by the runtime, `sweep` in parallel
 * matching the runtime's `sweep` bit for bit, and `--engine` loading an engine from a file.
 */

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EngineDriver, sweep, sweepToCSV, sweepToJSON, type RunRecord } from '@simengr/runtime';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import { builtInEngines } from './engines.js';
import { readSweepFile } from './sweep.js';
import { serveProcess, simengr } from './test-utils.js';

const dir = mkdtempSync(join(tmpdir(), 'simengr-cli-'));
const fixture = fileURLToPath(new URL('./fixtures/counter.ts', import.meta.url));

/** A run record of Heat Grid with an input, a param and an action changed mid-run. */
function heatGridRecord(seed: number): RunRecord {
  const d = new EngineDriver(builtInEngines['heat-grid']!, { nx: 24 }, seed);
  d.startRecording({ every: 20 });
  d.tick(30, false);
  d.setInputs({ Thot: 400 });
  d.tick(25, false);
  d.setParams({ hconv: 40 });
  d.tick(25, false);
  return d.stopRecording()!;
}

describe('simengr serve', () => {
  it('answers requests over stdio, in order, and exits when stdin ends', async () => {
    const s = serveProcess();
    const hello = await s.request({ id: 'h', op: 'hello', protocol: 1 });
    expect(hello).toMatchObject({ id: 'h', ok: true, result: { protocol: 1 } });

    const opened = await s.request({
      id: 1,
      op: 'open',
      engine: 'thermal-network',
      seed: testSeed(1),
    });
    const run = (opened.result as { run: string }).run;
    await s.request({ id: 2, op: 'record', run, mode: 'start', every: 10 });
    const stepped = await s.request({ id: 3, op: 'step', run, n: 35 });
    expect(stepped).toMatchObject({ ok: true, result: { steps: 35, step: 35 } });
    const { result } = await s.request({ id: 4, op: 'record', run, mode: 'stop' });
    const { record } = result as { record: RunRecord };
    const replayed = await s.request({ id: 5, op: 'replay', record });
    expect(replayed.result).toEqual({ matched: true, compared: 5, difference: null });

    s.write('this is not json');
    const after = await s.request({ id: 6, op: 'close', run });
    expect(after).toEqual({ id: 6, ok: true, result: {} });
    expect(await s.end()).toBe(0);
    // One reply per request, in order; the bad line got a parse error with a null id.
    expect(s.lines.map((l) => (JSON.parse(l) as { id: unknown }).id)).toEqual([
      'h',
      1,
      2,
      3,
      4,
      5,
      null,
      6,
    ]);
  });

  it('gives a run through serve the same numbers as the runtime driver', async () => {
    const seed = testSeed(2);
    const s = serveProcess();
    const opened = await s.request({ id: 1, op: 'open', engine: 'monte-carlo', seed });
    const run = (opened.result as { run: string }).run;
    const reply = await s.request({ id: 2, op: 'step', run, n: 40 });
    await s.end();
    const d = new EngineDriver(builtInEngines['monte-carlo']!, {}, seed);
    expect((reply.result as { obs: unknown }).obs).toEqual(d.tick(40, false).obs);
  });
});

describe('simengr list', () => {
  it('prints the built-in engines, and their descriptions as JSON', () => {
    const text = simengr(['list']);
    expect(text.status).toBe(0);
    expect(
      text.stdout
        .trim()
        .split('\n')
        .map((l) => l.split('\t')[0]),
    ).toEqual(Object.keys(builtInEngines));
    const json = simengr(['list', '--json']);
    const parsed = JSON.parse(json.stdout) as { engines: { id: string; manifest: unknown }[] };
    expect(parsed.engines.map((e) => e.id)).toEqual(Object.keys(builtInEngines));
    expect(parsed.engines.every((e) => e.manifest !== null)).toBe(true);
  });

  it('serves the engines of a module named with --engine, beside the built-in ones', () => {
    const out = simengr(['list', '--engine', fixture]);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('counter\t-\tCounter');
    const run = simengr(
      ['serve', '--engine', fixture],
      [
        '{"id":1,"op":"open","engine":"counter","params":{"rate":2.5}}',
        '{"id":2,"op":"step","run":"r1","n":4}',
      ].join('\n') + '\n',
    );
    const replies = run.stdout
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as { result: unknown });
    expect(replies[1]!.result).toMatchObject({ obs: { n: 10 } });
    expect(simengr(['list', '--engine', 'no-such-package-here']).status).toBe(2);
  });
});

describe('simengr replay', () => {
  it('replays a record bit for bit, and exits 1 at the first difference', () => {
    const record = heatGridRecord(testSeed(3));
    const good = join(dir, 'good.json');
    writeFileSync(good, JSON.stringify(record));
    const ok = simengr(['replay', good]);
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout).toContain('Matched: heat-grid');
    expect(JSON.parse(simengr(['replay', '-', '--json'], JSON.stringify(record)).stdout)).toEqual({
      matched: true,
      compared: record.checkpoints.length,
      difference: null,
    });

    const cp = record.checkpoints[2]!;
    const changed: RunRecord = {
      ...record,
      checkpoints: record.checkpoints.map((c) =>
        c === cp ? { ...c, obs: { ...c.obs, Tmean: 1 } } : c,
      ),
    };
    const bad = join(dir, 'bad.json');
    writeFileSync(bad, JSON.stringify(changed));
    const differs = simengr(['replay', bad]);
    expect(differs.status).toBe(1);
    expect(differs.stdout).toContain(`Differs at step ${cp.step}, observable Tmean: recorded 1`);
  });

  it('refuses a file that is not a run record', () => {
    const r = simengr(['replay', '-'], '{"format":"something-else"}');
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/^simengr: /);
  });
});

describe('simengr sweep', () => {
  const file = {
    engine: 'monte-carlo',
    grid: { kT: [1.5, 2.5, 3.5], h: [0, 0.5] },
    params: { L: 16 },
    seeds: [testSeed(4), testSeed(5)],
    warmup: { steps: 20 },
    until: { steps: 60 },
    observables: ['absM', 'e'],
  };

  it('gives the runtime sweep table, bit for bit, however many workers run it', () => {
    const specFile = join(dir, 'sweep.json');
    writeFileSync(specFile, JSON.stringify(file));
    const { spec } = readSweepFile(file);
    const expected = sweep(builtInEngines['monte-carlo']!, spec);

    const one = simengr(['sweep', specFile, '--jobs', '1']);
    expect(one.status, one.stderr).toBe(0);
    expect(one.stdout).toBe(sweepToJSON(expected) + '\n');
    const four = simengr(['sweep', specFile, '--jobs', '4']);
    expect(four.status, four.stderr).toBe(0);
    expect(four.stdout).toBe(one.stdout);

    const csv = join(dir, 'sweep.csv');
    expect(simengr(['sweep', specFile, '--jobs', '3', '--csv', '--out', csv]).status).toBe(0);
    expect(readFileSync(csv, 'utf8')).toBe(sweepToCSV(expected));
  });

  it('refuses a spec with a predicate, an unknown field or an unknown param', () => {
    const bad = (spec: unknown) => simengr(['sweep', '-'], JSON.stringify(spec));
    expect(bad({ ...file, until: { predicate: 'x' } }).status).toBe(2);
    expect(bad({ ...file, colour: 'blue' }).stderr).toContain('no field "colour"');
    expect(bad({ ...file, grid: { warp: [1] } }).stderr).toContain('no param "warp"');
    expect(bad({ ...file, engine: 'warp-drive' }).stderr).toContain('No engine "warp-drive"');
  });
});

describe('usage', () => {
  it('prints help and the version, and exits 2 on a bad command line', () => {
    expect(simengr(['--help']).stdout).toContain('simengr serve');
    expect(simengr(['--version']).stdout).toMatch(/^\d+\.\d+\.\d+\n$/);
    expect(simengr([]).status).toBe(2);
    expect(simengr(['fly']).status).toBe(2);
    expect(simengr(['list', '--colour']).status).toBe(2);
    expect(simengr(['sweep', 'a.json', '--jobs', '0']).status).toBe(2);
  });
});
