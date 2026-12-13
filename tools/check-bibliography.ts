/**
 * Checks the shared bibliography against the engines that cite it (P2-D9, admission criteria):
 * every key an engine's manifest cites is in `bibliography/references.ts`, each engine cites
 * at least two entries, every entry is cited by some engine, and every entry has the fields
 * its kind needs. Part of `pnpm verify`; the DOI check against Crossref is
 * `pnpm check:references`, run by hand.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { type EngineManifest, isEngineV2 } from '../packages/kernel/src/index.js';
import type { Engine } from '../packages/kernel/src/index.js';
import { REFERENCES, type Reference } from '../bibliography/references.js';

const root = join(import.meta.dirname, '..');
const problems: string[] = [];
const cited = new Set<string>();
const refs = REFERENCES as Record<string, Reference>;
const skipped: string[] = [];

for (const id of readdirSync(join(root, 'engines')).sort()) {
  const dir = join(root, 'engines', id);
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    exports: Record<string, string>;
    private?: boolean;
  };
  const mod = (await import(pathToFileURL(join(dir, pkg.exports['.']!)).href)) as Record<
    string,
    unknown
  >;
  const manifests = Object.values(mod)
    .filter(
      (x): x is Engine<Record<string, number>, unknown> =>
        typeof x === 'object' && x !== null && 'step' in x && isEngineV2(x as never),
    )
    .map((e) => (e as unknown as { manifest: EngineManifest }).manifest);
  // An engine imported but not yet on contract v2 (phase 3, steps 4 and 5) cites nothing yet;
  // it is still private, so it cannot be released like that.
  if (manifests.length === 0 && pkg.private) {
    skipped.push(id);
    continue;
  }
  if (manifests.length !== 1) {
    problems.push(`engines/${id}: exports ${manifests.length} contract v2 engines, not 1`);
    continue;
  }
  const m = manifests[0]!;
  if (m.references.length < 2)
    problems.push(`${m.id}: cites ${m.references.length} references; the minimum is 2`);
  for (const c of m.references) {
    cited.add(c.key);
    if (!refs[c.key]) problems.push(`${m.id}: cites "${c.key}", which is not in the bibliography`);
  }
}

for (const [key, r] of Object.entries(refs)) {
  if (!cited.has(key)) problems.push(`bibliography: "${key}" is cited by no engine`);
  if (!r.authors.length || !r.title.trim())
    problems.push(`bibliography: "${key}" lacks authors or a title`);
  if (r.kind === 'article' && !(r.journal && r.volume && r.pages && r.doi && r.year))
    problems.push(`bibliography: article "${key}" needs a journal, volume, pages, year and DOI`);
  if (r.kind === 'book' && !(r.publisher && r.year))
    problems.push(`bibliography: book "${key}" needs a publisher and a year`);
  if (r.kind === 'web' && !r.url) problems.push(`bibliography: web entry "${key}" needs a URL`);
  if (r.needsChecking !== undefined && !r.needsChecking.trim())
    problems.push(`bibliography: "${key}" has an empty needsChecking; say what needs checking`);
}

if (problems.length) {
  console.error(`${problems.length} problem(s):\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
}
console.log(
  `Bibliography: ${Object.keys(refs).length} entries, all cited; every engine's citations resolve.`,
);
if (skipped.length)
  console.log(`Not yet on contract v2, so not checked: ${skipped.join(', ')} (private).`);
const unchecked = Object.entries(refs).filter(([, r]) => r.needsChecking);
if (unchecked.length) {
  console.log(`${unchecked.length} marked as needing checking:`);
  for (const [key, r] of unchecked) console.log(`  - ${key}: ${r.needsChecking}`);
}
