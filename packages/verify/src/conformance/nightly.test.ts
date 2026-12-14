import { describe, expect, it } from 'vitest';
import {
  binomialTail,
  issueKey,
  keyOfIssue,
  nightMarkdown,
  NIGHTLY_LABEL,
  type Nightly,
  type NightlyVitestReport,
  planIssues,
  reproduceCommand,
  summariseNight,
  tally,
  tallyMarkdown,
} from './nightly.js';

type Assertion = NightlyVitestReport['testResults'][number]['assertionResults'][number];

function test(
  title: string,
  status: string,
  extra: Partial<Assertion> = {},
  describe = 'Particle Lab',
): Assertion {
  return { title, fullName: `${describe} ${title}`, status, ...extra };
}

function report(...tests: Assertion[]): NightlyVitestReport {
  return {
    testResults: [
      {
        name: '/home/runner/work/repo/repo/engines/particle-lab/src/particle-lab.test.ts',
        assertionResults: tests,
      },
    ],
  };
}

const STAT = {
  claims: [{ id: 'particle-lab/energy', measured: 1, tolerance: 2, failureRate: 1e-3 }],
};
const ENERGY = 'conserves energy @claim:particle-lab/energy';
const PLUMBING = 'snapshots decode (x+y)';

const meta = {
  generated: '2026-12-15T03:40:00.000Z',
  commit: '0123456789abcdef0123',
  run: { id: '42', url: 'https://github.com/o/r/actions/runs/42' },
  bases: [7, 8],
  engines: [{ engine: 'particle-lab', version: '0.1.0' }],
};

function night(over: Partial<Nightly> = {}, base8 = 'failed'): Nightly {
  return {
    ...summariseNight(
      [
        {
          engine: 'particle-lab',
          base: 7,
          report: report(test(ENERGY, 'passed', { meta: STAT }), test(PLUMBING, 'passed')),
        },
        {
          engine: 'particle-lab',
          base: 8,
          report: report(
            test(ENERGY, base8, { failureMessages: ['AssertionError: expected 3 < 2\n    at x'] }),
            test(PLUMBING, 'passed'),
            test('a skipped test', 'skipped'),
          ),
        },
      ],
      meta,
    ),
    ...over,
  };
}

describe('nightly: one night', () => {
  it('counts each test once per base, with the failures and their first lines', () => {
    const n = night();
    expect(n.schema).toBe(1);
    expect(n.bases).toEqual([7, 8]);
    expect(n.problems).toEqual([]);
    expect(n.tests).toHaveLength(2);
    const energy = n.tests.find((t) => t.claim === 'particle-lab/energy')!;
    expect(energy).toMatchObject({
      file: 'engines/particle-lab/src/particle-lab.test.ts',
      title: ENERGY,
      failureRate: 1e-3,
      runs: 2,
      failures: 1,
      failing: [{ base: 8, message: 'AssertionError: expected 3 < 2' }],
    });
    const plumbing = n.tests.find((t) => t.title === PLUMBING)!;
    expect(plumbing.claim).toBeUndefined();
    expect(plumbing).toMatchObject({ runs: 2, failures: 0, failing: [] });
  });

  it('writes the night as Markdown', () => {
    const md = nightMarkdown(night());
    expect(md).toContain('## Nightly random-seed run, 2026-12-15');
    expect(md).toContain('bases 7, 8: 1 engines, 2 tests, 4 test runs, 1 failed.');
    expect(md).toContain(
      '| `particle-lab/energy` | 8 | 1 in 1,000 | AssertionError: expected 3 < 2 |',
    );
    const broken = night({ problems: [{ engine: 'particle-lab', base: 7, message: 'no report' }] });
    expect(nightMarkdown(broken)).toContain('- `particle-lab` at base 7: no report');
  });

  it('keeps the designed rate from a base where the claim recorded it', () => {
    // At base 8 the test threw before claim() ran, so only base 7 carries the rate.
    expect(night().tests.find((t) => t.claim)!.failureRate).toBe(1e-3);
  });

  it('lists an engine or base with no report, and a test file that did not run, as problems', () => {
    const n = summariseNight(
      [
        { engine: 'particle-lab', base: 7, error: 'Error: timed out\nstack' },
        {
          engine: 'particle-lab',
          base: 8,
          report: {
            testResults: [
              {
                name: 'engines/particle-lab/src/contract.test.ts',
                status: 'failed',
                message: 'SyntaxError: bad import',
                assertionResults: [],
              },
            ],
          },
        },
      ],
      { ...meta, engines: [...meta.engines, { engine: 'piston-lab', version: '0.1.0' }] },
    );
    expect(n.problems).toEqual([
      { engine: 'particle-lab', base: 7, message: 'Error: timed out' },
      {
        engine: 'particle-lab',
        base: 8,
        message: 'engines/particle-lab/src/contract.test.ts did not run: SyntaxError: bad import',
      },
      { engine: 'piston-lab', base: 7, message: 'no report' },
      { engine: 'piston-lab', base: 8, message: 'no report' },
    ]);
  });
});

describe('nightly: the tally', () => {
  it('matches the binomial tail', () => {
    expect(binomialTail(10, 0, 0.1)).toBe(1);
    expect(binomialTail(10, 11, 0.1)).toBe(0);
    expect(binomialTail(1, 1, 0.25)).toBeCloseTo(0.25, 15);
    expect(binomialTail(3, 2, 0.5)).toBeCloseTo(0.5, 15);
    // P3-D9: at 1 in 1,000, three failures in 200 runs are unlikely (p < 0.01), two are not.
    expect(binomialTail(200, 3, 1e-3)).toBeCloseTo(0.001_1, 4);
    expect(binomialTail(200, 2, 1e-3)).toBeGreaterThan(0.01);
    expect(binomialTail(200, 3, 1e-3)).toBeLessThan(0.01);
  });

  it('adds up the nights, and tells chance from too often and from a test that should not fail', () => {
    const day = (d: string, over: Partial<Nightly> = {}, base8?: string) =>
      night({ generated: `${d}T03:40:00.000Z`, ...over }, base8);
    const quiet = (d: string) => day(d, {}, 'passed');
    const t = tally([quiet('2026-12-13'), day('2026-12-14'), quiet('2026-12-15')]);
    expect(t.nights).toEqual(['2026-12-13', '2026-12-14', '2026-12-15']);
    expect(t.inARow).toBe(3);
    expect(t.runs).toBe(12);
    const energy = t.rows.find((r) => r.claim)!;
    expect(energy).toMatchObject({ runs: 6, failures: 1, verdict: 'too-often' });
    expect(energy.failing).toEqual([{ night: '2026-12-14', base: 8 }]);
    expect(energy.expected).toBeCloseTo(6e-3, 12);
    expect(energy.p).toBeCloseTo(1 - (1 - 1e-3) ** 6, 12);

    // The same failure over many quiet nights is chance.
    const many = Array.from({ length: 300 }, (_, i) =>
      quiet(new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)),
    );
    const long = tally([...many, day('2027-01-01')]);
    expect(long.rows.find((r) => r.claim)).toMatchObject({ runs: 602, verdict: 'chance' });

    // A test with no designed rate should never fail.
    const plumbing = night({
      tests: night().tests.map((x) => (x.claim ? { ...x, failures: 0, failing: [] } : x)),
    });
    const broken = {
      ...plumbing,
      tests: plumbing.tests.map((x) =>
        x.claim ? x : { ...x, failures: 1, failing: [{ base: 7, message: 'boom' }] },
      ),
    };
    const row = tally([broken]).rows[0]!;
    expect(row.claim).toBeUndefined();
    expect(row.verdict).toBe('unexpected');
  });

  it('counts nights in a row back from the latest, skipping none', () => {
    const at = (d: string, problems: Nightly['problems'] = []) =>
      night({ generated: `${d}T03:40:00.000Z`, problems });
    const gap = tally([at('2026-12-10'), at('2026-12-12'), at('2026-12-13')]);
    expect(gap.inARow).toBe(2);
    const broken = tally([
      at('2026-12-12'),
      at('2026-12-13', [{ engine: 'particle-lab', base: 7, message: 'no report' }]),
    ]);
    expect(broken.inARow).toBe(0);
    expect(broken.incomplete).toEqual(['2026-12-13']);
    // A second, complete run on the same day makes up for an incomplete one.
    const rerun = tally([
      at('2026-12-13', [{ engine: 'particle-lab', base: 7, message: 'no report' }]),
      at('2026-12-13'),
    ]);
    expect(rerun).toMatchObject({ inARow: 1, incomplete: [] });
    expect(tally([]).inARow).toBe(0);
  });

  it('writes the tally as Markdown', () => {
    const md = tallyMarkdown(tally([night()]));
    expect(md).toContain('1 nights from 2026-12-15 to 2026-12-15');
    expect(md).toContain('**1**');
    expect(md).toContain('| `particle-lab/energy` | 2 | 1 | 1 in 1,000 | 0.0020 |');
    expect(tallyMarkdown(tally([night({}, 'passed')]))).toContain('No test has failed.');
  });
});

describe('nightly: issues', () => {
  it('opens one issue per failing claim, with the command that reproduces each failure', () => {
    const n = night();
    const [a, ...rest] = planIssues(n, []);
    expect(rest).toEqual([]);
    expect(a).toMatchObject({
      kind: 'create',
      key: 'particle-lab/energy',
      title: 'Nightly: particle-lab/energy failed',
    });
    if (a!.kind !== 'create') throw new Error('expected a new issue');
    expect(keyOfIssue(a!.body)).toBe('particle-lab/energy');
    expect(a!.body).toContain('[2026-12-15](https://github.com/o/r/actions/runs/42)');
    expect(a!.body).toContain('`0123456789ab`');
    expect(a!.body).toContain('Base 8: `AssertionError: expected 3 < 2`');
    expect(a!.body).toContain(
      "SIMENGR_SEEDS=random SIMENGR_SEED_BASE=8 pnpm --filter @simengr/particle-lab exec vitest run src/particle-lab.test.ts -t '@claim:particle-lab/energy'",
    );
    expect(a!.body).toContain('Its designed failure rate is 1 in 1,000 runs');
    expect(NIGHTLY_LABEL).toBe('nightly');
  });

  it('comments on the open issue instead, and adds the tally when there is one', () => {
    const n = night();
    const open = [
      { number: 3, body: 'not a nightly issue' },
      { number: 9, body: '<!-- nightly-key: particle-lab/energy -->\nolder' },
      { number: 5, body: '<!-- nightly-key: particle-lab/energy -->\noldest' },
    ];
    const [a] = planIssues(n, open, tally([n]).rows);
    expect(a).toMatchObject({ kind: 'comment', issue: 5, key: 'particle-lab/energy' });
    expect(a!.body).toContain(
      'Over all nights kept: 1 of 2 runs failed, 0.0020 expected by chance',
    );
    expect(a!.body).toContain('more often than designed');
    expect(planIssues(night({}, 'passed'), [])).toEqual([]);
  });

  it('keys a test that is not a claim by its engine and name, and escapes it for -t', () => {
    const base = night();
    const t = { ...base.tests.find((x) => !x.claim)!, failures: 1 };
    expect(issueKey(t)).toBe(`particle-lab: Particle Lab ${PLUMBING}`);
    expect(reproduceCommand(t, 3)).toBe(
      "SIMENGR_SEEDS=random SIMENGR_SEED_BASE=3 pnpm --filter @simengr/particle-lab exec vitest run src/particle-lab.test.ts -t 'snapshots decode \\(x\\+y\\)'",
    );
    expect(reproduceCommand({ ...t, title: "it's" }, 3)).toContain(`-t 'it'\\''s'`);
    const [a] = planIssues({ ...base, tests: [{ ...t, failing: [{ base: 7, message: '' }] }] }, []);
    expect(a!.kind === 'create' && a!.body).toContain('should never fail');
  });
});
