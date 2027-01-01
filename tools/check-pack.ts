/**
 * Pack check: does each package work for someone who installs it from npm?
 *
 * For every package under packages/ and engines/ this script:
 *   1. runs `pnpm pack`, which applies publishConfig and replaces workspace: ranges;
 *   2. checks the tarball's manifest (no workspace: ranges, exports point into dist/, every
 *      exported file is in the tarball, no test files shipped);
 *   3. installs all the tarballs together into an empty project outside the workspace;
 *   4. imports each package from a plain Node script (no bundler, no TypeScript loader);
 *   5. type checks a consumer file against the shipped .d.ts files with NodeNext resolution:
 *      with no environment types for the plain entry points, and as a Vitest test file in Node
 *      for the test-runner ones (`@simengr/verify/conformance` and `/seeds`, ADR 0013);
 *   6. for each engine, also checks that MODEL.md, CHANGELOG.md and verification.json ship,
 *      then runs the installed engine: its manifest passes `checkManifest` from the installed
 *      kernel, every preset steps to finite observables, its verification.json is for this
 *      version with every claim passed, and the conformance suite's worker check passes.
 *   7. runs the installed `simengr` command (ADR 0026): it lists its engines, serves a run and
 *      replays that run's record.
 *
 * Run `pnpm test` and `pnpm build` first. Run with `pnpm check:pack`.
 */

import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** Folders whose subfolders are packages. Engines get the extra checks of step 6. */
const FOLDERS = ['packages', 'engines'] as const;
const TSC = join(ROOT, 'node_modules/typescript/bin/tsc');

interface Manifest {
  name: string;
  version: string;
  private?: boolean;
  exports?: Record<string, unknown>;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

/** Entry points meant for Vitest tests in Node (ADR 0013): type checked with Node's types. */
const TEST_RUNNER_ENTRIES = new Set([
  '@simengr/verify/conformance',
  '@simengr/verify/seeds',
  '@simengr/verify/seed-setup',
]);
/** What a test-runner consumer installs besides the tarballs. */
const TEST_RUNNER_DEPS = { vitest: '^5.1.2', '@types/node': '^22.20.7' };

const problems: string[] = [];
const fail = (pkg: string, msg: string) => problems.push(`${pkg}: ${msg}`);

function run(cmd: string, args: string[], cwd: string): string {
  return execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/**
 * Runs pnpm or npm. On Windows both are .cmd scripts, which Node starts only through a shell,
 * so there the command goes to the shell as one line, with any argument holding a space quoted.
 */
function runPackageManager(cmd: 'pnpm' | 'npm', args: string[], cwd: string): string {
  if (process.platform !== 'win32') return run(cmd, args, cwd);
  const line = [cmd, ...args].map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ');
  return execFileSync(line, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: true,
  });
}

/** Every file path an exports map points at (leaves of the conditions tree). */
function exportTargets(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (value && typeof value === 'object') return Object.values(value).flatMap(exportTargets);
  return [];
}

const work = mkdtempSync(join(tmpdir(), 'simengr-pack-'));
try {
  const tarballs: { name: string; file: string; entries: string[]; engine: boolean }[] = [];
  const dirs = FOLDERS.flatMap((folder) =>
    readdirSync(join(ROOT, folder))
      .sort()
      .map((dir) => ({ folder, pkgDir: join(ROOT, folder, dir) })),
  );

  for (const { folder, pkgDir } of dirs) {
    const engine = folder === 'engines';
    const source = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as Manifest;
    if (source.private) continue;
    if (!existsSync(join(pkgDir, 'dist'))) {
      fail(source.name, 'no dist/ folder: run `pnpm build` first');
      continue;
    }

    runPackageManager('pnpm', ['pack', '--pack-destination', work], pkgDir);
    const file = readdirSync(work).find(
      (f) => f.endsWith('.tgz') && f.startsWith(source.name.replace('@', '').replace('/', '-')),
    );
    if (!file) {
      fail(source.name, '`pnpm pack` produced no tarball');
      continue;
    }
    const tgz = join(work, file);

    // tar gets the name relative to `work`: GNU tar reads a Windows path (C:\...) as host:file.
    const entries = new Set(run('tar', ['-tzf', file], work).split('\n').filter(Boolean));
    const packed = JSON.parse(
      run('tar', ['-xzOf', file, 'package/package.json'], work),
    ) as Manifest;
    const raw = JSON.stringify(packed);

    if (raw.includes('workspace:'))
      fail(source.name, 'packed manifest still has workspace: ranges');
    if (!packed.exports) fail(source.name, 'packed manifest has no exports map');
    // Every entry point a consumer can import: the package itself and each subpath.
    const specifiers = Object.keys(packed.exports ?? {})
      .filter((key) => key !== './package.json')
      .map((key) => (key === '.' ? source.name : `${source.name}/${key.slice(2)}`));
    tarballs.push({ name: source.name, file: tgz, entries: specifiers, engine });
    for (const target of exportTargets(packed.exports)) {
      if (target === './package.json') continue;
      if (!target.startsWith('./dist/')) fail(source.name, `export ${target} is not in dist/`);
      if (!entries.has(`package/${target.slice(2)}`)) {
        fail(source.name, `export ${target} is missing from the tarball`);
      }
    }
    for (const entry of entries) {
      if (/\.test\.(js|d\.ts|ts)$/.test(entry)) fail(source.name, `ships a test file: ${entry}`);
      if (entry.startsWith('package/src/')) fail(source.name, `ships source: ${entry}`);
    }
    // The test report thermo-explore's Verified panels read (P1-D5). `pnpm test` writes it.
    const report = `package/verification/vitest-${source.name.split('/')[1]}.json`;
    if (!entries.has(report))
      fail(source.name, `${report.slice(8)} is missing: run \`pnpm test\` first`);
    const required = ['package/LICENSE', 'package/README.md'];
    // An engine also ships its model card, changelog and verification record (P2-D6).
    if (engine)
      required.push(
        'package/MODEL.md',
        'package/CHANGELOG.md',
        'package/verification/verification.json',
      );
    for (const file of required) {
      if (!entries.has(file)) fail(source.name, `${file.slice(8)} is missing`);
    }
  }

  if (problems.length === 0) {
    // Install the tarballs into a project that knows nothing about this workspace.
    const app = join(work, 'consumer');
    mkdirSync(app, { recursive: true });
    writeFileSync(
      join(app, 'package.json'),
      JSON.stringify(
        {
          name: 'consumer',
          private: true,
          type: 'module',
          dependencies: {
            ...Object.fromEntries(tarballs.map((t) => [t.name, `file:${t.file}`])),
            ...TEST_RUNNER_DEPS,
          },
        },
        null,
        2,
      ),
    );
    runPackageManager(
      'npm',
      ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--silent'],
      app,
    );

    // Plain Node: no bundler and no TypeScript loader.
    const specifiers = tarballs.flatMap((t) => t.entries);
    for (const name of specifiers) {
      const script = `const m = await import(${JSON.stringify(name)}); console.log(Object.keys(m).length);`;
      try {
        const count = run(process.execPath, ['--input-type=module', '-e', script], app).trim();
        console.log(`  ${name}: imports from plain Node (${count} exports)`);
      } catch (err) {
        fail(name, `plain Node import failed:\n${(err as { stderr?: string }).stderr ?? err}`);
      }
    }

    // The conformance suite's worker check runs from the installed package (its worker module
    // ships in dist/), with a plain JavaScript engine.
    writeFileSync(
      join(app, 'engine.mjs'),
      `export const counter = {
  id: 'counter', title: 'Counter',
  params: { a: { key: 'a', min: 0, max: 10, default: 1 } },
  init: (p) => ({ x: p.a }), timestep: () => 1,
  step: (s) => { s.x = s.x * 1.0001 + 1; }, observe: (s) => ({ x: s.x }),
};\n`,
    );
    const smoke = `import { pathToFileURL } from 'node:url';
const { checkWorkerDeterminism } = await import('@simengr/verify/conformance');
const url = pathToFileURL(process.cwd() + '/engine.mjs').href;
const { counter } = await import(url);
const cases = [{ name: 'c', params: {}, steps: 100, every: 10 }];
const problems = await checkWorkerDeterminism(counter, { url, export: 'counter' }, cases, 1);
if (problems.length) throw new Error(problems.join('\\n'));`;
    try {
      run(process.execPath, ['--input-type=module', '-e', smoke], app);
      console.log(
        '  @simengr/verify/conformance: the worker check runs from the installed package',
      );
    } catch (err) {
      fail(
        '@simengr/verify/conformance',
        `worker check failed:\n${(err as { stderr?: string }).stderr ?? err}`,
      );
    }

    // Each installed engine runs from plain Node against the installed kernel and verify.
    for (const t of tarballs.filter((x) => x.engine)) {
      const engineCheck = `import { readFileSync } from 'node:fs';
import { checkManifest, isEngineV2, clampParams, defaultParams, createRng, exampleModel, prepareModel } from '@simengr/kernel';
import { checkWorkerDeterminism } from '@simengr/verify/conformance';
const name = ${JSON.stringify(t.name)};
const url = import.meta.resolve(name);
const mod = await import(url);
const found = Object.entries(mod).filter(([, v]) => v && typeof v === 'object' && isEngineV2(v));
if (found.length !== 1) throw new Error(\`exports \${found.length} contract v2 engines\`);
const [exportName, engine] = found[0];
const problems = checkManifest(engine);
const pkg = JSON.parse(readFileSync(new URL(import.meta.resolve(name + '/package.json')), 'utf8'));
if (engine.manifest.version !== pkg.version) problems.push('manifest version differs from package.json');
const v = JSON.parse(readFileSync(new URL('verification/verification.json', import.meta.resolve(name + '/package.json')), 'utf8'));
if (v.version !== pkg.version) problems.push(\`verification.json is for \${v.version}\`);
if (v.summary.claimsPassed !== v.summary.claims) problems.push('verification.json records failed claims');
const presets = engine.manifest.presets ?? [];
// The preset's structured model, or the default one; undefined for an engine that takes none.
const modelOf = (preset) => prepareModel(engine.manifest, exampleModel(engine.manifest, preset.model)?.model);
for (const preset of presets) {
  const p = clampParams(engine.params, { ...defaultParams(engine.params), ...preset.params });
  const rng = createRng(1);
  const s = engine.init(p, rng, modelOf(preset));
  const dt = engine.timestep(p);
  for (let i = 0; i < 20; i++) engine.step(s, p, dt, rng);
  for (const [k, x] of Object.entries(engine.observe(s, p)))
    if (typeof x !== 'number') problems.push(\`preset \${preset.id}: \${k} is not a number\`);
}
const cases = presets.slice(0, 2).map((pr) => ({ name: pr.id, params: pr.params, steps: 50, every: 10, model: modelOf(pr) }));
problems.push(...(await checkWorkerDeterminism(engine, { url, export: exportName }, cases, 1)));
if (problems.length) throw new Error(problems.join('\\n'));
console.log(\`\${exportName}: manifest, \${presets.length} presets, verification.json \${v.summary.claimsPassed}/\${v.summary.claims} claims, worker check\`);`;
      try {
        const out = run(process.execPath, ['--input-type=module', '-e', engineCheck], app).trim();
        console.log(`  ${t.name}: runs from the installed package (${out})`);
      } catch (err) {
        fail(
          t.name,
          `installed engine check failed:\n${(err as { stderr?: string }).stderr ?? err}`,
        );
      }
    }

    // The installed command, as another program would start it.
    const bin = join(app, 'node_modules/@simengr/protocol/dist/cli.js');
    try {
      const simengr = (args: string[], input = '') =>
        execFileSync(process.execPath, [bin, ...args], { cwd: app, encoding: 'utf8', input });
      const engines = simengr(['list']).trim().split('\n').length;
      const requests = [
        { op: 'open', engine: 'pipe-network' },
        { op: 'record', run: 'r1', mode: 'start', every: 1 },
        { op: 'step', run: 'r1', n: 3 },
        { op: 'record', run: 'r1', mode: 'stop' },
      ];
      const replies = simengr(['serve'], requests.map((r) => JSON.stringify(r) + '\n').join(''))
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as { ok: boolean; result?: { record?: unknown } });
      if (!replies.every((r) => r.ok)) throw new Error(`serve: ${JSON.stringify(replies)}`);
      const replayed = simengr(['replay', '-'], JSON.stringify(replies.at(-1)!.result!.record));
      if (!replayed.startsWith('Matched')) throw new Error(`replay: ${replayed}`);
      console.log(`  simengr: lists ${engines} engines, serves a run and replays its record`);
    } catch (err) {
      fail('@simengr/protocol', `the installed command failed:\n${String(err)}`);
    }

    // The shipped types resolve for a NodeNext consumer.
    const compilerOptions = {
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      target: 'ES2023',
      lib: ['ES2023'],
      types: [] as string[],
      strict: true,
      noEmit: true,
    };
    const typeCheck = (label: string, names: string[], types: string[]) => {
      const base = label.replace(/\W+/g, '-');
      writeFileSync(
        join(app, `${base}.ts`),
        names.map((name, i) => `import * as m${i} from '${name}';\nvoid m${i};\n`).join(''),
      );
      writeFileSync(
        join(app, `tsconfig.${base}.json`),
        JSON.stringify({ compilerOptions: { ...compilerOptions, types }, files: [`${base}.ts`] }),
      );
      try {
        run(process.execPath, [TSC, '-p', `tsconfig.${base}.json`], app);
        console.log(`  types: ${label}`);
      } catch (err) {
        fail(
          'types',
          `${label}: type check failed:\n${(err as { stdout?: string }).stdout ?? err}`,
        );
      }
    };
    typeCheck(
      'resolve for a NodeNext consumer with no environment types',
      specifiers.filter((s) => !TEST_RUNNER_ENTRIES.has(s)),
      [],
    );
    typeCheck(
      'test-runner entry points resolve for a Vitest test file in Node',
      specifiers.filter((s) => TEST_RUNNER_ENTRIES.has(s)),
      ['node'],
    );
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (problems.length > 0) {
  console.error(`Pack check failed:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
}
console.log('Pack check passed.');
