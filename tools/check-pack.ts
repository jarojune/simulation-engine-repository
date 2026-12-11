/**
 * Pack check: does each package work for someone who installs it from npm?
 *
 * For every package under packages/ this script:
 *   1. runs `pnpm pack`, which applies publishConfig and replaces workspace: ranges;
 *   2. checks the tarball's manifest (no workspace: ranges, exports point into dist/, every
 *      exported file is in the tarball, no test files shipped);
 *   3. installs all the tarballs together into an empty project outside the workspace;
 *   4. imports each package from a plain Node script (no bundler, no TypeScript loader);
 *   5. type checks a consumer file against the shipped .d.ts files with NodeNext resolution.
 *
 * Run `pnpm test` and `pnpm build` first. Run with `pnpm check:pack`.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const PACKAGES = join(ROOT, 'packages');
const TSC = join(ROOT, 'node_modules/typescript/bin/tsc');

interface Manifest {
  name: string;
  version: string;
  private?: boolean;
  exports?: Record<string, unknown>;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

const problems: string[] = [];
const fail = (pkg: string, msg: string) => problems.push(`${pkg}: ${msg}`);

function run(cmd: string, args: string[], cwd: string): string {
  return execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/** Every file path an exports map points at (leaves of the conditions tree). */
function exportTargets(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (value && typeof value === 'object') return Object.values(value).flatMap(exportTargets);
  return [];
}

const work = mkdtempSync(join(tmpdir(), 'simengr-pack-'));
try {
  const tarballs: { name: string; file: string; entries: string[] }[] = [];

  for (const dir of readdirSync(PACKAGES).sort()) {
    const pkgDir = join(PACKAGES, dir);
    const source = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as Manifest;
    if (source.private) continue;
    if (!existsSync(join(pkgDir, 'dist'))) {
      fail(source.name, 'no dist/ folder: run `pnpm build` first');
      continue;
    }

    run('pnpm', ['pack', '--pack-destination', work], pkgDir);
    const file = readdirSync(work).find(
      (f) => f.endsWith('.tgz') && f.startsWith(source.name.replace('@', '').replace('/', '-')),
    );
    if (!file) {
      fail(source.name, '`pnpm pack` produced no tarball');
      continue;
    }
    const tgz = join(work, file);

    const entries = new Set(run('tar', ['-tzf', tgz], work).split('\n').filter(Boolean));
    const packed = JSON.parse(run('tar', ['-xzOf', tgz, 'package/package.json'], work)) as Manifest;
    const raw = JSON.stringify(packed);

    if (raw.includes('workspace:'))
      fail(source.name, 'packed manifest still has workspace: ranges');
    if (!packed.exports) fail(source.name, 'packed manifest has no exports map');
    // Every entry point a consumer can import: the package itself and each subpath.
    const specifiers = Object.keys(packed.exports ?? {})
      .filter((key) => key !== './package.json')
      .map((key) => (key === '.' ? source.name : `${source.name}/${key.slice(2)}`));
    tarballs.push({ name: source.name, file: tgz, entries: specifiers });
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
    for (const required of ['package/LICENSE', 'package/README.md']) {
      if (!entries.has(required)) fail(source.name, `${required.slice(8)} is missing`);
    }
  }

  if (problems.length === 0) {
    // Install the tarballs into a project that knows nothing about this workspace.
    const app = join(work, 'consumer');
    run('mkdir', ['-p', app], work);
    writeFileSync(
      join(app, 'package.json'),
      JSON.stringify(
        {
          name: 'consumer',
          private: true,
          type: 'module',
          dependencies: Object.fromEntries(tarballs.map((t) => [t.name, `file:${t.file}`])),
        },
        null,
        2,
      ),
    );
    run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--silent'], app);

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

    // The shipped types resolve for a NodeNext consumer.
    writeFileSync(
      join(app, 'consumer.ts'),
      specifiers.map((name, i) => `import * as m${i} from '${name}';\nvoid m${i};\n`).join(''),
    );
    writeFileSync(
      join(app, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          target: 'ES2023',
          lib: ['ES2023'],
          types: [],
          strict: true,
          noEmit: true,
        },
        files: ['consumer.ts'],
      }),
    );
    try {
      run(process.execPath, [TSC, '-p', 'tsconfig.json'], app);
      console.log('  types: resolve for a NodeNext consumer');
    } catch (err) {
      fail('types', `consumer type check failed:\n${(err as { stdout?: string }).stdout ?? err}`);
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (problems.length > 0) {
  console.error(`Pack check failed:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
}
console.log('Pack check passed.');
