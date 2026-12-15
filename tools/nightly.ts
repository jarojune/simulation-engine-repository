/**
 * The nightly random-seed runs (P3-D8): run every engine's tests with random seeds, put the
 * night together as `nightly.json`, open or comment on an issue per failing claim, and add up
 * the failure rates over the nights kept. `.github/workflows/nightly.yml` calls each step; the
 * logic is in packages/verify/src/conformance/nightly.ts, where it is tested.
 *
 *   pnpm nightly bases [--count 10] [--given 1,2,3]
 *       Print the night's base seeds as a JSON array: drawn at random, or the ones given.
 *   pnpm nightly run --base <b> --out <folder> [--engines particle-lab,piston-lab]
 *       Run each engine's tests at base b (SIMENGR_SEEDS=random), writing <engine>.json, the
 *       Vitest JSON report, or <engine>.error.txt where an engine left no report.
 *   pnpm nightly collect --in <folder> --bases <b1,b2,…> --out nightly.json
 *       Read <folder>/nightly-base-<b>/<engine>.json for every base and engine, and write the
 *       night. Prints its Markdown summary, and, in Actions, sets the outputs `failures` and
 *       `problems`.
 *   pnpm nightly issues --nightly nightly.json [--tally tally.json] [--dry-run]
 *       For each failing claim, comment on its open issue (label `nightly`) or open one. Uses
 *       the GitHub CLI; --dry-run prints what it would post.
 *   pnpm nightly:report [--fetch] [--dir <folder>] [--include nightly.json] [--json tally.json]
 *       Add up every nightly.json under the folder (default .cache/nightly), after downloading
 *       the `nightly` artifacts GitHub still keeps (90 days) with --fetch, and print the tally.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  appendFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  type BaseReport,
  NIGHTLY_LABEL,
  type Nightly,
  type NightlyVitestReport,
  type OpenIssue,
  nightMarkdown,
  planIssues,
  summariseNight,
  tally,
  type Tally,
  tallyMarkdown,
} from '../packages/verify/src/conformance/nightly.js';

const ROOT = resolve(import.meta.dirname, '..');
const ENGINES_DIR = join(ROOT, 'engines');
const UINT32 = /^(0|[1-9][0-9]{0,9})$/;

export function fail(message: string): never {
  console.error(message);
  process.exit(2);
}

function option(args: readonly string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = args[i + 1];
  if (v === undefined || v.startsWith('--')) fail(`--${name} needs a value`);
  return v;
}

function required(args: readonly string[], name: string): string {
  return option(args, name) ?? fail(`--${name} is required`);
}

export function parseBases(text: string): number[] {
  const bases = text
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '');
  for (const b of bases)
    if (!UINT32.test(b) || Number(b) > 0xffffffff)
      fail(`base seed "${b}" is not an integer from 0 to 4294967295`);
  if (bases.length === 0) fail('no base seeds');
  return [...new Set(bases.map(Number))];
}

/** Every engine package, by its folder name, which is its id. */
export function engines(): { engine: string; version: string }[] {
  return readdirSync(ENGINES_DIR)
    .filter((d) => existsSync(join(ENGINES_DIR, d, 'package.json')))
    .sort()
    .map((engine) => {
      const pkg = JSON.parse(readFileSync(join(ENGINES_DIR, engine, 'package.json'), 'utf8')) as {
        version: string;
      };
      return { engine, version: pkg.version };
    });
}

export function commit(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

function setOutput(name: string, value: string | number): void {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

function summary(markdown: string): void {
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
}

// ---------------------------------------------------------------------------------------------

function cmdBases(args: string[]): void {
  const given = option(args, 'given');
  if (given?.trim()) {
    console.log(JSON.stringify(parseBases(given)));
    return;
  }
  const count = Number(option(args, 'count') ?? 10);
  if (!Number.isInteger(count) || count < 1 || count > 64) fail('--count must be from 1 to 64');
  const bases = new Set<number>();
  while (bases.size < count) bases.add(randomInt(0, 2 ** 32));
  console.log(JSON.stringify([...bases]));
}

/** An engine's tests can take a few minutes; a run that hangs is cut off here. */
export const ENGINE_TIMEOUT_MS = 20 * 60_000;

/**
 * How to run one engine's tests at base seed `base` (SIMENGR_SEEDS=random, P3-D7), writing
 * Vitest's JSON report to `report`. Vitest exits 1 when a test fails: that is a result. No
 * report is not. `pnpm seed-sweep:engine` runs the same command.
 */
export function engineTestRun(engine: string, base: number, report: string) {
  return {
    command: 'pnpm',
    args: ['exec', 'vitest', 'run', '--reporter=json', `--outputFile.json=${report}`],
    cwd: join(ENGINES_DIR, engine),
    env: { ...process.env, SIMENGR_SEEDS: 'random', SIMENGR_SEED_BASE: String(base) },
  };
}

function cmdRun(args: string[]): void {
  const [base] = parseBases(required(args, 'base'));
  const out = resolve(required(args, 'out'));
  const only = option(args, 'engines')?.split(',');
  mkdirSync(out, { recursive: true });
  for (const { engine } of engines()) {
    if (only && !only.includes(engine)) continue;
    const report = join(out, `${engine}.json`);
    const errorFile = join(out, `${engine}.error.txt`);
    rmSync(report, { force: true });
    rmSync(errorFile, { force: true });
    const t0 = performance.now();
    const run = engineTestRun(engine, base, report);
    const r = spawnSync(run.command, run.args, {
      cwd: run.cwd,
      env: run.env,
      encoding: 'utf8',
      timeout: ENGINE_TIMEOUT_MS,
      maxBuffer: 256 * 1024 * 1024,
    });
    const s = ((performance.now() - t0) / 1000).toFixed(0);
    // Vitest exits 1 when a test fails: that is a result. No report is not.
    if (existsSync(report)) {
      const v = JSON.parse(readFileSync(report, 'utf8')) as {
        numPassedTests?: number;
        numFailedTests?: number;
      };
      console.log(
        `${engine} at base ${base}: ${v.numPassedTests ?? '?'} passed, ${v.numFailedTests ?? '?'} failed (${s} s)`,
      );
    } else {
      const why = r.error
        ? `${r.error.message}${r.signal ? ` (${r.signal})` : ''}`
        : `exit ${r.status}`;
      const text = `${why}\n\n${(r.stderr ?? '').slice(-8000)}\n${(r.stdout ?? '').slice(-4000)}`;
      writeFileSync(errorFile, text);
      console.log(`${engine} at base ${base}: no report, ${why} (${s} s)`);
    }
  }
}

function cmdCollect(args: string[]): void {
  const dir = resolve(required(args, 'in'));
  const out = resolve(required(args, 'out'));
  const bases = parseBases(required(args, 'bases'));
  const all = engines();
  const reports: BaseReport[] = [];
  for (const base of bases) {
    const folder = join(dir, `nightly-base-${base}`);
    for (const { engine } of all) {
      const file = join(folder, `${engine}.json`);
      const errorFile = join(folder, `${engine}.error.txt`);
      if (existsSync(file))
        reports.push({
          engine,
          base,
          report: JSON.parse(readFileSync(file, 'utf8')) as NightlyVitestReport,
        });
      else if (existsSync(errorFile))
        reports.push({ engine, base, error: readFileSync(errorFile, 'utf8') });
      // Neither: the job for that base did not finish; summariseNight lists it as a problem.
    }
  }
  const { GITHUB_RUN_ID: id, GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repo } = process.env;
  const night = summariseNight(reports, {
    commit: commit(),
    ...(id && server && repo && { run: { id, url: `${server}/${repo}/actions/runs/${id}` } }),
    bases,
    engines: all,
  });
  writeFileSync(out, JSON.stringify(night, null, 1) + '\n');
  const failures = night.tests.reduce((s, t) => s + t.failures, 0);
  setOutput('failures', failures);
  setOutput('problems', night.problems.length);
  summary(nightMarkdown(night));
}

function gh(args: string[], input?: string): string {
  return execFileSync('gh', args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    ...(input !== undefined && { input }),
  });
}

function openIssues(): OpenIssue[] {
  const issues: OpenIssue[] = [];
  for (let page = 1; ; page++) {
    const batch = JSON.parse(
      gh([
        'api',
        `repos/{owner}/{repo}/issues?state=open&labels=${NIGHTLY_LABEL}&per_page=100&page=${page}`,
      ]),
    ) as { number: number; body: string | null; pull_request?: unknown }[];
    for (const i of batch) if (!i.pull_request) issues.push({ number: i.number, body: i.body });
    if (batch.length < 100) return issues;
  }
}

function cmdIssues(args: string[]): void {
  const night = JSON.parse(readFileSync(required(args, 'nightly'), 'utf8')) as Nightly;
  const tallyFile = option(args, 'tally');
  const rows = tallyFile ? (JSON.parse(readFileSync(tallyFile, 'utf8')) as Tally).rows : [];
  const dry = args.includes('--dry-run');
  const actions = planIssues(night, dry ? [] : openIssues(), rows);
  if (actions.length === 0) {
    console.log('No failures: no issues to open or comment on.');
    return;
  }
  if (!dry) {
    // Create the label once; GitHub answers 422 when it exists already.
    try {
      gh(
        ['api', 'repos/{owner}/{repo}/labels', '--input', '-'],
        JSON.stringify({
          name: NIGHTLY_LABEL,
          color: 'd4c5f9',
          description: 'A failure in the nightly random-seed runs (P3-D8)',
        }),
      );
    } catch {
      // It exists.
    }
  }
  for (const a of actions) {
    if (dry) {
      console.log(
        `--- ${a.kind === 'create' ? `new issue: ${a.title}` : `comment on #${a.issue}`}\n${a.body}\n`,
      );
      continue;
    }
    if (a.kind === 'create') {
      const r = JSON.parse(
        gh(
          ['api', 'repos/{owner}/{repo}/issues', '--input', '-'],
          JSON.stringify({ title: a.title, body: a.body, labels: [NIGHTLY_LABEL] }),
        ),
      ) as { html_url: string };
      console.log(`Opened ${r.html_url} for ${a.key}`);
    } else {
      const r = JSON.parse(
        gh(
          ['api', `repos/{owner}/{repo}/issues/${a.issue}/comments`, '--input', '-'],
          JSON.stringify({ body: a.body }),
        ),
      ) as { html_url: string };
      console.log(`Commented ${r.html_url} for ${a.key}`);
    }
  }
}

/** The `nightly` artifacts GitHub still keeps, each into <dir>/<run id>/nightly.json. */
function fetchNights(dir: string): void {
  let fetched = 0;
  for (let page = 1; ; page++) {
    let listing: string;
    try {
      listing = gh([
        'api',
        `repos/{owner}/{repo}/actions/workflows/nightly.yml/runs?status=completed&per_page=100&page=${page}`,
      ]);
    } catch (e) {
      // Until nightly.yml is on the default branch, GitHub does not know the workflow.
      if (String((e as { stderr?: string }).stderr).includes('HTTP 404')) {
        console.error('GitHub has no nightly workflow yet: nothing to download.');
        return;
      }
      throw e;
    }
    const { workflow_runs: runs } = JSON.parse(listing) as { workflow_runs: { id: number }[] };
    for (const run of runs) {
      const target = join(dir, String(run.id));
      if (existsSync(join(target, 'nightly.json'))) continue;
      const { artifacts } = JSON.parse(
        gh(['api', `repos/{owner}/{repo}/actions/runs/${run.id}/artifacts?name=nightly`]),
      ) as { artifacts: { expired: boolean }[] };
      if (!artifacts.some((a) => !a.expired)) continue;
      gh(['run', 'download', String(run.id), '--name', 'nightly', '--dir', target]);
      fetched++;
    }
    if (runs.length < 100) break;
  }
  console.error(`Downloaded ${fetched} new nightly artifacts into ${dir}.`);
}

function findNights(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...findNights(path));
    else if (name === 'nightly.json') found.push(path);
  }
  return found;
}

function cmdReport(args: string[]): void {
  const dir = resolve(option(args, 'dir') ?? join(ROOT, '.cache/nightly'));
  if (args.includes('--fetch')) {
    mkdirSync(dir, { recursive: true });
    fetchNights(dir);
  }
  const files = findNights(dir);
  const include = option(args, 'include');
  if (include) files.push(resolve(include));
  // The same night may be both downloaded and included: count each workflow run once.
  const nights = new Map<string, Nightly>();
  for (const f of files) {
    const n = JSON.parse(readFileSync(f, 'utf8')) as Nightly;
    nights.set(n.run?.id ?? f, n);
  }
  const t = tally([...nights.values()]);
  const json = option(args, 'json');
  if (json) writeFileSync(json, JSON.stringify(t, null, 1) + '\n');
  summary(tallyMarkdown(t));
}

const commands: Record<string, (args: string[]) => void> = {
  bases: cmdBases,
  run: cmdRun,
  collect: cmdCollect,
  issues: cmdIssues,
  report: cmdReport,
};

// Run as a command; imported, as by tools/seed-sweep-engine.ts, it only exports.
if (import.meta.url === pathToFileURL(process.argv[1]!).href) {
  const [command, ...rest] = process.argv.slice(2);
  const run = command ? commands[command] : undefined;
  if (!run)
    fail(`Usage: pnpm nightly <${Object.keys(commands).join('|')}> … (see tools/nightly.ts)`);
  run(rest);
}
