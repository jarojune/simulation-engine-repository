/**
 * What the tools for new engines share (phase 4, step 7b; P4-D12): finding an engine package in
 * this repository and loading its engine, its golden cases and its unit of cost from source.
 * Used by golden-record.ts, cost-engine.ts and seed-sweep-engine.ts.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isEngineV2 } from '../packages/kernel/src/index.js';
import type { AnyEngineV2, RunCase } from '../packages/verify/src/conformance/index.js';

export const ROOT = resolve(import.meta.dirname, '..');
export const ENGINES_DIR = join(ROOT, 'engines');

export interface EnginePackage {
  readonly id: string;
  readonly dir: string;
  readonly name: string;
  readonly version: string;
  readonly private: boolean;
  /** The workspace entry point, from `exports['.']`. */
  readonly entry: string;
}

/** Every engine package, by its folder name, which is its id. */
export function enginePackages(): EnginePackage[] {
  return readdirSync(ENGINES_DIR)
    .filter((d) => existsSync(join(ENGINES_DIR, d, 'package.json')))
    .sort()
    .map((id) => enginePackage(id));
}

export function enginePackage(id: string): EnginePackage {
  const dir = join(ENGINES_DIR, id);
  const file = join(dir, 'package.json');
  if (!existsSync(file)) {
    const known = readdirSync(ENGINES_DIR).filter((d) =>
      existsSync(join(ENGINES_DIR, d, 'package.json')),
    );
    throw new UsageError(`No engine "${id}" in engines/. The engines are: ${known.join(', ')}.`);
  }
  const pkg = JSON.parse(readFileSync(file, 'utf8')) as {
    name: string;
    version: string;
    private?: boolean;
    exports: Record<string, string>;
  };
  return {
    id,
    dir,
    name: pkg.name,
    version: pkg.version,
    private: pkg.private === true,
    entry: join(dir, pkg.exports['.']!),
  };
}

/** A mistake in how a tool was called: printed without a stack, exit status 2. */
export class UsageError extends Error {}

/** The package's contract v2 engine: the one export that is an engine with this id. */
export async function loadEngine(pkg: EnginePackage): Promise<AnyEngineV2> {
  const mod = (await import(pathToFileURL(pkg.entry).href)) as Record<string, unknown>;
  const found = Object.values(mod).filter(
    (x): x is AnyEngineV2 =>
      typeof x === 'object' &&
      x !== null &&
      'step' in x &&
      isEngineV2(x as never) &&
      (x as { id?: unknown }).id === pkg.id,
  );
  if (found.length !== 1)
    throw new UsageError(
      `${pkg.entry} exports ${found.length} contract v2 engines with id "${pkg.id}", not 1.`,
    );
  return found[0]!;
}

/**
 * The engine's golden cases, from `src/cases.ts` (export `cases`), or undefined when it has
 * none: the six engines from thermo-explore keep their cases in their tests and their traces
 * from thermo-explore (P4-D12).
 */
export async function loadCases(pkg: EnginePackage): Promise<readonly RunCase[] | undefined> {
  const file = join(pkg.dir, 'src/cases.ts');
  if (!existsSync(file)) return undefined;
  const mod = (await import(pathToFileURL(file).href)) as { cases?: readonly RunCase[] };
  if (!Array.isArray(mod.cases) || mod.cases.length === 0)
    throw new UsageError(`${file} must export a non-empty array \`cases\`.`);
  return mod.cases;
}

/** The unit of work a step does (`src/cost.ts`, export `cost`): what the manifest's `per` counts. */
export interface CostUnit {
  readonly per: string;
  /** Units one step does at these params, and at this model for an engine that takes one. */
  count(params: Readonly<Record<string, number>>, model?: unknown): number;
}

/** The engine's unit of cost, or one step when it has no `src/cost.ts`. */
export async function loadCostUnit(pkg: EnginePackage): Promise<CostUnit & { declared: boolean }> {
  const file = join(pkg.dir, 'src/cost.ts');
  if (!existsSync(file)) return { per: 'step', count: () => 1, declared: false };
  const mod = (await import(pathToFileURL(file).href)) as { cost?: CostUnit };
  const c = mod.cost;
  if (!c || typeof c.per !== 'string' || typeof c.count !== 'function')
    throw new UsageError(`${file} must export \`cost\` with \`per\` and \`count(params)\`.`);
  return { per: c.per, count: (p, m) => c.count(p, m), declared: true };
}

/** Today in UTC, as the manifest's `measured` wants it. */
export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Run a tool's main, printing a UsageError as a message with exit status 2. */
export async function runMain(main: () => Promise<void> | void): Promise<void> {
  try {
    await main();
  } catch (e) {
    if (e instanceof UsageError) {
      console.error(e.message);
      process.exit(2);
    }
    throw e;
  }
}
