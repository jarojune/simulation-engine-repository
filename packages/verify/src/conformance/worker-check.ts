/** Determinism across threads (P2-D11): the same cases traced in a worker_threads worker. */

import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { type CaseTrace, firstDifference, traceCase } from './golden.js';
import type { AnyEngine, RunCase } from './run.js';

/** How a worker finds the engine: the module's URL and the export holding the engine. */
export interface EngineModule {
  readonly url: string;
  readonly export: string;
}

const TS = /\.[cm]?tsx?$/;

/**
 * The worker runs this package's `worker` module. TypeScript sources (this package's own,
 * during its tests, or an engine's) are loaded through tsx, which must then be installed.
 */
function bootstrap(engineUrl: string): string {
  const self = import.meta.url;
  const worker = new URL(TS.test(new URL(self).pathname) ? './worker.ts' : './worker.js', self)
    .href;
  let code = '';
  if (TS.test(new URL(self).pathname) || TS.test(new URL(engineUrl).pathname)) {
    let api: string;
    try {
      api = createRequire(self).resolve('tsx/esm/api');
    } catch {
      try {
        api = createRequire(engineUrl).resolve('tsx/esm/api');
      } catch {
        throw new Error(
          `Loading TypeScript (${engineUrl}) in a worker needs tsx: install it, or point the check at built JavaScript`,
        );
      }
    }
    code += `const { register } = await import(${JSON.stringify(pathToFileURL(api).href)});\nregister();\n`;
  }
  return `${code}await import(${JSON.stringify(worker)});\n`;
}

/** Trace cases in a worker thread. */
export function traceInWorker(
  module: EngineModule,
  jobs: readonly (readonly [RunCase, number])[],
): Promise<CaseTrace[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(bootstrap(module.url), {
      eval: true,
      workerData: { engineUrl: module.url, exportName: module.export, jobs },
    });
    worker.once('message', (traces: CaseTrace[]) => {
      resolve(traces);
      void worker.terminate();
    });
    worker.once('error', reject);
    worker.once('exit', (code) => {
      if (code !== 0) reject(new Error(`worker exited with code ${code}`));
    });
  });
}

/** Each case traced on this thread and in a worker gives identical traces. */
export async function checkWorkerDeterminism(
  engine: AnyEngine,
  module: EngineModule,
  cases: readonly RunCase[],
  seed: number,
): Promise<string[]> {
  const jobs = cases.map((c) => [c, seed] as const);
  const there = await traceInWorker(module, jobs);
  const out: string[] = [];
  jobs.forEach(([c, s], i) => {
    const step = firstDifference(traceCase(engine, c, s), there[i]!);
    if (step !== undefined)
      out.push(`case "${c.name}", seed ${s}: the worker's run first differs at step ${step}`);
  });
  return out;
}
