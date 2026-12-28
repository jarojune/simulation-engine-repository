/**
 * Every "Use it" snippet the gallery shows is type-checked against the real packages and run.
 * The snippets are written to .cache/ (gitignored), inside the gallery, so that
 * `@simengr/...` imports resolve as they would for a user. The protocol's snippets run
 * through the `simengr` command from source, as a child process: the gallery may not import
 * `@simengr/protocol` (ADR 0026), but it may run it, as a user does.
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { ENGINE_PACKAGES } from './engines.ts';
import { buildEnginePage } from './page.ts';
import { ENGINES } from './demo/engines.ts';
import { SESSION_STEPS, snippets } from './snippets.ts';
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
const batchFiles = pages.map((page) => {
  const file = join(CACHE, `${page.id}-batch.ts`);
  writeFileSync(file, page.useIt.batch);
  return [page, file] as const;
});

// No published engine is steady yet (ADR 0031), so Pipe Network stands in for one: a step solves
// for the inputs in effect, whatever its length.
const pipes = ENGINES['pipe-network']!;
const steadySnippets = snippets(
  { ...pipes, manifest: { ...pipes.manifest, steady: true } },
  '@simengr/pipe-network',
  'pipeNetwork',
  pipes.manifest.presets![0]!,
);
const steadyFiles = { direct: join(CACHE, 'steady.ts'), batch: join(CACHE, 'steady-batch.ts') };
writeFileSync(steadyFiles.direct, steadySnippets.direct);
writeFileSync(steadyFiles.batch, steadySnippets.batch);

const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
const cli = fileURLToPath(new URL('../../../packages/protocol/src/cli.ts', import.meta.url));

/**
 * Engines the CLI does not have built in, because they are private until their first release.
 * Their snippets run with `--engine <source>` added.
 */
const PRIVATE_ENGINES: readonly string[] = ['beam'];
const withEngine = (id: string, args: readonly string[]): string[] =>
  PRIVATE_ENGINES.includes(id)
    ? [
        ...args,
        '--engine',
        fileURLToPath(new URL(`../../../engines/${id}/src/${id}.ts`, import.meta.url)),
      ]
    : [...args];

/** `simengr <args>`, from source, with `input` on stdin, in `cwd`. */
function simengr(args: readonly string[], input = '', cwd = CACHE) {
  const r = spawnSync(process.execPath, ['--import', tsx, cli, ...args], {
    input,
    cwd,
    encoding: 'utf8',
    maxBuffer: 1 << 26,
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** Run a snippet module, returning what it printed with console.log. */
async function printed(file: string): Promise<unknown[]> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    await import(/* @vite-ignore */ pathToFileURL(file).href);
    return log.mock.calls.map((c) => c[0] as unknown);
  } finally {
    log.mockRestore();
  }
}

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
        [...[...files, ...batchFiles].map(([, f]) => f), ...Object.values(steadyFiles)],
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

  it('a steady engine: one step, no warm-up, and nothing to play (ADR 0031)', async () => {
    expect(steadySnippets.direct).not.toContain('for (');
    expect(steadySnippets.worker.page).toContain('host.step(1);');
    expect(steadySnippets.worker.page).not.toContain('host.play()');
    expect(steadySnippets.batch).not.toContain('warmup');
    expect(steadySnippets.protocol.session).toContain('"op":"step","n":1}');
    const [value, diagnostics] = await printed(steadyFiles.direct);
    expect(Number.isFinite(value)).toBe(true);
    expect(diagnostics).toEqual([]);
    const [csv] = await printed(steadyFiles.batch);
    const spec = JSON.parse(steadySnippets.protocol.spec) as { grid?: Record<string, number[]> };
    const runs = Object.values(spec.grid ?? {}).reduce((n, v) => n * v.length, 1);
    expect((csv as string).trimEnd().split('\n')).toHaveLength(1 + runs);
  });

  it.each(files.map(([page, file]) => [page.id, file] as const))(
    '%s: runs, prints a finite observable and no diagnostics',
    async (_, file) => {
      const out = await printed(file);
      expect(typeof out[0]).toBe('number');
      expect(Number.isFinite(out[0])).toBe(true);
      if (out.length > 1) expect(out[1]).toEqual([]);
    },
  );

  it.for(batchFiles.map(([page, file]) => [page.id, page, file] as const))(
    '%s: the batch sweep runs, and `simengr sweep` gives the same table from sweep.json',
    async ([id, page, file]) => {
      const [csv] = await printed(file);
      expect(typeof csv).toBe('string');
      const lines = (csv as string).trimEnd().split('\n');
      const spec = JSON.parse(page.useIt.protocol.spec) as {
        grid?: Record<string, number[]>;
        seeds: number[];
        observables: string[];
      };
      const runs = Object.values(spec.grid ?? {}).reduce((n, v) => n * v.length, 1);
      expect(lines.length, id).toBe(1 + runs * spec.seeds.length);
      expect(lines[0]!.split(',')).toContain(spec.observables[0]);
      for (const line of lines.slice(1)) expect(line).not.toMatch(/(^|,)(NaN)?(,|$)/);

      const dir = join(CACHE, `${id}-protocol`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'sweep.json'), page.useIt.protocol.spec);
      const command = page.useIt.protocol.commands
        .split('\n')
        .find((l) => l.startsWith('npx simengr sweep'))!;
      const r = simengr(withEngine(id, command.split(' ').slice(2)), '', dir);
      expect(r.stderr).toBe('');
      expect(r.status).toBe(0);
      expect(r.stdout).toBe(csv);
    },
  );

  it.for(pages.map((page) => [page.id, page] as const))(
    '%s: the protocol session runs, and its run record replays with `simengr replay`',
    ([id, page]) => {
      const r = simengr(withEngine(id, ['serve']), page.useIt.protocol.session);
      expect(r.status).toBe(0);
      const replies = r.stdout
        .trimEnd()
        .split('\n')
        .map((l) => JSON.parse(l) as { id: number; ok: boolean; result?: Record<string, unknown> });
      expect(replies.map((x) => [x.id, x.ok])).toEqual(
        page.useIt.protocol.session
          .trimEnd()
          .split('\n')
          .map((_, i) => [i + 1, true]),
      );
      const record = replies.find((x) => x.id === 5)!.result!.record as { steps: number };
      expect(record.steps).toBe(page.steady ? 1 : SESSION_STEPS);
      const dir = join(CACHE, `${id}-protocol`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${id}-run.json`), JSON.stringify(record));
      const command = page.useIt.protocol.commands
        .split('\n')
        .find((l) => l.startsWith('npx simengr replay'))!;
      const replayed = simengr(withEngine(id, command.split(' ').slice(2)), '', dir);
      expect(replayed.stderr).toBe('');
      expect(replayed.status, replayed.stdout).toBe(0);
    },
  );
});
