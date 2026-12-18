/**
 * Scaffold a new engine package from the template engine (phase 4, step 7b; P4-D12).
 *
 *   pnpm new-engine <id> --title "<Title>"
 *
 * Writes `engines/<id>/` from `tools/templates/engine/`: package.json (private), the
 * tsconfigs, vitest.config.ts, the engine, its manifest, its golden cases (src/cases.ts), its
 * unit of cost (src/cost.ts), the contract test, a claims test, MODEL.md with every section and
 * the physics review pending, README.md and LICENSE. The engine starts as the template's damped
 * harmonic oscillator under the new id, passing its tests, so each step of
 * docs/engine-authoring.md starts from something that works. Then run `pnpm install`, so the
 * workspace links the new package.
 *
 * The template's files carry three placeholders, in file names and contents:
 *   __ENGINE_ID__      the id, lower-case words joined by hyphens: pipe-network
 *   __ENGINE_TITLE__   the title: Pipe Network
 *   __engineExport__   the engine's export, the id in camel case: pipeNetwork
 *
 * A CI job generates a throwaway engine with this and puts it through every tool, so the
 * template cannot drift from the contract or the tools.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const ROOT = resolve(import.meta.dirname, '..');
export const TEMPLATE = join(ROOT, 'tools/templates/engine');

const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** The engine's export: the id in camel case, `pipe-network` → `pipeNetwork`. */
export function exportName(id: string): string {
  return id.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
}

/** Why an id or title cannot be used, or undefined when both can. */
export function problemWith(id: string, title: string): string | undefined {
  if (!ID.test(id))
    return `"${id}" is not an engine id: lower-case words joined by hyphens, starting with a letter`;
  if (!title.trim()) return 'the title is empty';
  if (/['\\\n`]/.test(title)) return 'the title may not contain quotes, backslashes or newlines';
  if (existsSync(join(ROOT, 'engines', id))) return `engines/${id} exists already`;
  return undefined;
}

/**
 * Replace the three placeholders. Prettier rewrites `__ENGINE_ID__` and `__ENGINE_TITLE__` in
 * the template's Markdown as bold text, `**ENGINE_ID**`, so that form is replaced too (found by
 * Vibration Lab, phase 5 step 1: its model card was generated with the placeholder in its title).
 */
export function fill(text: string, id: string, title: string): string {
  return text
    .replaceAll('**ENGINE_ID**', id)
    .replaceAll('**ENGINE_TITLE**', title)
    .replaceAll('__ENGINE_ID__', id)
    .replaceAll('__ENGINE_TITLE__', title)
    .replaceAll('__engineExport__', exportName(id));
}

/** Every file under a folder, as paths relative to it. */
function files(dir: string, base = dir): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path, base) : [relative(base, path)];
    });
}

/** Write the package for `id` into `target`; returns the files written, relative to it. */
export function scaffold(id: string, title: string, target: string): string[] {
  const written: string[] = [];
  for (const file of files(TEMPLATE)) {
    const out = join(target, fill(file, id, title));
    mkdirSync(join(out, '..'), { recursive: true });
    writeFileSync(out, fill(readFileSync(join(TEMPLATE, file), 'utf8'), id, title));
    written.push(relative(target, out));
  }
  return written;
}

function main(): void {
  const args = process.argv.slice(2);
  const id = args[0];
  const at = args.indexOf('--title');
  const title = at >= 0 ? args[at + 1] : undefined;
  if (!id || id.startsWith('--') || title === undefined) {
    console.error('Usage: pnpm new-engine <id> --title "<Title>"');
    process.exit(2);
  }
  const problem = problemWith(id, title);
  if (problem) {
    console.error(problem);
    process.exit(2);
  }
  const target = join(ROOT, 'engines', id);
  const written = scaffold(id, title, target);
  // Prettier, so the names that replaced the placeholders are wrapped as the checks expect.
  // On Windows pnpm is a .cmd script, which only a shell can run; the shell needs the path quoted.
  const windows = process.platform === 'win32';
  execFileSync(
    'pnpm',
    ['exec', 'prettier', '--log-level', 'warn', '--write', windows ? `"${target}"` : target],
    { cwd: ROOT, stdio: 'inherit', shell: windows },
  );
  console.log(`Wrote engines/${id}/ (${written.length} files): ${written.join(', ')}.`);
  console.log(`
Next:
  pnpm install                                   link the new package into the workspace
  pnpm --filter @simengr/${id} test        its tests pass as generated
Then follow docs/engine-authoring.md from section 4: replace the oscillator with the new
physics, its manifest, cases, claims and model card. Once the claims pass:
  pnpm seed-sweep:engine ${id} --runs 200   statistical claims against their designed rates
  pnpm cost:engine ${id}                    the manifest's cost block
  pnpm golden:record ${id}                  golden traces, from a commit that holds the engine`);
}

if (import.meta.url === pathToFileURL(process.argv[1]!).href) main();
