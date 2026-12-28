/**
 * The nightly random-seed runs (P3-D8): what one night found, the tally over many nights, and
 * the issues a failure opens. Pure functions over parsed JSON, so they can be tested; the
 * repository's `tools/nightly.ts` reads and writes the files, runs the tests and calls GitHub.
 *
 * Not exported from the package and not built into it: the nightly job is this repository's
 * own, not something a host runs.
 *
 * A night runs every engine's tests at several base seeds (`SIMENGR_SEEDS=random`, P3-D7).
 * Each test is counted once per base. A test that fails is either a statistical claim failing
 * by chance, at the rate it declares (P3-D9), or something to explain: a test that should never
 * fail, or a claim that fails more often than its rate allows.
 */

import { exact } from '@simengr/kernel';
import { CLAIM_TAG, type ClaimRecord } from './claim.js';

/** The parts of Vitest's JSON report a night reads. */
export interface NightlyVitestReport {
  readonly testResults: readonly {
    readonly name: string;
    readonly status?: string;
    readonly message?: string;
    readonly assertionResults: readonly {
      readonly title: string;
      readonly fullName: string;
      readonly status: string;
      readonly failureMessages?: readonly string[];
      readonly meta?: { readonly claims?: readonly ClaimRecord[] };
    }[];
  }[];
}

/** One engine's tests at one base seed: the report, or why there is none. */
export interface BaseReport {
  readonly engine: string;
  readonly base: number;
  readonly report?: NightlyVitestReport;
  /** Why the run left no report: a crash, a timeout, a config error. */
  readonly error?: string;
}

export interface NightlyFailure {
  readonly base: number;
  /** The first line of the failure message. */
  readonly message: string;
}

export interface NightlyTest {
  readonly engine: string;
  /** The test file, from `engines/<engine>/`. */
  readonly file: string;
  /** The test's full name, with its describe blocks. */
  readonly test: string;
  /** The test's own title, for `vitest -t`. */
  readonly title: string;
  /** The claim the test belongs to, if it is tagged `@claim:<engine>/<id>`. */
  readonly claim?: string;
  /** The designed failure rate of a statistical claim (P3-D9). */
  readonly failureRate?: number;
  readonly runs: number;
  readonly failures: number;
  readonly failing: readonly NightlyFailure[];
}

/** Something that kept a night from running every test: an engine left no report at a base. */
export interface NightlyProblem {
  readonly engine: string;
  readonly base: number;
  readonly message: string;
}

/** `nightly.json`: what one night found. */
export interface Nightly {
  readonly schema: 1;
  /** ISO timestamp. */
  readonly generated: string;
  readonly commit: string;
  /** The workflow run, when the night ran in GitHub Actions. */
  readonly run?: { readonly id: string; readonly url: string };
  readonly bases: readonly number[];
  readonly engines: readonly { readonly engine: string; readonly version: string }[];
  readonly tests: readonly NightlyTest[];
  readonly problems: readonly NightlyProblem[];
}

export interface NightlyMeta {
  readonly generated?: string;
  readonly commit: string;
  readonly run?: Nightly['run'];
  /** The bases the night was meant to run. A base with no report for an engine is a problem. */
  readonly bases: readonly number[];
  readonly engines: Nightly['engines'];
}

const MESSAGE_LENGTH = 300;

function firstLine(text: string | undefined): string {
  const line = (text ?? '').split('\n').find((l) => l.trim() !== '') ?? '';
  return line.trim().slice(0, MESSAGE_LENGTH);
}

function relativeFile(name: string, engine: string): string {
  const at = name.indexOf(`engines/${engine}/`);
  return at >= 0 ? name.slice(at) : name;
}

function claimOf(title: string, engine: string): string | undefined {
  for (const [, id] of title.matchAll(CLAIM_TAG)) if (id!.startsWith(`${engine}/`)) return id;
  return undefined;
}

const RAN = new Set(['passed', 'failed']);

/** Put one night's reports together: each test with its runs and failures over the bases. */
export function summariseNight(reports: readonly BaseReport[], meta: NightlyMeta): Nightly {
  type Row = {
    engine: string;
    file: string;
    test: string;
    title: string;
    claim?: string;
    failureRate?: number;
    runs: number;
    failures: number;
    failing: NightlyFailure[];
  };
  const rows = new Map<string, Row>();
  const problems: NightlyProblem[] = [];
  const seen = new Set<string>();
  for (const r of reports) {
    seen.add(`${r.engine}\u0000${r.base}`);
    if (!r.report) {
      problems.push({ engine: r.engine, base: r.base, message: firstLine(r.error) || 'no report' });
      continue;
    }
    for (const f of r.report.testResults) {
      const file = relativeFile(f.name, r.engine);
      if (f.assertionResults.length === 0 && (f.status === 'failed' || f.message)) {
        problems.push({
          engine: r.engine,
          base: r.base,
          message: `${file} did not run: ${firstLine(f.message)}`,
        });
        continue;
      }
      for (const a of f.assertionResults) {
        if (!RAN.has(a.status)) continue;
        const key = `${r.engine}\u0000${file}\u0000${a.fullName}`;
        const claim = claimOf(a.title, r.engine);
        const row: Row = rows.get(key) ?? {
          engine: r.engine,
          file,
          test: a.fullName,
          title: a.title,
          ...(claim && { claim }),
          runs: 0,
          failures: 0,
          failing: [],
        };
        const rate = a.meta?.claims?.find((c) => c.failureRate !== undefined)?.failureRate;
        if (rate !== undefined) row.failureRate = rate;
        row.runs++;
        if (a.status === 'failed') {
          row.failures++;
          row.failing.push({ base: r.base, message: firstLine(a.failureMessages?.[0]) });
        }
        rows.set(key, row);
      }
    }
  }
  for (const { engine } of meta.engines)
    for (const base of meta.bases)
      if (!seen.has(`${engine}\u0000${base}`))
        problems.push({ engine, base, message: 'no report' });

  const tests = [...rows.values()].sort(
    (a, b) =>
      a.engine.localeCompare(b.engine) ||
      a.file.localeCompare(b.file) ||
      a.test.localeCompare(b.test),
  );
  for (const t of tests) t.failing.sort((a, b) => a.base - b.base);
  problems.sort((a, b) => a.engine.localeCompare(b.engine) || a.base - b.base);
  return {
    schema: 1,
    generated: meta.generated ?? new Date().toISOString(),
    commit: meta.commit,
    ...(meta.run && { run: meta.run }),
    bases: [...meta.bases],
    engines: [...meta.engines],
    tests,
    problems,
  };
}

/**
 * P(X ≥ k) for X binomial with `n` trials and success probability `p`: how likely `k` or more
 * failures are by chance alone.
 */
export function binomialTail(n: number, k: number, p: number): number {
  if (k <= 0) return 1;
  if (k > n) return 0;
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  // Sum the smaller side in log space, to stay accurate for small p and large n.
  const logPmf = (i: number) => logChoose(n, i) + i * exact.log(p) + (n - i) * exact.log1p(-p);
  let tail = 0;
  for (let i = k; i <= n; i++) {
    const term = exact.exp(logPmf(i));
    tail += term;
    if (i > n * p && term < tail * 1e-17) break;
  }
  return Math.min(1, tail);
}

function logChoose(n: number, k: number): number {
  return logFactorial(n) - logFactorial(k) - logFactorial(n - k);
}

const LOG_FACTORIALS: number[] = [0];
function logFactorial(n: number): number {
  for (let i = LOG_FACTORIALS.length; i <= n; i++)
    LOG_FACTORIALS.push(LOG_FACTORIALS[i - 1]! + exact.log(i));
  return LOG_FACTORIALS[n]!;
}

/**
 * A claim fails more often than designed when its failures would be this unlikely at its
 * designed rate (P3-D9: three or more in 200 runs at 1 in 1,000).
 */
export const TOO_OFTEN = 0.01;

/**
 * How a test stands over the nights:
 * - `passing`: no failures;
 * - `chance`: a statistical claim whose failures fit its designed rate;
 * - `too-often`: a statistical claim failing more often than its rate allows;
 * - `unexpected`: a test that declares no rate, so should never fail.
 */
export type Verdict = 'passing' | 'chance' | 'too-often' | 'unexpected';

export interface TallyRow {
  readonly engine: string;
  readonly test: string;
  readonly claim?: string;
  readonly failureRate?: number;
  readonly runs: number;
  readonly failures: number;
  /** The failures expected by chance at the designed rate. */
  readonly expected?: number;
  /** P(this many failures or more) at the designed rate. */
  readonly p?: number;
  readonly verdict: Verdict;
  /** Each failure's night (UTC date) and base. */
  readonly failing: readonly { readonly night: string; readonly base: number }[];
}

export interface Tally {
  /** The nights counted, oldest first, by UTC date. */
  readonly nights: readonly string[];
  /** Complete nights in a row, ending with the latest (P3-D9 asks for 14). */
  readonly inARow: number;
  /** Nights where some engine left no report at some base. */
  readonly incomplete: readonly string[];
  readonly runs: number;
  readonly rows: readonly TallyRow[];
}

function dateOf(n: Nightly): string {
  return n.generated.slice(0, 10);
}

function previousDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Add up the nights: each test's runs and failures, and whether they fit its designed rate. */
export function tally(nights: readonly Nightly[]): Tally {
  type Acc = {
    engine: string;
    test: string;
    claim?: string;
    failureRate?: number;
    runs: number;
    failures: number;
    failing: { night: string; base: number }[];
  };
  const sorted = [...nights].sort((a, b) => a.generated.localeCompare(b.generated));
  const rows = new Map<string, Acc>();
  const complete = new Set<string>();
  const incomplete = new Set<string>();
  let runs = 0;
  for (const n of sorted) {
    const night = dateOf(n);
    if (n.problems.length === 0) complete.add(night);
    else incomplete.add(night);
    for (const t of n.tests) {
      const key = `${t.engine}\u0000${t.test}`;
      const acc: Acc = rows.get(key) ?? {
        engine: t.engine,
        test: t.test,
        ...(t.claim && { claim: t.claim }),
        runs: 0,
        failures: 0,
        failing: [],
      };
      // The latest night's declared rate wins: a rate changed under P3-D10 applies from then.
      if (t.failureRate !== undefined) acc.failureRate = t.failureRate;
      acc.runs += t.runs;
      acc.failures += t.failures;
      for (const f of t.failing) acc.failing.push({ night, base: f.base });
      runs += t.runs;
      rows.set(key, acc);
    }
  }
  const dates = [...new Set(sorted.map(dateOf))];
  let inARow = 0;
  for (let d = dates.at(-1); d !== undefined && complete.has(d); d = previousDay(d)) inARow++;

  const out: TallyRow[] = [...rows.values()].map((a) => {
    if (a.failures === 0) return { ...a, verdict: 'passing' };
    if (a.failureRate === undefined) return { ...a, verdict: 'unexpected' };
    const p = binomialTail(a.runs, a.failures, a.failureRate);
    return {
      ...a,
      expected: a.runs * a.failureRate,
      p,
      verdict: p < TOO_OFTEN ? 'too-often' : 'chance',
    };
  });
  const order: Record<Verdict, number> = { 'too-often': 0, unexpected: 1, chance: 2, passing: 3 };
  out.sort(
    (a, b) =>
      order[a.verdict] - order[b.verdict] ||
      a.engine.localeCompare(b.engine) ||
      a.test.localeCompare(b.test),
  );
  return {
    nights: dates,
    inARow,
    incomplete: dates.filter((d) => incomplete.has(d) && !complete.has(d)),
    runs,
    rows: out,
  };
}

function percent(rate: number): string {
  return rate >= 1e-2
    ? `${+(rate * 100).toPrecision(2)} %`
    : `1 in ${Math.round(1 / rate).toLocaleString('en-GB')}`;
}

const VERDICT_TEXT: Record<Verdict, string> = {
  passing: 'passing',
  chance: 'within its rate',
  'too-often': '**fails more often than designed**',
  unexpected: '**should never fail**',
};

/** The tally as Markdown: the nights, then every test that has failed. */
export function tallyMarkdown(t: Tally): string {
  const lines = [
    `## Nightly random-seed runs`,
    '',
    t.nights.length === 0
      ? 'No nights yet.'
      : `${t.nights.length} nights from ${t.nights[0]} to ${t.nights.at(-1)}, ${t.runs} test runs. ` +
        `Complete nights in a row up to the latest: **${t.inARow}** (the gate asks for 14).`,
  ];
  if (t.incomplete.length)
    lines.push('', `Nights where some engine left no report: ${t.incomplete.join(', ')}.`);
  const failed = t.rows.filter((r) => r.verdict !== 'passing');
  lines.push('');
  if (failed.length === 0) {
    lines.push('No test has failed.');
    return lines.join('\n') + '\n';
  }
  lines.push(
    '| Test | Runs | Failures | Designed rate | Expected | P(this many or more) | Verdict |',
    '| --- | ---: | ---: | --- | ---: | ---: | --- |',
  );
  for (const r of failed) {
    const name = r.claim ? `\`${r.claim}\`` : `${r.engine}: ${r.test}`;
    lines.push(
      `| ${escapeCell(name)} | ${r.runs} | ${r.failures} | ${r.failureRate === undefined ? 'none' : percent(r.failureRate)} | ${r.expected === undefined ? '' : r.expected.toPrecision(2)} | ${r.p === undefined ? '' : r.p.toPrecision(2)} | ${VERDICT_TEXT[r.verdict]} |`,
    );
  }
  return lines.join('\n') + '\n';
}

function escapeCell(s: string): string {
  return s.replaceAll('|', '\\|').replaceAll('\n', ' ');
}

/** One night as Markdown, for the workflow's summary: the bases, the failures, the problems. */
export function nightMarkdown(n: Nightly): string {
  const runs = n.tests.reduce((s, t) => s + t.runs, 0);
  const failed = n.tests.filter((t) => t.failures > 0);
  const lines = [
    `## Nightly random-seed run, ${dateOf(n)}`,
    '',
    `Commit \`${n.commit.slice(0, 12)}\`, bases ${n.bases.join(', ')}: ${n.engines.length} engines, ` +
      `${n.tests.length} tests, ${runs} test runs, ` +
      `${failed.reduce((s, t) => s + t.failures, 0)} failed.`,
  ];
  if (n.problems.length) {
    lines.push('', '**Incomplete:**', '');
    for (const p of n.problems) lines.push(`- \`${p.engine}\` at base ${p.base}: ${p.message}`);
  }
  if (failed.length) {
    lines.push('', '| Test | Base | Designed rate | First line |', '| --- | --- | --- | --- |');
    for (const t of failed)
      for (const f of t.failing)
        lines.push(
          `| ${escapeCell(t.claim ? `\`${t.claim}\`` : `${t.engine}: ${t.test}`)} | ${f.base} | ` +
            `${t.failureRate === undefined ? 'none' : percent(t.failureRate)} | ${escapeCell(f.message)} |`,
        );
  }
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------------------------
// Issues: one per claim, or per test that is not a claim, with later failures as comments.

/** The label every nightly issue carries. */
export const NIGHTLY_LABEL = 'nightly';

const MARKER = /<!-- nightly-key: (.+?) -->/;

/** The key that identifies a failing test's issue: its claim, or its engine and full name. */
export function issueKey(t: Pick<NightlyTest, 'engine' | 'test' | 'claim'>): string {
  return t.claim ?? `${t.engine}: ${t.test}`;
}

/** The key an issue body carries, if it is a nightly issue. */
export function keyOfIssue(body: string | null | undefined): string | undefined {
  return body ? MARKER.exec(body)?.[1] : undefined;
}

const TITLE_LENGTH = 200;

function issueTitle(key: string): string {
  const title = `Nightly: ${key} failed`;
  return title.length <= TITLE_LENGTH ? title : `${title.slice(0, TITLE_LENGTH - 1)}…`;
}

function regexEscape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function shellQuote(s: string): string {
  return `'${s.replaceAll("'", "'\\''")}'`;
}

/** The command that runs a failing test again at the base it failed at. */
export function reproduceCommand(t: NightlyTest, base: number): string {
  const file = t.file.replace(new RegExp(`^engines/${regexEscape(t.engine)}/`), '');
  const pattern = t.claim ? `@claim:${t.claim}` : regexEscape(t.title);
  return (
    `SIMENGR_SEEDS=random SIMENGR_SEED_BASE=${base} ` +
    `pnpm --filter @simengr/${t.engine} exec vitest run ${file} -t ${shellQuote(pattern)}`
  );
}

function failureSection(night: Nightly, tests: readonly NightlyTest[], row?: TallyRow): string {
  const when = night.run ? `[${dateOf(night)}](${night.run.url})` : dateOf(night);
  const lines = [`**Night of ${when}**, at \`${night.commit.slice(0, 12)}\`.`, ''];
  for (const t of tests) {
    const name = t.claim ? `\`${t.test}\`` : `\`${t.engine}\` › \`${t.test}\``;
    lines.push(`${name} failed at ${t.failures} of ${t.runs} bases.`, '');
    for (const f of t.failing) {
      const message = f.message ? `: \`${f.message.replaceAll('`', "'")}\`` : '';
      lines.push(`Base ${f.base}${message}`, '', '```bash', reproduceCommand(t, f.base), '```', '');
    }
  }
  const rate = tests.find((t) => t.failureRate !== undefined)?.failureRate;
  lines.push(
    rate === undefined
      ? 'This test declares no failure rate, so it should never fail: the failure needs explaining.'
      : `Its designed failure rate is ${percent(rate)} runs (P3-D9).`,
  );
  if (row && row.failureRate !== undefined && row.p !== undefined)
    lines.push(
      `Over all nights kept: ${row.failures} of ${row.runs} runs failed, ${row.expected!.toPrecision(2)} expected by chance; ` +
        `P(this many or more by chance) = ${row.p.toPrecision(2)}` +
        (row.verdict === 'too-often' ? ', **more often than designed**.' : ', within its rate.'),
    );
  lines.push(
    '',
    'Check out the commit, run the command, and see `pnpm nightly:report --fetch` for the tally.',
  );
  return lines.join('\n');
}

export type IssueAction =
  | { readonly kind: 'create'; readonly key: string; readonly title: string; readonly body: string }
  | {
      readonly kind: 'comment';
      readonly key: string;
      readonly issue: number;
      readonly body: string;
    };

export interface OpenIssue {
  readonly number: number;
  readonly body?: string | null;
}

/**
 * What to post for a night's failures: a comment on the open issue for each failing claim or
 * test, or a new issue where none is open. `rows` is the tally, if one was made.
 */
export function planIssues(
  night: Nightly,
  open: readonly OpenIssue[],
  rows: readonly TallyRow[] = [],
): IssueAction[] {
  const byKey = new Map<string, NightlyTest[]>();
  for (const t of night.tests)
    if (t.failures > 0) {
      const k = issueKey(t);
      byKey.set(k, [...(byKey.get(k) ?? []), t]);
    }
  const openByKey = new Map<string, number>();
  for (const i of [...open].sort((a, b) => a.number - b.number)) {
    const k = keyOfIssue(i.body);
    if (k !== undefined && !openByKey.has(k)) openByKey.set(k, i.number);
  }
  const actions: IssueAction[] = [];
  for (const [key, tests] of [...byKey].sort(([a], [b]) => a.localeCompare(b))) {
    const row = rows.find((r) => issueKey(r) === key && r.verdict !== 'passing');
    const section = failureSection(night, tests, row);
    const issue = openByKey.get(key);
    if (issue !== undefined) {
      actions.push({ kind: 'comment', key, issue, body: section });
      continue;
    }
    const intro = tests[0]!.claim
      ? `The claim \`${key}\` failed in the nightly random-seed runs (P3-D8).`
      : `A test of \`${tests[0]!.engine}\` failed in the nightly random-seed runs (P3-D8).`;
    actions.push({
      kind: 'create',
      key,
      title: issueTitle(key),
      body: [
        `<!-- nightly-key: ${key} -->`,
        intro,
        'Later failures are added here as comments. Close the issue once the failure is explained:',
        'a bug fixed, a tolerance changed under P3-D10, or chance at the designed rate (P3-D9).',
        '',
        section,
      ].join('\n'),
    });
  }
  return actions;
}
