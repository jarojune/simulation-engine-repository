/**
 * Checks the package table in the README against the packages themselves: every public
 * package under `packages/` and `engines/` has a row, and each row's version is the one in
 * its `package.json`. Rows marked `planned` are left alone, and so are private packages, which
 * are not published yet. Part of `pnpm verify`.
 *
 * `--fix` rewrites the versions in place; Prettier then realigns the table.
 * `pnpm version-packages` runs both after `changeset version`, so the Release PR updates the
 * README with the packages.
 *
 * Usage: tsx tools/check-readme.ts [--fix]
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const README = join(ROOT, 'README.md');
const fix = process.argv.includes('--fix');

/** Public packages, by name, with their versions. */
const versions = new Map<string, string>();
for (const group of ['packages', 'engines']) {
  for (const id of readdirSync(join(ROOT, group)).sort()) {
    const file = join(ROOT, group, id, 'package.json');
    if (!existsSync(file)) continue;
    const pkg = JSON.parse(readFileSync(file, 'utf8')) as {
      name: string;
      version: string;
      private?: boolean;
    };
    if (!pkg.private) versions.set(pkg.name, pkg.version);
  }
}

/** A table row: `` | `@simengr/<name>` | contents | version | phase | ``. */
const ROW = /^(\|\s*`(@simengr\/[a-z0-9-]+)`\s*\|[^|]*\|\s*)([^|\s]+)(\s*\|.*)$/;

const problems: string[] = [];
const seen = new Set<string>();
const lines = readFileSync(README, 'utf8').split('\n');
const out = lines.map((line) => {
  const m = ROW.exec(line);
  if (!m) return line;
  const [, head, name, version, tail] = m as unknown as [string, string, string, string, string];
  if (version === 'planned') return line;
  seen.add(name);
  const actual = versions.get(name);
  if (actual === undefined) {
    problems.push(`${name}: the README gives ${version}, but no public package has that name`);
    return line;
  }
  if (actual === version) return line;
  if (!fix) {
    problems.push(`${name}: the README gives ${version}, package.json gives ${actual}`);
    return line;
  }
  return head + actual + tail;
});

for (const name of versions.keys()) {
  if (!seen.has(name)) problems.push(`${name}: published, but missing from the README's table`);
}

if (fix) writeFileSync(README, out.join('\n'));

if (problems.length > 0) {
  console.error('README package table:');
  for (const p of problems) console.error(`  ${p}`);
  console.error(
    fix
      ? 'Versions were fixed; the problems above need a hand edit.'
      : 'Run `tsx tools/check-readme.ts --fix` to copy the versions across.',
  );
  process.exit(1);
}
console.log(`README package table matches ${versions.size} public packages.`);
