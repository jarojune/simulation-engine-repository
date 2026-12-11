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

describe('Use it snippets', () => {
  it('type-check against the real packages', () => {
    const program = ts.createProgram(
      files.map(([, f]) => f),
      {
        target: ts.ScriptTarget.ES2023,
        lib: ['lib.es2023.d.ts'],
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        types: ['node'],
      },
    );
    const diagnostics = ts.getPreEmitDiagnostics(program).map((d) => {
      const where = d.file
        ? `${d.file.fileName}:${d.file.getLineAndCharacterOfPosition(d.start ?? 0).line + 1}`
        : '';
      return `${where} ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`;
    });
    expect(diagnostics).toEqual([]);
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
