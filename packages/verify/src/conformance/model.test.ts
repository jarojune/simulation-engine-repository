// The conformance checks for engines with a structured model, per-element results and a
// solver ledger (ADR 0027, ADR 0028), against the line fixture and broken copies of it.

import { checkManifest, createRng } from '@simengr/kernel';
import type { JsonValue } from '@simengr/kernel';
import { describe, expect, it } from 'vitest';
import { checkAllocation } from './allocation.js';
import {
  checkDeterminism,
  checkIdempotentInputs,
  checkLedgers,
  checkModels,
  checkParams,
  checkResults,
  checkSaveRestore,
} from './checks.js';
import { type LineModel, line, lineManifest } from './fixtures/line.js';
import { checkGolden, recordGolden } from './golden.js';
import { type AnyEngineV2, type RunCase, simulate } from './run.js';
import { sampleModel } from './sample.js';
import { conformance, defaultCases } from './suite.js';
import { checkWorkerDeterminism } from './worker-check.js';

type Line = typeof line;
type State = ReturnType<Line['init']>;

const broken = (
  change: Partial<Omit<Line, 'manifest'>> & { manifest?: Partial<Line['manifest']> },
) => ({ ...line, ...change, manifest: { ...lineManifest, ...change.manifest } }) as AnyEngineV2;

const cases: RunCase[] = [
  ...defaultCases(line as AnyEngineV2).map((c) => ({ ...c, steps: 40, every: 10 })),
  {
    name: 'inputs and a param change',
    params: { tol: 1e-9 },
    steps: 40,
    every: 10,
    model: lineManifest.modelInput!.examples[1]!.model,
    events: [
      { at: 0, inputs: { Hup: 20 } },
      { at: 10, params: { gOut: 3 } },
      { at: 20, inputs: { Hup: 5 } },
    ],
  },
];
const random = { seed: 3, runs: 8, steps: 20 };

/** Random lines of 1 to 8 junctions. */
const lines = (rng: { next(): number }): JsonValue => ({
  junctions: Array.from({ length: 1 + Math.floor(rng.next() * 8) }, (_, i) => ({
    id: `j${i}`,
    demand: rng.next(),
    g: 0.1 + 9.9 * rng.next(),
  })),
});

conformance(line as AnyEngineV2, {
  module: { url: new URL('./fixtures/line.ts', import.meta.url).href, export: 'line' },
  models: lines,
  runs: 8,
  steps: 20,
});

describe('a correct engine with a model passes', () => {
  it('the manifest', () => expect(checkManifest(line)).toEqual([]));
  it('determinism, here and in a worker', async () => {
    expect(checkDeterminism(line as AnyEngineV2, cases, 1)).toEqual([]);
    expect(
      await checkWorkerDeterminism(
        line as AnyEngineV2,
        { url: new URL('./fixtures/line.ts', import.meta.url).href, export: 'line' },
        cases,
        1,
      ),
    ).toEqual([]);
  });
  it('models and results', () => {
    expect(checkModels(line as AnyEngineV2, 10, 1)).toEqual([]);
    expect(checkResults(line as AnyEngineV2, cases, 1)).toEqual([]);
  });
  it('random runs with random models', () => {
    const opts = { ...random, models: lines };
    expect(checkParams(line as AnyEngineV2, opts)).toEqual([]);
    expect(checkIdempotentInputs(line as AnyEngineV2, opts)).toEqual([]);
    expect(checkLedgers(line as AnyEngineV2, opts)).toEqual([]);
    expect(checkSaveRestore(line as AnyEngineV2, cases, opts)).toEqual([]);
  });
  it('allocation, in step and in results', () =>
    expect(checkAllocation(line as AnyEngineV2)).toEqual([]));
});

describe('runs with a model', () => {
  it('start from the first example, or the case’s model, frozen', () => {
    let seen: unknown;
    simulate(line as AnyEngineV2, { name: 'x', params: {}, steps: 1, every: 1 }, 1, (p) => {
      seen = p.model;
    });
    expect(seen).toEqual(lineManifest.modelInput!.examples[0]!.model);
    expect(Object.isFrozen(seen)).toBe(true);
  });

  it('refuse a model that breaks the schema before init', () => {
    let called = false;
    const spy = broken({
      init(...args) {
        called = true;
        return line.init(...args);
      },
    });
    expect(() =>
      simulate(
        spy,
        { name: 'x', params: {}, steps: 1, every: 1, model: { junctions: [{ id: 'a' }] } },
        1,
        () => {},
      ),
    ).toThrow('line: the model does not match its schema: /junctions/0: "demand" is missing');
    expect(called).toBe(false);
  });

  it('default cases run each preset at its model, then each example no preset names', () => {
    const got = defaultCases(line as AnyEngineV2).map((c) => [c.name, c.model]);
    const ex = lineManifest.modelInput!.examples;
    expect(got).toEqual([
      ['preset short', ex[0]!.model],
      ['preset long', ex[1]!.model],
      ['example model one', ex[2]!.model],
    ]);
  });

  it('random models come from the examples, or from a generator when one is given', () => {
    const rng = createRng(5);
    const examples = lineManifest.modelInput!.examples.map((e) => e.model);
    const drawn = Array.from({ length: 20 }, () => sampleModel(line as AnyEngineV2, rng, lines));
    expect(drawn.some((m) => examples.includes(m!))).toBe(true);
    expect(drawn.some((m) => !examples.includes(m!))).toBe(true);
  });

  it('golden traces hash the results and keep the model', () => {
    const golden = recordGolden(line as AnyEngineV2, cases.slice(-1), {
      seeds: [1],
      source: 'test',
    });
    expect(golden.traces[0]!.model).toEqual(cases.at(-1)!.model);
    expect(golden.traces[0]!.checkpoints[0]!.results).toMatch(/^[0-9a-f]{64}$/);
    expect(checkGolden(line as AnyEngineV2, golden)).toEqual([]);
    const off = broken({
      results: (s: State) => {
        s.heads[0] = s.heads[0]! + 1e-9;
        return s.out;
      },
    });
    // Moving a result moves its hash; this engine's results() also changes the run.
    expect(checkGolden(off, golden)).toEqual([
      'line: inputs and a param change · seed 1: first differs at step 10',
    ]);
  });
});

describe('each check fails an engine with a model that breaks its rule', () => {
  it('results: a new array every call, the wrong length, not finite, undeclared', () => {
    const fresh = broken({
      results: (s: State) => ({ heads: Float64Array.from(s.heads), flows: s.flows }),
    });
    expect(checkResults(fresh, cases.slice(0, 1), 1)).toEqual([
      'results() returns a new record or new arrays on each call: it allocates (first at "preset short", step 10)',
      'results() returns other arrays as the run goes on: they should be sized in init and kept (first at "preset short", step 20)',
    ]);
    const short = new Float64Array(1);
    const odd = { heads: short, flows: Float64Array.of(Number.NaN, 0), extra: short };
    expect(checkResults(broken({ results: () => odd }), cases.slice(0, 1), 1)).toEqual([
      'result "heads" has 1 numbers, but the model\'s /junctions has 2 elements (first at "preset short", step 10)',
      'result "flows"[0] is NaN (first at "preset short", step 10)',
      'results() returns "extra", which is not declared (first at "preset short", step 10)',
    ]);
  });

  it('results: a call that changes the run', () => {
    const meddles = broken({
      results: (s: State) => {
        s.Hup += 1;
        return s.out;
      },
    });
    expect(checkResults(meddles, cases.slice(0, 1), 1)[0]).toMatch(
      /^calling results\(\) changes the run: observable "inflow" is [\d.]+ against [\d.]+ without \(first at "preset short", step 20\)$/,
    );
  });

  it('allocation: results that allocate', () => {
    const fresh = broken({
      results: (s: State) => ({ heads: Float64Array.from(s.heads), flows: s.flows }),
    });
    expect(checkAllocation(fresh, { warmup: 200, steps: 2000 })).toEqual([
      expect.stringMatching(
        /^results allocates [\d.]+ bytes per call on average; the budget is 32$/,
      ),
    ]);
  });

  it('save and restore: a restore that ignores the model', () => {
    const two = broken({
      restore: (data: Float64Array, p: Parameters<NonNullable<Line['restore']>>[1]) =>
        line.restore!(data, p, lineManifest.modelInput!.examples[0]!.model as unknown as LineModel),
    });
    const problems = checkSaveRestore(two, cases.slice(1), { ...random, runs: 0 });
    expect(problems.slice(0, 1)).toEqual([
      expect.stringMatching(
        /^restore throws on what save returned: line: saved state has 5 junctions, but the model has 2/,
      ),
    ]);
  });

  it('ledgers: a solve that stops short of its tolerance', () => {
    const sloppy = broken({
      step: (s: State, p, dt) => line.step(s, { ...p, tol: p.tol * 1e3 }, dt, createRng(1)),
    });
    expect(checkLedgers(sloppy, random)[0]).toMatch(
      /^ledger "flow-balance" does not close: \|imbalance\| reached .* times its bound/,
    );
  });
});
