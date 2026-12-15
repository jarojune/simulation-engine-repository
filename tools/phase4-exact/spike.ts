/**
 * Phase 4, step 0: the exact-maths spike (docs/phase-4-plan.md §3, step 0). Runs the same code in
 * Node and in each browser: the candidates' accuracy, bits and speed, what the exponent operator
 * does, and every engine on each candidate. Writes spike.json.
 *
 * Usage: tsx tools/phase4-exact/spike.ts <reference folder> <out folder> [--only a,b]
 *   First make the reference with reference.py. Browsers come from Playwright; to use others,
 *   set CHROMIUM, FIREFOX or WEBKIT to an executable, or to "skip".
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { cpus, release, type as osType } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [refArg, outArg] = process.argv.slice(2);
if (!refArg || !outArg) {
  console.error('Usage: tsx tools/phase4-exact/spike.ts <reference folder> <out folder>');
  process.exit(2);
}
const REF = resolve(refArg);
const OUT = resolve(outArg);
mkdirSync(OUT, { recursive: true });
const only = process.argv.includes('--only')
  ? process.argv[process.argv.indexOf('--only') + 1]!.split(',')
  : ['accuracy', 'timings', 'exponent', 'runs', 'random', 'costs'];

// esbuild comes with tsx, and Playwright with the gallery; neither is a dependency of the root.
const fromTsx = createRequire(createRequire(import.meta.url).resolve('tsx/package.json'));
const esbuild = fromTsx('esbuild') as {
  buildSync(o: Record<string, unknown>): unknown;
};
for (const entry of ['in-runtime', 'patch', 'engines'])
  esbuild.buildSync({
    entryPoints: [join(here, `${entry}.ts`)],
    outfile: join(OUT, `${entry}.mjs`),
    bundle: true,
    format: 'esm',
    target: 'es2022',
    define: entry === 'patch' ? { 'process.env.EXACT': 'undefined' } : {},
    // `a ** b` becomes `Math.pow(a, b)`, so that patch.ts reaches it. Not in in-runtime.ts,
    // which tests the operator itself (its probes are built at run time).
    supported: { 'exponent-operator': entry !== 'engines' },
  });

const index = JSON.parse(readFileSync(join(REF, 'functions.json'), 'utf8')) as Record<
  string,
  { n: number; args: number; ranges: unknown[] }
>;
const VARIANTS = ['Math', 'fdlibm', 'correct'];
/** The jobs that run engines, once per candidate, each in a fresh process or page. */
const ENGINE_JOBS = ['runs', 'random', 'costs'];

/** The measurements, as source that runs in a fresh Node process or a fresh page. `load`
 * fetches a file as a Float64Array. */
const script = (job: string, variant: string, inNode: boolean) => `
  const base = ${JSON.stringify(inNode ? pathToFileURL(OUT).href : '')};
  if (${JSON.stringify(ENGINE_JOBS.includes(job))}) {
    globalThis.EXACT = ${JSON.stringify(variant)};
    await import(base + '/patch.mjs');
    const m = await import(base + '/engines.mjs');
    return m[${JSON.stringify(job)}]();
  }
  const m = await import(base + '/in-runtime.mjs');
  if (${JSON.stringify(job)} !== 'accuracy') return m[${JSON.stringify(job)}]();
  const out = {};
  for (const [name, d] of Object.entries(${JSON.stringify(index)})) {
    const data = { name, ...d, columns: await load('/ref/' + name + '.bin') };
    ${inNode ? '' : `data.node = await load('/out/node-' + name + '.bin');`}
    out[name] = {};
    for (const c of ${JSON.stringify(VARIANTS)}) out[name][c] = m.accuracy(data, c);
    ${inNode ? `if (save) save(name, m.compute(data, 'Math'));` : ''}
  }
  return out;
`;

function inNode(job: string, variant: string, flags: string[] = [], save = false): unknown {
  const file = join(OUT, 'job.mjs');
  const result = join(OUT, 'job.json');
  writeFileSync(
    file,
    `import { readFileSync, writeFileSync } from 'node:fs';
     const load = async (p) => {
       const b = readFileSync(p.replace('/ref', ${JSON.stringify(REF)}));
       return new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
     };
     const save = ${save} && ((name, a) => writeFileSync(${JSON.stringify(OUT)} + '/node-' + name + '.bin', a));
     const r = await (async () => { ${script(job, variant, true)} })();
     writeFileSync(${JSON.stringify(result)}, JSON.stringify(r));`,
  );
  execFileSync(process.execPath, [...flags, file], { stdio: 'inherit' });
  return JSON.parse(readFileSync(result, 'utf8'));
}

type Results = Record<string, unknown>;
const results: Record<string, Results> = {};
const jobs: [string, string][] = only.flatMap((j): [string, string][] =>
  ENGINE_JOBS.includes(j) ? VARIANTS.map((v) => [j, v]) : [[j, '']],
);
const key = (j: string, v: string) => (v ? `${j}:${v}` : j);

const started = Date.now();
const note = (s: string) => console.log(`${((Date.now() - started) / 1000).toFixed(0)} s  ${s}`);

// ── Node: optimised as usual, and with the interpreter only ─────────────────────────────────
results.node = { version: `Node ${process.versions.node} (V8 ${process.versions.v8})` };
for (const [j, v] of jobs) {
  results.node[key(j, v)] = inNode(j, v, [], j === 'accuracy');
  note(`node ${key(j, v)}`);
}
results['node-interpreted'] = { version: 'the same Node with --jitless (no compiled code)' };
for (const [j, v] of jobs.filter(([j]) => !['timings', 'costs', 'random'].includes(j))) {
  results['node-interpreted'][key(j, v)] = inNode(j, v, ['--jitless']);
  note(`node-interpreted ${key(j, v)}`);
}

// ── Browsers ────────────────────────────────────────────────────────────────────────────────
const server = createServer((req, res) => {
  const path = req.url!.replace(/^\/ref\//, '/../ref/');
  try {
    if (path === '/') return void res.setHeader('content-type', 'text/html').end('<!doctype html>');
    const file = req.url!.startsWith('/ref/')
      ? join(REF, req.url!.slice(5))
      : join(OUT, req.url!.replace('/out/', '/'));
    const type = file.endsWith('.mjs') ? 'text/javascript' : 'application/octet-stream';
    res.setHeader('content-type', type).end(readFileSync(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const address = server.address() as { port: number };
const url = `http://127.0.0.1:${address.port}/`;

interface Launched {
  version(): string;
  newPage(): Promise<{
    goto(u: string): Promise<unknown>;
    setDefaultTimeout(ms: number): void;
    evaluate(source: string): Promise<unknown>;
    close(): Promise<void>;
  }>;
  close(): Promise<void>;
}
const playwright = createRequire(join(here, '../../apps/gallery/package.json'))(
  '@playwright/test',
) as Record<string, { launch(o: Record<string, unknown>): Promise<Launched> }>;
for (const name of ['chromium', 'firefox', 'webkit']) {
  const executable = process.env[name.toUpperCase()];
  if (executable === 'skip') continue;
  const browser = await playwright[name]!.launch(executable ? { executablePath: executable } : {});
  const r: Results = (results[name] = { version: `${name} ${browser.version()}` });
  for (const [j, v] of jobs) {
    const page = await browser.newPage();
    await page.goto(url);
    r[key(j, v)] = await page.evaluate(`(async () => {
      const load = async (p) => new Float64Array(await (await fetch(p)).arrayBuffer());
      ${script(j, v, false)}
    })()`);
    await page.close();
    note(`${name} ${key(j, v)}`);
  }
  await browser.close();
}
server.close();

writeFileSync(
  join(OUT, 'spike.json'),
  JSON.stringify(
    {
      date: new Date().toISOString().slice(0, 10),
      machine: `${cpus()[0]?.model.trim()} × ${cpus().length}, ${osType()} ${release()}`,
      functions: index,
      results,
    },
    null,
    1,
  ),
);
note(join(OUT, 'spike.json'));
