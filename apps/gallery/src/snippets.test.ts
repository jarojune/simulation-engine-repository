/**
 * Every "Use it" snippet the gallery shows is type-checked against the real packages and run.
 * The snippets are written to .cache/ (gitignored), inside the gallery, so that
 * `@simengr/...` imports resolve as they would for a user.
 */

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { ENGINE_PACKAGES } from './engines.ts';
import { buildEnginePage } from './page.ts';
import { readEngineSources } from './sources.ts';

const CACHE = join(import.meta.dirname, '..', '.cache', 'snippets');
mkdirSync(CACHE, { recursive: true });
afterAll(() => rmSync(CACHE, { recursive: true, force: true }));

const pages = ENGINE_PACKAGES.map(({ packageName, module }) =>
  buildEnginePage(readEngineSources(packageName, module)),
);
const files = pages.map((page) => {
  const file = join(CACHE, `${page.id}.ts`);
  writeFileSync(file, page.useIt.direct);
  return [page, file] as const;
});

/** TypeScript's complaints about these files, compiled as a user would with these libraries. */
function typeErrors(paths: readonly string[], lib: string[], types: string[]): string[] {
  const program = ts.createProgram(paths, {
    target: ts.ScriptTarget.ES2023,
    lib,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types,
  });
  return ts.getPreEmitDiagnostics(program).map((d) => {
    const where = d.file
      ? `${d.file.fileName}:${d.file.getLineAndCharacterOfPosition(d.start ?? 0).line + 1}`
      : '';
    return `${where} ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`;
  });
}

// The worker snippets: the module compiles for a worker, the page for a browser.
const workerFiles = pages.flatMap((page) => {
  const dir = join(CACHE, `${page.id}-worker`);
  mkdirSync(dir, { recursive: true });
  const module = join(dir, 'engine.worker.ts');
  const host = join(dir, 'page.ts');
  writeFileSync(module, page.useIt.worker.module);
  writeFileSync(host, page.useIt.worker.page);
  return [[module, host] as const];
});

describe('Use it snippets', () => {
  it('type-check against the real packages', () => {
    expect(
      typeErrors(
        files.map(([, f]) => f),
        ['lib.es2023.d.ts'],
        ['node'],
      ),
    ).toEqual([]);
  });

  it('in a worker: the module type-checks for a worker, the page for a browser', () => {
    const lib = (extra: string) => ['lib.es2023.d.ts', extra];
    expect(
      typeErrors(
        workerFiles.map(([m]) => m),
        lib('lib.webworker.d.ts'),
        [],
      ),
    ).toEqual([]);
    expect(
      typeErrors(
        workerFiles.map(([, p]) => p),
        lib('lib.dom.d.ts'),
        [],
      ),
    ).toEqual([]);
  });

  it.each(files.map(([page, file]) => [page.id, file] as const))(
    '%s: runs, prints a finite observable and no diagnostics',
    async (_, file) => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      try {
        await import(/* @vite-ignore */ pathToFileURL(file).href);
        const printed = log.mock.calls.map((c) => c[0] as unknown);
        expect(typeof printed[0]).toBe('number');
        expect(Number.isFinite(printed[0])).toBe(true);
        if (printed.length > 1) expect(printed[1]).toEqual([]);
      } finally {
        log.mockRestore();
      }
    },
  );
});
