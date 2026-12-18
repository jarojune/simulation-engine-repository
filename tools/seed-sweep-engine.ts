/**
 * Run one engine's tests at many random base seeds, and check every statistical claim's
 * failures against its designed rate (phase 4, step 7b; P4-D12, P3-D9).
 *
 *   pnpm seed-sweep:engine <engine> [--runs 200] [--jobs 2] [--out <folder>]
 *   pnpm seed-sweep:engine <engine> --bases <b1,b2,…>     repeat a sweep, or one failing base
 *
 * Base seeds are drawn at random from the 32-bit range, as phase 3's gate sweep did, unless
 * `--bases` gives them. Each base runs the engine's tests once, exactly as a nightly run does
 * (`engineTestRun` in tools/nightly.ts: SIMENGR_SEEDS=random, SIMENGR_SEED_BASE=<base>), and
 * the runs are put together and judged by the tested logic in verify
 * (packages/verify/src/conformance/nightly.ts): a statistical claim may fail by chance at its
 * designed rate, 1 in 1,000 unless it declares its own; any other test should never fail.
 *
 * Writes to the output folder (default .cache/seed-sweep/<engine>-<time>, git-ignored):
 *   base-<b>.json        Vitest's JSON report for each base, or base-<b>.error.txt
 *   seed-sweep.json      The bases, the commit, and each test's runs, failures and verdict
 * A base whose report is already in the folder is not run again, so a sweep can resume.
 *
 * Exit status 1 when a test fails more often than designed or should never fail, or a base
 * left no report. Draw new bases for the check before review: bases used while tuning a test
 * prove little (docs/spikes/phase3.md, the 200-seed sweep). The bases are in seed-sweep.json.
 *
 * `pnpm seed-sweep` keeps sweeping a thermo-explore checkout, as phase 3's spike records.
 */

import { spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import {
  type BaseReport,
  type NightlyVitestReport,
  type TallyRow,
  reproduceCommand,
  summariseNight,
  tally,
} from '../packages/verify/src/conformance/nightly.js';
import { ROOT, UsageError, enginePackage, runMain } from './engine-tools.js';
import { ENGINE_TIMEOUT_MS, commit, engineTestRun, parseBases } from './nightly.js';

function option(args: readonly string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = args[i + 1];
  if (v === undefined || v.startsWith('--')) throw new UsageError(`--${name} needs a value`);
  return v;
}

function count(args: readonly string[], name: string, fallback: number, max: number): number {
  const v = Number(option(args, name) ?? fallback);
  if (!Number.isInteger(v) || v < 1 || v > max)
    throw new UsageError(`--${name} must be a whole number from 1 to ${max}`);
  return v;
}

/** `n` distinct base seeds drawn at random from the 32-bit range. */
export function drawBases(n: number): number[] {
  const bases = new Set<number>();
  while (bases.size < n) bases.add(randomInt(0, 2 ** 32));
  return [...bases];
}

/** Run the engine's tests at one base, leaving base-<b>.json or base-<b>.error.txt. */
function runBase(engine: string, base: number, out: string): Promise<BaseReport> {
  const report = join(out, `base-${base}.json`);
  const errorFile = join(out, `base-${base}.error.txt`);
  const read = (): BaseReport => ({
    engine,
    base,
    report: JSON.parse(readFileSync(report, 'utf8')) as NightlyVitestReport,
  });
  if (existsSync(report)) return Promise.resolve(read());
  const run = engineTestRun(engine, base, report);
  // On Windows pnpm is a .cmd script, which only a shell can run; the shell needs spaces quoted.
  const windows = process.platform === 'win32';
  const args = windows ? run.args.map((x) => (x.includes(' ') ? `"${x}"` : x)) : run.args;
  return new Promise((done) => {
    const child = spawn(run.command, args, {
      shell: windows,
      cwd: run.cwd,
      env: run.env,
      stdio: ['ignore', 'ignore', 'pipe'],
      timeout: ENGINE_TIMEOUT_MS,
    });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-8000)));
    child.on('close', (code, signal) => {
      if (existsSync(report)) return done(read());
      const error = `exit ${code}${signal ? ` (${signal})` : ''}\n\n${stderr}`;
      writeFileSync(errorFile, error);
      done({ engine, base, error });
    });
  });
}

/** Run `items` through `work`, `jobs` at a time, in order of completion. */
async function pool<T, R>(items: readonly T[], jobs: number, work: (x: T) => Promise<R>) {
  const out: R[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) out.push(await work(items[next++]!));
  };
  await Promise.all(Array.from({ length: Math.min(jobs, items.length) }, worker));
  return out;
}

function rate(r: number): string {
  return r >= 1e-2
    ? `${+(r * 100).toPrecision(2)} %`
    : `1 in ${Math.round(1 / r).toLocaleString('en-GB')}`;
}

const VERDICT: Record<TallyRow['verdict'], string> = {
  passing: 'passing',
  chance: 'within its rate',
  'too-often': 'FAILS MORE OFTEN THAN DESIGNED',
  unexpected: 'SHOULD NEVER FAIL',
};

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const id = args[0];
  if (!id || id.startsWith('--'))
    throw new UsageError(
      'Usage: pnpm seed-sweep:engine <engine> [--runs 200] [--bases b1,b2,…] [--jobs 2] [--out <folder>]',
    );
  const pkg = enginePackage(id);
  const given = option(args, 'bases');
  if (given !== undefined && option(args, 'runs') !== undefined)
    throw new UsageError('Give --runs or --bases, not both.');
  let bases: number[];
  if (given !== undefined) bases = parseBases(given);
  else bases = drawBases(count(args, 'runs', 200, 100_000));
  const jobs = count(args, 'jobs', 2, 64);
  const stamp = new Date().toISOString().replaceAll(':', '-').slice(0, 19);
  const out = resolve(option(args, 'out') ?? join(ROOT, '.cache/seed-sweep', `${id}-${stamp}`));
  mkdirSync(out, { recursive: true });

  console.log(
    `${pkg.name} ${pkg.version}: ${bases.length} base seeds, ${jobs} at a time, into ${relative(ROOT, out) || out}`,
  );
  const t0 = performance.now();
  let finished = 0;
  const reports = await pool(bases, jobs, async (base) => {
    const r = await runBase(id, base, out);
    finished++;
    if (finished % 10 === 0 || finished === bases.length)
      console.log(
        `  ${finished}/${bases.length} (${((performance.now() - t0) / 1000).toFixed(0)} s)`,
      );
    return r;
  });

  const night = summariseNight(reports, {
    commit: commit(),
    bases,
    engines: [{ engine: id, version: pkg.version }],
  });
  const { rows } = tally([night]);
  const statistical = rows.filter((r) => r.failureRate !== undefined);
  const failed = rows.filter((r) => r.failures > 0);
  const bad = rows.filter((r) => r.verdict === 'too-often' || r.verdict === 'unexpected');

  writeFileSync(
    join(out, 'seed-sweep.json'),
    JSON.stringify(
      {
        engine: id,
        version: pkg.version,
        commit: night.commit,
        generated: night.generated,
        bases,
        problems: night.problems,
        tests: rows,
      },
      null,
      1,
    ) + '\n',
  );

  const runs = night.tests.reduce((s, t) => s + t.runs, 0);
  console.log(
    `\n${night.tests.length} tests, ${runs} test runs over ${bases.length} bases, ${failed.reduce((s, r) => s + r.failures, 0)} failed.`,
  );
  if (statistical.length) {
    console.log('\nStatistical claims (P3-D9):');
    const shared = (claim?: string) => statistical.filter((r) => r.claim === claim).length > 1;
    for (const r of statistical)
      console.log(
        `  ${r.claim && !shared(r.claim) ? r.claim : r.test}: ${r.failures} of ${r.runs} failed, designed rate ${rate(r.failureRate!)}` +
          (r.p === undefined ? '' : `, P(this many or more by chance) = ${r.p.toPrecision(2)}`) +
          ` — ${VERDICT[r.verdict]}`,
      );
  } else console.log('No statistical claims: every test should pass at every base.');
  for (const r of bad) {
    const t = night.tests.find((x) => x.test === r.test)!;
    console.log(`\n${VERDICT[r.verdict]}: ${r.claim ?? r.test} (${r.failures} of ${r.runs})`);
    for (const f of t.failing.slice(0, 5))
      console.log(`  base ${f.base}: ${f.message}\n    ${reproduceCommand(t, f.base)}`);
  }
  for (const p of night.problems) console.log(`\nNo report at base ${p.base}: ${p.message}`);
  console.log(`\nWrote ${relative(ROOT, join(out, 'seed-sweep.json'))}.`);
  if (bad.length || night.problems.length) process.exit(1);
}

await runMain(main);
