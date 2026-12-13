/**
 * Phase 3, step 0: run thermo-explore's stochastic engine tests with seeds nobody chose
 * (docs/phase-3-plan.md §3, step 0, and P3-D9, P3-D10).
 *
 * Every test picks its seeds by hand: `createRng(5)`. A test can pass at that seed and fail at
 * others, and the nightly random-seed runs of phase 3 would then fail for reasons the move did
 * not cause. This finds those tests before anything moves, with no change to thermo-explore.
 *
 * For each base seed 1…N it runs the four engines' tests in the checkout's own Vitest, with a
 * setup file that wraps `createRng` from `@simengr/kernel`:
 *
 *   createRng(seed)  →  createRng(mix(base, current test name, seed))
 *
 * `mix` is a hash, so seeds that differ in a test stay different, a test that builds two
 * generators from one seed still gets two identical ones, and each test gets seeds of its own.
 * This is the derivation P3-D7 gives `testSeed()`. A failure reproduces from its base seed:
 *
 *   pnpm seed-sweep <checkout> <out folder> --base 17 --runs 1
 *
 * The setup file and config are written into the checkout's `packages/core/node_modules/`,
 * which git ignores, so the checkout's tracked files do not change. The test timeout is raised
 * to 60 s, since two Vitest processes share the machine and a timeout is not what is measured.
 * fast-check (Monte Carlo's property test) already draws a new seed on every run.
 *
 * Writes to the output folder:
 *   runs/base-<n>.json   Vitest's JSON report for each base (kept, so the sweep can resume)
 *   seed-sweep.json      Per test: runs, failures, the failing bases and the first error line
 *
 * Usage: pnpm seed-sweep <thermo-explore checkout> <out folder> [--runs 200] [--base 1] [--jobs 2]
 *        pnpm seed-sweep <thermo-explore checkout> <out folder> --fixed   (the tests' own seeds)
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const ENGINE_TESTS = [
  'src/engines/particle-lab.test.ts',
  'src/engines/piston-lab.test.ts',
  'src/engines/quanta-exchange.test.ts',
  'src/engines/monte-carlo.test.ts',
] as const;

/** FNV-1a over the UTF-16 code units, then murmur3's finaliser: a uint32 seed. */
export function mix(base: number, name: string, seed: number): number {
  const s = `${base}\u0000${name}\u0000${seed}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

const SETUP = `// Written by simulation-engine-repository's tools/phase3-seed-sweep.ts.
import { expect, vi } from 'vitest';

const base = process.env.SEED_SWEEP_BASE;
${mix.toString()}

// vi.mock must sit at the top level; with no base the factory returns the kernel unchanged.
vi.mock('@simengr/kernel', async (importOriginal) => {
  const kernel = await importOriginal();
  if (base === undefined || base === '') return kernel;
  return {
    ...kernel,
    createRng: (seed = 1) =>
      kernel.createRng(mix(Number(base), expect.getState().currentTestName ?? '', seed)),
  };
});
`;

const config = (
  core: string,
) => `// Written by simulation-engine-repository's tools/phase3-seed-sweep.ts.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: ${JSON.stringify(core)},
  test: {
    include: ['src/**/*.test.ts'],
    setupFiles: ['./node_modules/.seed-sweep/setup.js'],
    testTimeout: 60_000,
  },
});
`;

interface Report {
  testResults: {
    name: string;
    message?: string;
    assertionResults: {
      ancestorTitles: string[];
      title: string;
      status: string;
      failureMessages?: string[];
    }[];
  }[];
}

export interface SweepRow {
  test: string;
  runs: number;
  failures: number;
  bases: number[];
  firstError?: string;
}

function runOnce(core: string, config: string, out: string, base: number | null): Promise<void> {
  return new Promise((done, fail) => {
    const env = { ...process.env, SEED_SWEEP_BASE: base === null ? '' : String(base) };
    const child = spawn(
      'pnpm',
      [
        'exec',
        'vitest',
        'run',
        '--config',
        config,
        '--reporter=json',
        `--outputFile=${out}`,
        ...ENGINE_TESTS,
      ],
      { cwd: core, env, stdio: ['ignore', 'ignore', 'pipe'] },
    );
    let err = '';
    child.stderr.on('data', (d: Buffer) => (err += d.toString()));
    // Vitest exits 1 when a test fails; that is a result, not an error. No report is.
    child.on('close', () =>
      existsSync(out) ? done() : fail(new Error(`no report for base ${base}:\n${err}`)),
    );
  });
}

function testName(file: string, a: Report['testResults'][number]['assertionResults'][number]) {
  return [file.slice(file.indexOf('packages/')), ...a.ancestorTitles, a.title].join(' › ');
}

export function summarise(reports: [number, Report][]): SweepRow[] {
  const rows = new Map<string, SweepRow>();
  for (const [base, r] of reports) {
    for (const f of r.testResults) {
      if (f.assertionResults.length === 0 && f.message)
        throw new Error(`base ${base}: ${f.name} did not run: ${f.message}`);
      for (const a of f.assertionResults) {
        const test = testName(f.name, a);
        const row = rows.get(test) ?? { test, runs: 0, failures: 0, bases: [] };
        row.runs++;
        if (a.status === 'failed') {
          row.failures++;
          row.bases.push(base);
          row.firstError ??= (a.failureMessages?.[0] ?? '').split('\n')[0]!.slice(0, 300);
        }
        rows.set(test, row);
      }
    }
  }
  return [...rows.values()].sort((a, b) => a.test.localeCompare(b.test));
}

async function main() {
  const args = process.argv.slice(2);
  const [checkoutArg, outArg] = args;
  const opt = (name: string, dflt: number) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? Number(args[i + 1]) : dflt;
  };
  if (!checkoutArg || !outArg || outArg.startsWith('--')) {
    console.error(
      'Usage: pnpm seed-sweep <thermo-explore checkout> <out folder> [--runs N] [--base B] [--jobs J] [--fixed]',
    );
    process.exit(2);
  }
  const core = join(resolve(checkoutArg), 'packages/core');
  const out = resolve(outArg);
  const fixed = args.includes('--fixed');
  const runs = opt('runs', 200);
  const first = opt('base', 1);
  const jobs = opt('jobs', 2);

  const dir = join(core, 'node_modules/.seed-sweep');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'setup.js'), SETUP);
  const configPath = join(dir, 'vitest.config.mjs');
  writeFileSync(configPath, config(core));
  mkdirSync(join(out, 'runs'), { recursive: true });

  if (fixed) {
    const path = join(out, 'runs/fixed.json');
    await runOnce(core, configPath, path, null);
    const rows = summarise([[0, JSON.parse(readFileSync(path, 'utf8')) as Report]]);
    const failed = rows.filter((r) => r.failures);
    console.log(`Fixed seeds: ${rows.length} tests, ${failed.length} failed.`);
    for (const r of failed) console.log(`  ${r.test}: ${r.firstError}`);
    return;
  }

  const bases = Array.from({ length: runs }, (_, i) => first + i);
  const todo = bases.filter((b) => !existsSync(join(out, `runs/base-${b}.json`)));
  console.log(`${bases.length} bases, ${bases.length - todo.length} already done, ${jobs} jobs.`);
  const t0 = performance.now();
  let done = 0;
  const worker = async () => {
    for (let b = todo.shift(); b !== undefined; b = todo.shift()) {
      await runOnce(core, configPath, join(out, `runs/base-${b}.json`), b);
      done++;
      const min = (performance.now() - t0) / 60_000;
      console.log(`base ${b} done (${done} this session, ${min.toFixed(1)} min)`);
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));

  const reports: [number, Report][] = bases.map((b) => [
    b,
    JSON.parse(readFileSync(join(out, `runs/base-${b}.json`), 'utf8')) as Report,
  ]);
  const rows = summarise(reports);
  writeFileSync(
    join(out, 'seed-sweep.json'),
    JSON.stringify({ bases: [first, first + runs - 1], tests: rows }, null, 1) + '\n',
  );
  const failing = rows.filter((r) => r.failures);
  console.log(
    `${rows.length} tests × ${runs} bases: ${failing.length} tests failed at least once.`,
  );
  for (const r of failing)
    console.log(`  ${r.failures}/${r.runs}  ${r.test}\n        ${r.firstError ?? ''}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]!).href) await main();
