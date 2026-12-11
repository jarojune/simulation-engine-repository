/**
 * Writes an engine's `verification/verification.json` (P2-D6) from the Vitest JSON report its
 * tests just wrote: which conformance checks and claims passed, with the measured errors. The
 * file ships in the package. Run from the engine's folder, after its tests (each engine's
 * `test` script does this):
 *
 *   tsx ../../tools/verification.ts
 *
 * The commit is GITHUB_SHA in CI, or the checkout's HEAD.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeVerification } from '../packages/verify/src/conformance/verification.js';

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

const v = writeVerification(
  join(dir, 'verification', `vitest-${engine}.json`),
  join(dir, 'verification', 'verification.json'),
  { engine, version: pkg.version, commit: commit(), root: dir },
);
const { claims, claimsPassed, checks, checksPassed, checksSkipped } = v.summary;
console.log(
  `${engine} ${pkg.version}: ${claimsPassed}/${claims} claims and ${checksPassed}/${checks - checksSkipped} applicable conformance checks passed (${checksSkipped} not applicable) → verification/verification.json`,
);
if (claims === 0 || checks === 0) {
  console.error('No claims or no conformance checks in the report: is the engine tested?');
  process.exit(1);
}
if (claimsPassed !== claims || checksPassed + checksSkipped !== checks) process.exit(1);
