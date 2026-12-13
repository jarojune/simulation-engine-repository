/**
 * Writes an engine's `verification/verification.json` (P2-D6) from the Vitest JSON report its
 * tests just wrote: which conformance checks and claims passed, with the measured errors. The
 * file ships in the package. Run from the engine's folder, after its tests (each engine's
 * `test` script does this):
 *
 *   tsx ../../tools/verification.ts
 *
 * The commit is GITHUB_SHA in CI, or the checkout's HEAD. The seed mode is the one the claims
 * recorded, or SIMENGR_SEEDS and SIMENGR_SEED_BASE when both are set (P3-D7).
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeVerification } from '../packages/verify/src/conformance/verification.js';
import { seedMode } from '../packages/verify/src/seeds/seeds.js';

const dir = process.cwd();
const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
  name: string;
  version: string;
};
const engine = pkg.name.replace(/^@simengr\//, '');

function commit(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

// A base drawn by the global setup is known only to the test run, and reaches this through the
// claims; a base given in the environment is known here too.
const random = process.env.SIMENGR_SEEDS === 'random';
const given = random && process.env.SIMENGR_SEED_BASE ? seedMode() : undefined;
const v = writeVerification(
  join(dir, 'verification', `vitest-${engine}.json`),
  join(dir, 'verification', 'verification.json'),
  { engine, version: pkg.version, commit: commit(), root: dir, ...(given && { seeds: given }) },
);
if (random && v.seeds.mode !== 'random') {
  console.error('SIMENGR_SEEDS is random, but no claim recorded a base seed');
  process.exit(1);
}
const { claims, claimsPassed, checks, checksPassed, checksSkipped } = v.summary;
const seeds = v.seeds.mode === 'random' ? `, random seeds from base ${v.seeds.base}` : '';
console.log(
  `${engine} ${pkg.version}${seeds}: ${claimsPassed}/${claims} claims and ${checksPassed}/${checks - checksSkipped} applicable conformance checks passed (${checksSkipped} not applicable) → verification/verification.json`,
);
if (claims === 0 || checks === 0) {
  console.error('No claims or no conformance checks in the report: is the engine tested?');
  process.exit(1);
}
if (claimsPassed !== claims || checksPassed + checksSkipped !== checks) process.exit(1);
