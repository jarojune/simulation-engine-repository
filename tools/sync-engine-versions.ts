/**
 * Copies each engine package's version into its manifest and its model card.
 *
 * `changeset version` bumps only package.json. An engine also names its version in
 * `src/manifest.ts` (the manifest's `version`) and in the first line of `MODEL.md`
 * (`` `@simengr/<id>` <version> · engine contract <n> ``), and tests check that all three agree.
 * The release workflow runs this straight after `changeset version`, so the Release PR
 * changes all three together.
 *
 * Usage: pnpm version-packages (changeset version, then this).
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');

/** The manifest's `version: '<x>'`, the first such line in the file. */
const MANIFEST_VERSION = /^(\s*version:\s*')([^']+)(',?)$/m;

function syncEngine(dir: string): string[] {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    name: string;
    version: string;
    private?: boolean;
  };
  const changes: string[] = [];
  // Changesets does not version private packages (an engine before its first release, which
  // may have no manifest or model card yet), so there is nothing to sync.
  if (pkg.private) return changes;

  const manifestFile = join(dir, 'src/manifest.ts');
  const manifest = readFileSync(manifestFile, 'utf8');
  const m = MANIFEST_VERSION.exec(manifest);
  if (!m) throw new Error(`${pkg.name}: no version line in src/manifest.ts`);
  if (m[2] !== pkg.version) {
    changes.push(`src/manifest.ts ${m[2]} → ${pkg.version}`);
    writeFileSync(manifestFile, manifest.replace(MANIFEST_VERSION, `$1${pkg.version}$3`));
  }

  const cardFile = join(dir, 'MODEL.md');
  const card = readFileSync(cardFile, 'utf8');
  const name = pkg.name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  const header = new RegExp('^(`' + name + '` )(\\S+)( · engine contract )', 'm');
  const h = header.exec(card);
  if (!h)
    throw new Error(
      `${pkg.name}: MODEL.md has no "\`${pkg.name}\` <version> · engine contract" line`,
    );
  if (h[2] !== pkg.version) {
    changes.push(`MODEL.md ${h[2]} → ${pkg.version}`);
    writeFileSync(cardFile, card.replace(header, `$1${pkg.version}$3`));
  }

  return changes.map((c) => `${pkg.name}: ${c}`);
}

const engines = readdirSync(join(ROOT, 'engines'), { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(ROOT, 'engines', d.name, 'package.json')))
  .map((d) => join(ROOT, 'engines', d.name));

const changes = engines.flatMap(syncEngine);
for (const c of changes) console.log(c);
if (!changes.length)
  console.log('Every engine’s manifest and model card name its package version.');
