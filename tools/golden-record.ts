/**
 * Record or check a new engine's golden traces from this repository (phase 4, step 7b; P4-D12,
 * amending ADR 0017).
 *
 *   pnpm golden:record <engine>            record golden/<engine>.json
 *   pnpm golden:record <engine> --check    rerun and compare with the recorded traces
 *
 * Runs the engine as it is in this checkout over the cases in its `src/cases.ts`, at seeds 1, 2
 * and 3, with verify's `recordGolden`: the same driver and hashing as `pnpm golden` and
 * `pnpm golden:phase3`, and as the conformance suite's golden check. The file's `source` is
 * `jarojune/simulation-engine-repository@<commit>`, the commit checked out.
 *
 * Record once the claims pass and before the physics review, so the reviewed numbers are the
 * ones pinned. Recording refuses while the engine's folder has changes that are not committed
 * (other than its golden/ folder): `source` must name a commit that holds the code that
 * produced the traces. A change to recorded traces needs a minor release whose changelog names
 * the claims re-verified (ADR 0017).
 *
 * The six engines from thermo-explore have no `src/cases.ts`. Their recordings began as
 * thermo-explore's baselines, which `pnpm golden` and `pnpm golden:phase3` still check against
 * thermo-explore itself. For them this reruns the recording's own runs (the case, the seed and
 * the observables of each trace), so when a change in the numbers has been accepted, such as the
 * kernel's exact maths (phase 4, step 1; P4-D9), a new recording differs only in the traces
 * that moved.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  type AnyEngineV2,
  type GoldenFile,
  compareGolden,
  recordGolden,
  traceCase,
} from '../packages/verify/src/conformance/index.js';
import { ROOT, UsageError, enginePackage, loadCases, loadEngine, runMain } from './engine-tools.js';

export const SEEDS = [1, 2, 3] as const;
export const REPOSITORY = 'jarojune/simulation-engine-repository';

function git(args: string[]): string {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
}

/** Changes git sees in the engine's folder, outside golden/ and the ignored verification/. */
export function uncommitted(dir: string): string[] {
  const rel = relative(ROOT, dir);
  return git([
    'status',
    '--porcelain',
    '--untracked-files=all',
    '--',
    rel,
    `:(exclude)${rel}/golden`,
  ])
    .split('\n')
    .filter((l) => l.trim() !== '');
}

/** Run a recording's traces again, hashing the observables each one recorded. */
export function repeatGolden(engine: AnyEngineV2, old: GoldenFile, source: string): GoldenFile {
  const traces = old.traces.map((t) => {
    const keys = Object.keys(t.final);
    const { name, params, steps, every, events, model } = t;
    const c = { name, params, steps, every, events, ...(model === undefined ? {} : { model }) };
    const again = traceCase(engine, c, t.seed, keys);
    const final = Object.fromEntries(keys.map((k) => [k, again.final[k]!]));
    return { ...again, final };
  });
  return { engine: engine.id, source, node: process.version, hash: 'sha256', traces };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const id = args.find((a) => !a.startsWith('--'));
  const check = args.includes('--check');
  const unknown = args.filter((a) => a.startsWith('--') && a !== '--check');
  if (!id || unknown.length) throw new UsageError('Usage: pnpm golden:record <engine> [--check]');

  const pkg = enginePackage(id);
  const cases = await loadCases(pkg);
  const path = join(pkg.dir, 'golden', `${id}.json`);
  if (!cases && !existsSync(path))
    throw new UsageError(
      `engines/${id} has neither src/cases.ts nor a recording to repeat. A new engine lists its ` +
        'golden cases in src/cases.ts (P4-D12).',
    );
  const engine = await loadEngine(pkg);

  if (!check) {
    const dirty = uncommitted(pkg.dir);
    if (dirty.length)
      throw new UsageError(
        `engines/${id} has changes that are not committed, so no commit holds the code the ` +
          `traces would come from. Commit them first:\n${dirty.map((l) => `  ${l}`).join('\n')}`,
      );
  }
  const commit = git(['rev-parse', 'HEAD']);
  const t0 = performance.now();
  const source = `${REPOSITORY}@${commit}`;
  const file = cases
    ? recordGolden(engine, cases, { seeds: SEEDS, source })
    : repeatGolden(engine, JSON.parse(readFileSync(path, 'utf8')) as GoldenFile, source);
  const ms = Math.round(performance.now() - t0);

  // A deterministic engine gives the same trace at every seed; a stochastic one should not.
  const bySeed = new Map<string, Set<string>>();
  for (const t of file.traces) {
    const set = bySeed.get(t.name) ?? new Set<string>();
    set.add(t.checkpoints.map((c) => c.obs + c.snapshot).join());
    bySeed.set(t.name, set);
  }
  const same = [...bySeed].filter(([, s]) => s.size < SEEDS.length).map(([n]) => n);
  console.log(
    `${id}: ${file.traces.length} traces (${bySeed.size} cases × ${SEEDS.length} seeds) in ${ms} ms; ` +
      (same.length === 0
        ? 'every case differs by seed.'
        : same.length === bySeed.size
          ? 'no case depends on the seed (a deterministic engine).'
          : `the same at every seed: ${same.join(', ')}.`),
  );

  if (check) {
    if (!existsSync(path))
      throw new UsageError(`${relative(ROOT, path)} is missing: record first.`);
    const expected = JSON.parse(readFileSync(path, 'utf8')) as GoldenFile;
    const problems = compareGolden(expected, file);
    const extra = file.traces.length - expected.traces.length;
    if (extra > 0)
      problems.push(
        `${id}: src/cases.ts has ${extra} more trace${extra > 1 ? 's' : ''} than the recording: re-record`,
      );
    if (problems.length) {
      console.error(problems.join('\n'));
      process.exit(1);
    }
    console.log(`Every golden trace matches (recorded from ${expected.source}).`);
    return;
  }
  mkdirSync(join(pkg.dir, 'golden'), { recursive: true });
  writeFileSync(path, JSON.stringify(file, null, 1) + '\n');
  console.log(`Recorded from ${file.source} → ${relative(ROOT, path)}`);
}

await runMain(main);
