/**
 * Where the CLI finds engines (docs/phase-4-plan.md, P4-D5). The package depends on the
 * repository's engines and serves them by id: the six published ones, and those of phases 5
 * and 6 as each is built (Vibration Lab, Pipe Network, Driveline, Beam). A host that needs another
 * engine installs its package and names it with `--engine <package or file>`; every engine that
 * module exports is served beside the built-in ones, and replaces one of them that has the same id.
 */

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beam } from '@simengr/beam';
import { driveline } from '@simengr/driveline';
import { heatGrid } from '@simengr/heat-grid';
import { monteCarlo } from '@simengr/monte-carlo';
import { particleLab } from '@simengr/particle-lab';
import { pipeNetwork } from '@simengr/pipe-network';
import { pistonLab } from '@simengr/piston-lab';
import { quantaExchange } from '@simengr/quanta-exchange';
import { thermalNetwork } from '@simengr/thermal-network';
import { vibrationLab } from '@simengr/vibration-lab';
import type { AnyEngine, EngineRegistry } from '@simengr/runtime';

/** The engines this package depends on, by id. */
export const builtInEngines: EngineRegistry = {
  beam,
  driveline,
  'heat-grid': heatGrid,
  'monte-carlo': monteCarlo,
  'particle-lab': particleLab,
  'pipe-network': pipeNetwork,
  'piston-lab': pistonLab,
  'quanta-exchange': quantaExchange,
  'thermal-network': thermalNetwork,
  'vibration-lab': vibrationLab,
};

/** Whether a module's export looks like an engine: an id, a title, params and the hot path. */
export function isEngine(value: unknown): value is AnyEngine {
  if (!value || typeof value !== 'object') return false;
  const e = value as Record<string, unknown>;
  return (
    typeof e.id === 'string' &&
    typeof e.params === 'object' &&
    e.params !== null &&
    typeof e.init === 'function' &&
    typeof e.timestep === 'function' &&
    typeof e.step === 'function' &&
    typeof e.observe === 'function'
  );
}

const looksLikePath = (spec: string) =>
  spec.startsWith('.') || isAbsolute(spec) || /\.[cm]?[jt]s$/.test(spec);

/** The file an `exports` entry for "." points at, for `import`. */
function importTarget(exports: unknown): string | undefined {
  if (typeof exports === 'string') return exports;
  if (!exports || typeof exports !== 'object') return undefined;
  const map = exports as Record<string, unknown>;
  const dot = '.' in map ? map['.'] : map;
  if (typeof dot === 'string') return dot;
  if (dot && typeof dot === 'object') {
    const c = dot as Record<string, unknown>;
    for (const key of ['import', 'node', 'default']) {
      const t = importTarget(c[key]);
      if (t) return t;
    }
  }
  return undefined;
}

/**
 * The URL of the module `--engine <spec>` names: a file (a path, or a name ending .js or .ts),
 * or a package installed where the command runs, found through its `package.json`.
 */
export function resolveEngineModule(spec: string, cwd = process.cwd()): string {
  if (looksLikePath(spec)) return pathToFileURL(resolve(cwd, spec)).href;
  const require = createRequire(join(cwd, 'noop.js'));
  let pkgFile: string;
  try {
    pkgFile = require.resolve(`${spec}/package.json`);
  } catch {
    throw new Error(
      `Cannot find the package "${spec}" from ${cwd}: install it there, or give a path to its module`,
    );
  }
  const pkg = JSON.parse(readFileSync(pkgFile, 'utf8')) as { exports?: unknown; main?: string };
  const target = importTarget(pkg.exports) ?? pkg.main ?? 'index.js';
  return pathToFileURL(join(dirname(pkgFile), target)).href;
}

/** The engines a module exports, by id. Throws if it exports none. */
export async function loadEngineModule(url: string): Promise<Record<string, AnyEngine>> {
  const mod = (await import(url)) as Record<string, unknown>;
  const out: Record<string, AnyEngine> = {};
  for (const value of Object.values(mod)) if (isEngine(value)) out[value.id] = value;
  if (Object.keys(out).length === 0) throw new Error(`${url} exports no engine`);
  return out;
}

/**
 * The built-in engines plus every engine exported by the modules at `urls` (from
 * `resolveEngineModule`), later ones replacing earlier ones with the same id.
 */
export async function loadEngines(urls: readonly string[] = []): Promise<EngineRegistry> {
  let registry: Record<string, AnyEngine> = { ...builtInEngines };
  for (const url of urls) registry = { ...registry, ...(await loadEngineModule(url)) };
  return registry;
}
