/**
 * Reads what a page needs from an engine package's folder: package.json,
 * verification/verification.json, CHANGELOG.md and golden/<id>.json. Runs at build time, in
 * Node. The folder is found through the package's own `./package.json` export, so this works
 * for a workspace package and for an installed one alike.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { EngineSources } from './page.ts';

// Resolve from the gallery's own folder: during `astro build` this module is bundled, so
// import.meta.url is not where the source file lives.
const require = createRequire(join(process.cwd(), 'package.json'));

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

export function packageDir(packageName: string): string {
  return dirname(require.resolve(`${packageName}/package.json`));
}

export function readEngineSources(
  packageName: string,
  module: Readonly<Record<string, unknown>>,
): EngineSources {
  const dir = packageDir(packageName);
  const pkg = readJson(join(dir, 'package.json')) as EngineSources['pkg'];
  const id = packageName.replace(/^@simengr\//, '');
  const verificationFile = join(dir, 'verification', 'verification.json');
  const changelogFile = join(dir, 'CHANGELOG.md');
  const goldenFile = join('golden', `${id}.json`);
  const goldenPath = join(dir, goldenFile);
  return {
    packageName,
    module,
    pkg,
    verification: existsSync(verificationFile) ? readJson(verificationFile) : undefined,
    ...(existsSync(changelogFile) && { changelog: readFileSync(changelogFile, 'utf8') }),
    ...(existsSync(goldenPath) && {
      golden: {
        file: goldenFile,
        sha256: createHash('sha256').update(readFileSync(goldenPath)).digest('hex'),
        data: readJson(goldenPath),
      },
    }),
  };
}
