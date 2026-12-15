/**
 * Phase 4, step 0 spike: check what correct.ts relies on. (1) The double-double fast paths'
 * error, against 400-bit integer arithmetic, must stay below the bound each rounding test
 * assumes. (2) The slow path must agree with the fast path, since random inputs almost never
 * reach it. (3) `pow` must round exact midpoints to even. Also the modules' size and load time.
 *
 * Usage: tsx tools/phase4-exact/check-correct.ts
 */

import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { createRng } from '../../packages/kernel/src/index.js';
import { bigExp, bigLog, bigReduce, bigSinCos, decompose, fixed, shift } from './bigfloat.js';
import * as c from './correct.js';

const rng = createRng(20261215);
const N = 100_000;
const F = 400;

/** log2 of |pair/exact − 1|. */
function errorBits([h, l]: readonly number[], exact: bigint): number {
  const d = fixed(h!, F) + fixed(l!, F) - exact;
  const q = ((d < 0n ? -d : d) << 200n) / (exact < 0n ? -exact : exact);
  return q === 0n ? -Infinity : Math.log2(Number(q)) - 200;
}
const exactSin = (x: number, turn: number): bigint => {
  const { R, n } = bigReduce(x, F);
  const { s, c } = bigSinCos(R, F);
  const q = (n + turn) & 3;
  return (q & 2 ? -1n : 1n) * (q & 1 ? c : s);
};
const cases: [string, () => number, (x: number) => number[], (x: number) => bigint, number][] = [
  [
    'exp',
    () => rng.uniform(-700, 709),
    (x) => c.pairs.exp(x),
    (x) => bigExp(fixed(x, F), F).N,
    -94,
  ],
  ['log', () => rng.uniform(0, 3), (x) => c.pairs.log(x), (x) => ln(x), -94],
  ['log, near 1', () => 1 + rng.uniform(-1e-3, 1e-3), (x) => c.pairs.log(x), (x) => ln(x), -94],
  [
    'log, every size',
    () => rng.uniform(1, 2) * 2 ** rng.int(2000) * 2 ** -1000,
    (x) => c.pairs.log(x),
    (x) => ln(x),
    -94,
  ],
  ['sin', () => rng.uniform(-100, 100), (x) => c.pairs.sin(x), (x) => exactSin(x, 0), -92],
  [
    'sin, to 25,000',
    () => rng.uniform(-25000, 25000),
    (x) => c.pairs.sin(x),
    (x) => exactSin(x, 0),
    -92,
  ],
  [
    'sin, near 0',
    () => rng.uniform(-0.02, 0.02),
    (x) => c.pairs.sin(x),
    (x) => exactSin(x, 0),
    -92,
  ],
  ['cos', () => rng.uniform(-100, 100), (x) => c.pairs.cos(x), (x) => exactSin(x, 1), -92],
];
function ln(x: number): bigint {
  const { m, e } = decompose(x);
  return bigLog(m, e, F);
}
for (const [name, draw, pair, exact, bound] of cases) {
  let worst = -Infinity;
  for (let i = 0; i < N / 5; i++) {
    const x = draw();
    const p = pair(x);
    let e = exact(x);
    if (name === 'exp') {
      // bigExp's power of two is ln 2's multiple; the pair's is another. Compare at one scale.
      e = shift(e, bigExp(fixed(x, F), F).k - p[2]!);
    }
    worst = Math.max(worst, errorBits(p, e));
  }
  console.log(`${name}: fast path's worst relative error 2^${worst.toFixed(1)}, bound 2^${bound}`);
  if (!(worst < bound)) process.exitCode = 1;
}

// expm1, log1p and pow have no pair of their own to inspect: compare them with the slow path.
let apart = 0;
for (let i = 0; i < N; i++) {
  const x = rng.uniform(-30, 30);
  const u = rng.uniform(1e-3, 50);
  const a = rng.uniform(-100, 100);
  const { m, e } = decompose(u);
  if (c.exp(x) !== c.slowPaths.expSlow(x)) apart++;
  if (c.expm1(x) !== c.slowPaths.expm1Slow(x)) apart++;
  if (c.expm1(x / 1e5) !== c.slowPaths.expm1Slow(x / 1e5)) apart++;
  if (c.log(u) !== c.slowPaths.logSlow(m, e)) apart++;
  if (c.sin(a) !== c.slowPaths.sinSlow(a, 0)) apart++;
  if (c.cos(a) !== c.slowPaths.sinSlow(a, 1)) apart++;
  if (c.pow(u, x) !== c.slowPaths.powSlow(u, x)) apart++;
  if (c.hypot(a, x) !== c.slowPaths.hypotSlow(Math.abs(a), Math.abs(x))) apart++;
}
console.log(`fast and slow paths apart: ${apart} of ${8 * N}`);
if (apart) process.exitCode = 1;

// (2^27 + 1)^2 needs 55 bits; odd cubes of 18-bit numbers need 54: exact midpoints.
let ties = 0;
let wrong = 0;
for (let i = 0; i < 20000; i++) {
  const k = 2 * rng.int(2 ** 17) + 2 ** 17 + 1;
  const b = BigInt(k) ** 3n;
  if (b.toString(2).length !== 54) continue;
  ties++;
  // Number(bigint) rounds to nearest, ties to even, exactly (ECMAScript).
  if (c.pow(k, 3) !== Number(b)) wrong++;
}
console.log(`pow at exact midpoints: ${wrong} wrong of ${ties}`);
if (wrong) process.exitCode = 1;

const fromTsx = createRequire(createRequire(import.meta.url).resolve('tsx/package.json'));
const { buildSync } = fromTsx('esbuild') as { buildSync(o: Record<string, unknown>): unknown };
const dir = mkdtempSync(join(tmpdir(), 'exact-'));
for (const name of ['fdlibm', 'correct']) {
  const outfile = join(dir, `${name}.mjs`);
  buildSync({
    entryPoints: [join(dirname(fileURLToPath(import.meta.url)), `${name}.ts`)],
    outfile,
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
  });
  const raw = readFileSync(outfile);
  writeFileSync(outfile, raw);
  const t0 = performance.now();
  await import(pathToFileURL(outfile).href);
  const ms = performance.now() - t0;
  console.log(
    `${name}: ${raw.length} bytes minified, ${gzipSync(raw).length} gzipped, loads in ${ms.toFixed(1)} ms`,
  );
}
