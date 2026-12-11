/**
 * Phase 1, step 0: record what "unchanged" means before anything moves
 * (docs/phase-1-plan.md §3, step 0, and the gate checklist in §4).
 *
 * Reads a thermo-explore checkout in which `pnpm test`, `pnpm report:tests` and `pnpm build`
 * have run, and writes three files to the output folder:
 *
 *   tests.txt     One line per test, sorted: `file › describe › … › test<TAB>status`.
 *                 Paths are relative to the repository root.
 *   tags.txt      Test count per `@concept:` and `@eq:` tag, from the site's test report.
 *   page-js.txt   Per built page: the JS it loads up front (inline scripts plus every module
 *                 reachable by static imports) and the JS it can load in total (adding
 *                 dynamic imports and lazily hydrated islands), raw and gzipped bytes.
 *   chunks.txt    Every built JS chunk, hash stripped from its name, raw and gzipped bytes.
 *                 Pages share chunks, so this is where a size change shows which code moved.
 *
 * Usage: pnpm baseline <thermo-explore checkout> <output folder>
 * Run it again on later states (or on the merged reports) to compare against the baseline.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const [checkoutArg, outArg] = process.argv.slice(2);
if (!checkoutArg || !outArg) {
  console.error('Usage: pnpm baseline <thermo-explore checkout> <output folder>');
  process.exit(2);
}
const CHECKOUT = resolve(checkoutArg);
const OUT = resolve(outArg);

// ── Test inventory ──────────────────────────────────────────────────────────────────────

interface VitestReport {
  testResults: {
    name: string;
    assertionResults: { ancestorTitles: string[]; title: string; status: string }[];
  }[];
}

function testInventory(): string[] {
  const dir = join(CHECKOUT, 'reports');
  if (!existsSync(dir)) throw new Error(`${dir} is missing: run \`pnpm test\` first.`);
  const lines: string[] = [];
  for (const f of readdirSync(dir).filter((n) => /^vitest-.*\.json$/.test(n))) {
    const report = JSON.parse(readFileSync(join(dir, f), 'utf8')) as VitestReport;
    for (const file of report.testResults) {
      const path = relative(CHECKOUT, file.name);
      for (const a of file.assertionResults) {
        lines.push(`${[path, ...a.ancestorTitles, a.title].join(' › ')}\t${a.status}`);
      }
    }
  }
  return lines.sort();
}

// ── Tag counts ──────────────────────────────────────────────────────────────────────────

interface SiteReport {
  concepts: Record<string, unknown[]>;
  equations: Record<string, unknown[]>;
}

function tagCounts(): string[] {
  const path = join(CHECKOUT, 'apps/site/src/data/test-report.json');
  if (!existsSync(path)) throw new Error(`${path} is missing: run \`pnpm report:tests\` first.`);
  const report = JSON.parse(readFileSync(path, 'utf8')) as SiteReport;
  const lines: string[] = [];
  for (const [kind, bucket] of [
    ['concept', report.concepts],
    ['eq', report.equations],
  ] as const) {
    for (const id of Object.keys(bucket).sort())
      lines.push(`@${kind}:${id}\t${bucket[id]!.length}`);
  }
  return lines;
}

// ── JS per page ─────────────────────────────────────────────────────────────────────────

const DIST = join(CHECKOUT, 'apps/site/dist');
// Minified output quotes module specifiers with ", ' or `.
const STATIC_IMPORT =
  /(?:import|export)\s*(?:[\w*{}\s,$]+from\s*)?["'`](\.{1,2}\/[^"'`]+\.js)["'`]/g;
const DYNAMIC_IMPORT = /import\(\s*["'`](\.{1,2}\/[^"'`]+\.js)["'`]\s*\)/g;

const imports = new Map<string, { staticDeps: string[]; dynamicDeps: string[] }>();
function moduleImports(file: string) {
  let entry = imports.get(file);
  if (!entry) {
    const code = readFileSync(file, 'utf8');
    const dir = join(file, '..');
    const all = (re: RegExp) => [...code.matchAll(re)].map((m) => resolve(dir, m[1]!));
    entry = { staticDeps: all(STATIC_IMPORT), dynamicDeps: all(DYNAMIC_IMPORT) };
    imports.set(file, entry);
  }
  return entry;
}

/** Every module reachable from `roots`, following static imports and, if asked, dynamic ones. */
function closure(roots: string[], followDynamic: boolean): Set<string> {
  const seen = new Set<string>();
  const stack = [...roots];
  while (stack.length > 0) {
    const file = stack.pop()!;
    if (seen.has(file) || !existsSync(file)) continue;
    seen.add(file);
    const { staticDeps, dynamicDeps } = moduleImports(file);
    stack.push(...staticDeps, ...(followDynamic ? dynamicDeps : []));
  }
  return seen;
}

const sizes = new Map<string, { raw: number; gzip: number }>();
function size(file: string) {
  let s = sizes.get(file);
  if (!s) {
    const buf = readFileSync(file);
    s = { raw: buf.length, gzip: gzipSync(buf, { level: 9 }).length };
    sizes.set(file, s);
  }
  return s;
}

function htmlPages(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return htmlPages(path);
    return name.endsWith('.html') ? [path] : [];
  });
}

function pageJs(): string[] {
  if (!existsSync(DIST)) throw new Error(`${DIST} is missing: run \`pnpm build\` first.`);
  const lines = ['page\tinitial raw\tinitial gzip\ttotal raw\ttotal gzip\tmodules'];
  for (const page of htmlPages(DIST).sort()) {
    const html = readFileSync(page, 'utf8');
    const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
      .map((m) => m[1]!)
      .filter((code) => code.trim() && !/^\s*\{/.test(code)); // skip JSON-LD and data blobs
    const inlineRaw = inline.reduce((n, code) => n + Buffer.byteLength(code), 0);
    const inlineGzip = inline.reduce((n, code) => n + gzipSync(code, { level: 9 }).length, 0);

    // Modules the HTML names: <script src>, modulepreload links, and island
    // component-url / renderer-url attributes (loaded when the island hydrates).
    const named = [...html.matchAll(/["'](\/_astro\/[^"']+\.js)["']/g)].map((m) =>
      join(DIST, m[1]!),
    );
    const eager = [
      ...html.matchAll(
        /<(?:script[^>]*\bsrc|link[^>]*rel="modulepreload"[^>]*href)="(\/_astro\/[^"]+\.js)"/g,
      ),
    ].map((m) => join(DIST, m[1]!));

    const initial = closure(eager, false);
    const total = closure(named, true);
    const sum = (set: Set<string>, key: 'raw' | 'gzip') =>
      [...set].reduce((n, f) => n + size(f)[key], 0);
    lines.push(
      [
        relative(DIST, page),
        inlineRaw + sum(initial, 'raw'),
        inlineGzip + sum(initial, 'gzip'),
        inlineRaw + sum(total, 'raw'),
        inlineGzip + sum(total, 'gzip'),
        total.size,
      ].join('\t'),
    );
  }
  return lines;
}

function chunks(): string[] {
  const dir = join(DIST, '_astro');
  const lines = ['chunk\traw\tgzip'];
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    const { raw, gzip } = size(join(dir, name));
    lines.push([name.replace(/[.-][\w-]{8}\.js$/, '.js'), raw, gzip].join('\t'));
  }
  return [lines[0]!, ...lines.slice(1).sort()];
}

// ── Write ───────────────────────────────────────────────────────────────────────────────

mkdirSync(OUT, { recursive: true });
const tests = testInventory();
const tags = tagCounts();
const pages = pageJs();
writeFileSync(join(OUT, 'tests.txt'), tests.join('\n') + '\n');
writeFileSync(join(OUT, 'tags.txt'), tags.join('\n') + '\n');
writeFileSync(join(OUT, 'page-js.txt'), pages.join('\n') + '\n');
writeFileSync(join(OUT, 'chunks.txt'), chunks().join('\n') + '\n');

const byStatus = new Map<string, number>();
for (const line of tests) {
  const status = line.slice(line.lastIndexOf('\t') + 1);
  byStatus.set(status, (byStatus.get(status) ?? 0) + 1);
}
console.log(
  `${tests.length} tests (${[...byStatus].map(([s, n]) => `${n} ${s}`).join(', ')}), ` +
    `${tags.length} tags, ${pages.length - 1} pages → ${relative(process.cwd(), OUT) || '.'}`,
);
