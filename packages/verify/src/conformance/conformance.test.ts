import { createRng } from '@simengr/kernel';
import { describe, expect, it } from 'vitest';
import { checkAllocation } from './allocation.js';
import {
  checkDeterminism,
  checkInputs,
  checkLedgers,
  checkObservables,
  checkParams,
  checkSnapshots,
} from './checks.js';
import { claim } from './claim.js';
import { cooling, coolingManifest, coolingParams } from './fixtures/cooling.js';
import { checkGolden, recordGolden } from './golden.js';
import type { AnyEngineV2, RunCase } from './run.js';
import { sampleInputs, sampleParams } from './sample.js';
import { DEFAULT_CASE, conformance, defaultCases } from './suite.js';
import { MODEL_CARD_SECTIONS, checkModelCard, claimIdsIn } from './model-card.js';
import { buildVerification } from './verification.js';
import { checkWorkerDeterminism } from './worker-check.js';

type Cooling = typeof cooling;
type State = ReturnType<Cooling['init']>;

/** The cooling engine with some members replaced. */
const broken = (
  change: Partial<Omit<Cooling, 'manifest'>> & { manifest?: Partial<Cooling['manifest']> },
) =>
  ({ ...cooling, ...change, manifest: { ...coolingManifest, ...change.manifest } }) as AnyEngineV2;

const cases: RunCase[] = [
  { name: 'defaults', params: {}, steps: 300, every: 50 },
  {
    name: 'heater, changes and inputs',
    params: { T0: 500, hA: 3 },
    steps: 300,
    every: 50,
    events: [
      { at: 50, action: 'heat', args: [2000] },
      { at: 100, params: { Tamb: 350 } },
      { at: 150, inputs: { Tamb: 280 } },
      { at: 200, params: { C: 500 } },
    ],
  },
];
const random = { seed: 7, runs: 10, steps: 100 };
const fixture = (name: string) => ({ url: new URL(`./fixtures/${name}.ts`, import.meta.url).href });

describe('conformance checks pass a correct engine', () => {
  it('determinism', () => expect(checkDeterminism(cooling, cases, 1)).toEqual([]));
  it('determinism in a worker', async () => {
    const module = { ...fixture('cooling'), export: 'cooling' };
    expect(await checkWorkerDeterminism(cooling, module, cases, 1)).toEqual([]);
  });
  it('allocation', () => expect(checkAllocation(cooling)).toEqual([]));
  it('observables', () => expect(checkObservables(cooling, cases, 1)).toEqual([]));
  it('snapshots', () => expect(checkSnapshots(cooling, cases, 1)).toEqual([]));
  it('params', () => expect(checkParams(cooling, random)).toEqual([]));
  it('inputs', () => expect(checkInputs(cooling, random)).toEqual([]));
  it('ledgers', () => expect(checkLedgers(cooling, random)).toEqual([]));
  it('golden traces', () => {
    const golden = recordGolden(cooling, cases, { seeds: [1, 2], source: 'test' });
    expect(golden.traces).toHaveLength(4);
    expect(checkGolden(cooling, golden)).toEqual([]);
  });
});

describe('each check fails an engine that breaks its rule', () => {
  let hidden = 0;
  it('determinism: unseeded randomness, and state kept outside the state', () => {
    const random = broken({
      // eslint-disable-next-line no-restricted-properties -- an engine that breaks determinism on purpose
      step: (s, p, dt, r) => (cooling.step(s, p, dt, r), (s.T += Math.random() * 1e-9)),
    });
    expect(checkDeterminism(random, cases, 1)[0]).toMatch(
      /case "defaults", seed 1: a second run first differs at step 50/,
    );
    const leaky = broken({
      step: (s, p, dt, r) => (cooling.step(s, p, dt, r), (s.T += 1e-12 * hidden++)),
    });
    expect(checkDeterminism(leaky, cases, 1)).toHaveLength(2);
  });

  it('determinism in a worker: an engine that runs differently there', async () => {
    const module = { ...fixture('thread-dependent'), export: 'threadDependent' };
    const problems = await checkWorkerDeterminism(cooling, module, cases, 1);
    expect(problems).toEqual([
      'case "defaults", seed 1: the worker\'s run first differs at step 50',
      'case "heater, changes and inputs", seed 1: the worker\'s run first differs at step 50',
    ]);
  });

  it('allocation: a step that makes an array', () => {
    const allocating = broken({
      step: (s, p, dt, r) => {
        (s as State & { scratch?: Float64Array }).scratch = new Float64Array(4);
        cooling.step(s, p, dt, r);
      },
    });
    expect(checkAllocation(allocating)[0]).toMatch(
      /^step allocates \d+\.\d bytes per call on average; the budget is 32$/,
    );
  });

  it('observables: missing, undeclared, not finite, and from measure', () => {
    const missing = broken({
      observe: (s, p) => ({ ...cooling.observe(s, p), S: undefined as unknown as number }),
    });
    expect(checkObservables(missing, cases, 1)).toEqual([
      'observe() returns undefined for "S" (first at "defaults", step 50)',
    ]);
    const lacks = broken({
      observe: (s, p) => {
        const { S: _, ...rest } = cooling.observe(s, p);
        return rest as ReturnType<Cooling['observe']>;
      },
    });
    expect(checkObservables(lacks, cases, 1)).toEqual([
      'observe() lacks the declared observable "S" (first at "defaults", step 50)',
    ]);
    const extra = broken({ observe: (s, p) => ({ ...cooling.observe(s, p), Tsq: s.T * s.T }) });
    expect(checkObservables(extra, cases, 1)).toEqual([
      'observe() returns "Tsq", which is not declared (first at "defaults", step 50)',
    ]);
    const nan = broken({
      observe: (s, p) => ({ ...cooling.observe(s, p), T: Number.NaN }),
    });
    expect(checkObservables(nan, cases, 1)).toEqual([
      'observe() returns NaN for "T" (first at "defaults", step 50)',
    ]);
    const measured = broken({
      manifest: {
        observables: [
          ...coolingManifest.observables,
          { key: 'P', quantity: 'P', kind: 'interval', se: true },
        ],
      },
      measure: () => ({ P: 1 }),
    });
    // se: true asks the host's estimator for a standard error; the engine returns values only.
    expect(checkObservables(measured, cases, 1)).toEqual([]);
    const withSe = broken({
      manifest: measured.manifest,
      measure: () => ({ P: 1, 'P.se': 0.1 }),
    });
    expect(checkObservables(withSe, cases, 1)).toEqual([
      'measure() returns "P.se": standard errors come from the host\'s estimator, not the engine (P3-D3) (first at "defaults", step 100)',
    ]);
  });

  it('snapshots: wrong length, and a header that is not finite', () => {
    const long = broken({ snapshot: (s) => Float32Array.of(s.T, s.Tamb, s.Q, s.Qext, 0) });
    expect(checkSnapshots(long, cases, 1)[0]).toMatch(
      /^snapshot does not match its layout: buffer has 5 elements; the layout and its header say 4/,
    );
    const nan = broken({ snapshot: (s) => Float32Array.of(s.T, Number.NaN, s.Q, s.Qext) });
    expect(checkSnapshots(nan, cases, 1)[0]).toMatch(/^snapshot header field "Tamb" is NaN/);
  });

  it('params: an invalid default, and in-place changes that are not undone exactly', () => {
    const badDefault = broken({
      params: { ...coolingParams, mode: { ...coolingParams.mode, default: 1.5 } },
    });
    expect(checkParams(badDefault, random)).toContain(
      'param "mode": the default 1.5 is not a valid value (clamping makes it 1)',
    );
    const forgetful = broken({
      reconfigure: (s, prev, next, r) => {
        const kept = cooling.reconfigure!(s, prev, next, r);
        if (kept) s.Q = 0;
        return kept;
      },
    });
    expect(checkParams(forgetful, random).join('\n')).toMatch(
      /changing "Tamb" in place and back changes the run: observable "Q"/,
    );
    const oneWay = broken({
      reconfigure: (s, prev, next, r) =>
        next.hA >= prev.hA && cooling.reconfigure!(s, prev, next, r),
    });
    expect(checkParams(oneWay, random).join('\n')).toMatch(
      /reconfigure keeps the state when "hA" goes from .* to .*, but not back/,
    );
  });

  it('inputs: ignored, disturbing, and a mirrored param that re-initialises', () => {
    const ignored = broken({ applyInputs: () => {} });
    expect(checkInputs(ignored, random)[0]).toMatch(
      /^applyInputs then step differs from reconfigure then step for "Tamb": observable/,
    );
    const disturbing = broken({
      applyInputs: (s, inputs) => {
        s.Tamb = inputs.Tamb;
        s.T = Math.fround(s.T);
      },
    });
    expect(checkInputs(disturbing, random).join('\n')).toMatch(
      /applying unchanged inputs before each step changes the run/,
    );
    const slower = broken({ timestep: (p) => (0.01 * p.C) / p.hA / (p.Tamb / 300) });
    expect(checkInputs(slower, random)[0]).toMatch(
      /^input "Tamb" mirrors param "Tamb", but changing it changes the timestep, which a host does not recompute for an input/,
    );
    const reinit = broken({
      reconfigure: (s, prev, next, r) =>
        prev.Tamb === next.Tamb && cooling.reconfigure!(s, prev, next, r),
    });
    expect(checkInputs(reinit, random)[0]).toMatch(
      /^input "Tamb" mirrors param "Tamb", but reconfigure re-initialises when it changes/,
    );
  });

  it('ledgers: a leak, a bound too tight, and a residual that does not shrink with the step', () => {
    const leak = broken({
      step: (s, p, dt, r) => {
        cooling.step(s, p, dt, r);
        s.Q *= 1 + 1e-9;
      },
    });
    expect(checkLedgers(leak, random)[0]).toMatch(
      /^ledger "energy" does not close: \|balance\| reached .* times its bound/,
    );
    const tight = broken({
      manifest: {
        ledgers: [
          coolingManifest.ledgers![0]!,
          {
            ...coolingManifest.ledgers![1]!,
            tolerance: { class: 'order', order: 1, bound: 1e-9, scale: 'S' },
          },
        ],
      },
    });
    expect(checkLedgers(tight, random)[0]).toMatch(/^ledger "entropy" does not close/);
    // Entropy carried at the surroundings' temperature instead of the body's: off at any step.
    const wrongT = broken({
      manifest: {
        ledgers: [
          coolingManifest.ledgers![0]!,
          {
            ...coolingManifest.ledgers![1]!,
            tolerance: { class: 'order', order: 1, bound: 10, scale: 'S' },
          },
        ],
      },
      step(s, _p, dt) {
        const q = s.hA * (s.Tamb - s.T) * dt;
        s.Sin += q / s.Tamb;
        s.T += q / s.C;
        s.Q += q;
        s.t += dt;
      },
    });
    expect(checkLedgers(wrongT, random)[0]).toMatch(/^ledger "entropy" does not shrink as dt\^1/);
  });

  it('golden traces: a change in the tenth digit', () => {
    const golden = recordGolden(cooling, cases, { seeds: [1], source: 'test' });
    const changed = broken({ timestep: (p) => (0.0100000001 * p.C) / p.hA });
    expect(checkGolden(changed, golden)).toEqual([
      'cooling: defaults · seed 1: first differs at step 50',
      'cooling: heater, changes and inputs · seed 1: first differs at step 50',
    ]);
  });
});

describe('default cases', () => {
  it('run each preset, or the defaults when there are none', () => {
    expect(defaultCases(cooling)).toEqual([DEFAULT_CASE]);
    const presets = [
      { id: 'warm', label: 'Warm', params: { T0: 350 } },
      { id: 'hot', label: 'Hot', params: { T0: 900 } },
    ];
    expect(defaultCases(broken({ manifest: { presets } }))).toEqual([
      { name: 'preset warm', params: { T0: 350 }, steps: 500, every: 50 },
      { name: 'preset hot', params: { T0: 900 }, steps: 500, every: 50 },
    ]);
  });
});

describe('checkModelCard', () => {
  const engine = broken({
    manifest: {
      presets: [
        { id: 'warm', label: 'Warm', params: { T0: 350 } },
        { id: 'hot', label: 'Hot', params: { T0: 900 } },
      ],
    },
  });
  const sections = MODEL_CARD_SECTIONS.filter(
    (s) => !['Presets', 'Claims', 'References'].includes(s),
  ).map((s) => `## ${s}\n\nText.\n`);
  const card = (presets: string[], claims: string[], refs: string[], version = '0.1.0') =>
    [
      `# Cooling: model card\n\n\`cooling\` ${version} · engine contract 2\n`,
      ...sections,
      `## Presets\n\n| Preset | What |\n| --- | --- |\n${presets.map((p) => `| \`${p}\` | x |`).join('\n')}\n`,
      `## Claims\n\n| Class | Claim | Statement |\n| --- | --- | --- |\n${claims.map((c) => `| X | \`${c}\` | x |`).join('\n')}\n`,
      `## References\n\n${refs.map((r) => `- **${r}**: x`).join('\n')}\n`,
    ].join('\n');
  const refs = coolingManifest.references.map((r) => r.key);

  it('finds the claim ids an engine tags in its tests', () => {
    const src = `it('a @claim:cooling/energy test', …); it('b @claim:cooling/order @concept:x'); it('@claim:other/energy')`;
    expect(claimIdsIn('cooling', [src, src])).toEqual(['energy', 'order']);
  });

  it('passes a card in step with the manifest', () => {
    expect(checkModelCard(engine, card(['warm', 'hot'], ['energy'], refs), ['energy'])).toEqual([]);
  });

  it('finds each way a card falls out of step', () => {
    expect(
      checkModelCard(
        engine,
        card(['warm', 'cold'], ['energy', 'gone'], [...refs, 'extra'], '0.0.9').replace(
          '## Units',
          '## Unit',
        ),
        ['energy', 'order'],
      ),
    ).toEqual([
      'the model card has no "## Units"',
      'the model card does not name version 0.1.0 and contract 2',
      'preset "hot" is not listed in the model card',
      'the model card lists preset "cold", which the engine does not have',
      'claim "order" is not listed in the model card',
      'the model card lists claim "gone", which the engine does not have',
      'the model card lists reference "extra", which the engine does not have',
    ]);
  });
});

describe('random runs stay inside the envelope', () => {
  it('params and inputs', () => {
    const rng = createRng(3);
    for (let i = 0; i < 200; i++) {
      const p = sampleParams(cooling, rng);
      expect(p.hA).toBeGreaterThanOrEqual(0.01);
      expect(p.hA).toBeLessThanOrEqual(10);
      expect([0, 1, 2]).toContain(p.mode);
      const inputs = sampleInputs(cooling, rng);
      expect(inputs.Tamb).toBeGreaterThanOrEqual(250);
      expect(inputs.Tamb).toBeLessThanOrEqual(600);
    }
  });
});

describe('claim()', () => {
  const ctx = (name: string) =>
    ({ task: { name, meta: {} } }) as unknown as Parameters<typeof claim>[0];

  it('records the measurement in the test metadata', () => {
    const c = ctx('conserves energy @claim:cooling/energy @concept:x');
    claim(c, { measured: 1e-14, tolerance: 1e-13 });
    claim(c, { measured: -2e-14, tolerance: 1e-13, seeds: [1, 2] });
    expect(c.task.meta.claims).toEqual([
      { id: 'cooling/energy', measured: 1e-14, tolerance: 1e-13 },
      { id: 'cooling/energy', measured: -2e-14, tolerance: 1e-13, seeds: [1, 2] },
    ]);
  });

  it('fails beyond the tolerance, and without exactly one tag', () => {
    expect(() =>
      claim(ctx('x @claim:cooling/energy'), { measured: 2e-13, tolerance: 1e-13 }),
    ).toThrow('cooling/energy: measured 2e-13, beyond the tolerance 1e-13');
    expect(() => claim(ctx('untagged'), { measured: 0, tolerance: 1 })).toThrow(/has 0/);
    expect(() => claim(ctx('x @claim:a/b @claim:a/c'), { measured: 0, tolerance: 1 })).toThrow(
      /has 2/,
    );
    expect(() => claim(ctx('x @claim:a/b'), { measured: Number.NaN, tolerance: 1 })).toThrow(
      /is NaN/,
    );
    expect(() => claim(ctx('x @claim:a/b'), { measured: 0, tolerance: 0 })).toThrow(/not positive/);
  });
});

describe('buildVerification', () => {
  it('collects the conformance checks and this engine’s claims, with the worst measurement', () => {
    const v = buildVerification(
      {
        testResults: [
          {
            name: '/repo/engines/cooling/src/cooling.test.ts',
            assertionResults: [
              {
                title: 'determinism',
                fullName: 'cooling: conformance determinism',
                ancestorTitles: ['cooling: conformance'],
                status: 'passed',
              },
              {
                title: 'ledgers',
                fullName: 'cooling: conformance ledgers',
                ancestorTitles: ['cooling: conformance'],
                status: 'failed',
              },
              {
                title: 'conserves energy @claim:cooling/energy',
                fullName: 'physics conserves energy @claim:cooling/energy',
                ancestorTitles: ['physics'],
                status: 'passed',
                meta: {
                  claims: [
                    { id: 'cooling/energy', measured: 1e-14, tolerance: 1e-13 },
                    { id: 'cooling/energy', measured: 5e-14, tolerance: 1e-13, seeds: [2] },
                  ],
                },
              },
              {
                title: 'settles @claim:cooling/steady',
                fullName: 'physics settles @claim:cooling/steady',
                ancestorTitles: ['physics'],
                status: 'passed',
              },
              {
                title: 'other engine @claim:heating/x',
                fullName: 'x',
                ancestorTitles: [],
                status: 'passed',
              },
            ],
          },
        ],
      },
      {
        engine: 'cooling',
        version: '0.1.0',
        commit: 'abc',
        generated: '2026-12-11T00:00:00.000Z',
        root: '/repo',
      },
    );
    expect(v).toEqual({
      schema: 1,
      engine: 'cooling',
      version: '0.1.0',
      commit: 'abc',
      generated: '2026-12-11T00:00:00.000Z',
      conformance: [
        { check: 'determinism', status: 'passed' },
        { check: 'ledgers', status: 'failed' },
      ],
      claims: [
        {
          id: 'cooling/energy',
          test: 'physics conserves energy @claim:cooling/energy',
          file: 'engines/cooling/src/cooling.test.ts',
          status: 'passed',
          measured: 5e-14,
          tolerance: 1e-13,
          seeds: [2],
        },
        {
          id: 'cooling/steady',
          test: 'physics settles @claim:cooling/steady',
          file: 'engines/cooling/src/cooling.test.ts',
          status: 'passed',
        },
      ],
      summary: { claims: 2, claimsPassed: 2, checks: 2, checksPassed: 1, checksSkipped: 0 },
    });
  });
});

// The generated suite itself, on the correct engine.
conformance(cooling, {
  module: { ...fixture('cooling'), export: 'cooling' },
  cases,
  golden: recordGolden(cooling, cases, { seeds: [1], source: 'test' }),
  runs: 10,
  steps: 100,
});
