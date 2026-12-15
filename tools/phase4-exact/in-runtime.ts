/**
 * Phase 4, step 0 spike: the measurements that run inside each JavaScript runtime. `spike.ts`
 * bundles this file and runs the same bundle in Node and in each browser.
 */

import * as correct from './correct.js';
import * as fdlibm from './fdlibm.js';

type Fn = (x: number, y: number) => number;
const maths = Math as unknown as Record<string, Fn>;
const CANDIDATES: Record<string, Record<string, Fn>> = {
  Math: maths,
  fdlibm: fdlibm as unknown as Record<string, Fn>,
  correct: correct as unknown as Record<string, Fn>,
};

export interface Data {
  readonly name: string;
  readonly n: number;
  readonly args: number;
  readonly ranges: readonly { label: string; from: number; to: number }[];
  /** x, then y when there are two arguments, then the results, then the residuals. */
  readonly columns: Float64Array;
  /** Node's `Math` results, to compare a browser's with; none in Node itself. */
  readonly node?: Float64Array;
}
export interface Accuracy {
  /** Inputs whose result is not the correctly rounded one, per range. */
  readonly wrong: number[];
  /** Largest distance from the correctly rounded result, in doubles, per range. */
  readonly maxSteps: number[];
  /** Largest error against the exact result, in ulp, per range. */
  readonly maxUlp: number[];
  /** FNV-1a (two 32-bit lanes) over the bits of every result. */
  readonly hash: string;
  /** Results whose bits differ from Node's `Math`; −1 in Node. */
  readonly fromNode: number;
  /** Times the slow path ran (candidate `correct` only). */
  readonly slow: number;
}

/** Doubles as integers in numeric order, so a difference counts the doubles between them. */
function ordered(hi: number, lo: number): number {
  const a = (hi & 0x7fffffff) * 4294967296 + lo;
  return hi >>> 31 ? -a : a;
}

export function compute(d: Data, candidate: string): Float64Array {
  const f = CANDIDATES[candidate]![d.name]!;
  const { n, columns } = d;
  const out = new Float64Array(n);
  if (d.args === 2) for (let i = 0; i < n; i++) out[i] = f(columns[i]!, columns[n + i]!);
  else for (let i = 0; i < n; i++) out[i] = (f as (x: number) => number)(columns[i]!);
  return out;
}

export function accuracy(d: Data, candidate: string): Accuracy {
  const before = correct.slow.count;
  const out = compute(d, candidate);
  const slow = correct.slow.count - before;
  const ref = d.columns.subarray(d.args * d.n, (d.args + 1) * d.n);
  const residual = d.columns.subarray((d.args + 1) * d.n);
  const bits = new Uint32Array(out.buffer);
  const refBits = new Uint32Array(ref.slice().buffer);
  const node = d.node && new Uint32Array(d.node.slice().buffer);
  let fromNode = node ? 0 : -1;
  let h1 = 0x811c9dc5;
  let h2 = 0x1234567;
  for (let i = 0; i < d.n; i++) {
    h1 = Math.imul(h1 ^ bits[2 * i]!, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ bits[2 * i + 1]!, 0x01000193) >>> 0;
    if (node && (node[2 * i] !== bits[2 * i] || node[2 * i + 1] !== bits[2 * i + 1])) fromNode++;
  }
  const wrong: number[] = [];
  const maxSteps: number[] = [];
  const maxUlp: number[] = [];
  for (const { from, to } of d.ranges) {
    let w = 0;
    let s = 0;
    let u = 0;
    for (let i = from; i < to; i++) {
      // The difference of two close 64-bit integers: high and low halves apart, to stay exact.
      const hi = (bits[2 * i + 1]! & 0x7fffffff) - (refBits[2 * i + 1]! & 0x7fffffff);
      const lo = bits[2 * i]! - refBits[2 * i]!;
      const sameSign = bits[2 * i + 1]! >>> 31 === refBits[2 * i + 1]! >>> 31;
      const step = sameSign
        ? hi * 4294967296 + lo
        : ordered(bits[2 * i + 1]!, bits[2 * i]!) - ordered(refBits[2 * i + 1]!, refBits[2 * i]!);
      if (step !== 0) w++;
      s = Math.max(s, Math.abs(step));
      const sign = refBits[2 * i + 1]! >>> 31 ? -1 : 1;
      u = Math.max(u, Math.abs(step - sign * residual[i]!));
    }
    wrong.push(w);
    maxSteps.push(s);
    maxUlp.push(u);
  }
  const hash = h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
  return { wrong, maxSteps, maxUlp, hash, fromNode, slow };
}

/** xorshift32, so every runtime draws the same inputs. */
function draws(n: number, map: (u: number) => number): Float64Array {
  let s = 2463534242;
  return Float64Array.from({ length: n }, () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return map((s >>> 0) / 4294967296);
  });
}

/** Inputs like the engines' own, for timing. */
const TYPICAL: Record<string, [(u: number) => number, ((u: number) => number)?]> = {
  exp: [(u) => -40 * u],
  expm1: [(u) => 80 * u - 40],
  log: [(u) => 1 - u],
  log1p: [(u) => 2000 * u],
  sin: [(u) => 2 * Math.PI * u],
  cos: [(u) => 2 * Math.PI * u],
  pow: [(u) => 1000 * u, (u) => 6 * u - 3],
  hypot: [(u) => 20 * u - 10, (u) => 7 * u - 3],
};

/** Nanoseconds per call: the median of 7 batches of at least 100 ms, less the loop's own cost. */
export function timings(): Record<string, Record<string, number>> {
  const N = 4096;
  const sink = new Float64Array(1);
  const time = (f: Fn, x: Float64Array, y: Float64Array): number => {
    // A loop of its own for each function, so one function's types do not slow the next.
    const loop = new Function(
      'f',
      'x',
      'y',
      'sink',
      'reps',
      `let s = 0;
       for (let r = 0; r < reps; r++) for (let i = 0; i < ${N}; i++) s += f(x[i], y[i]);
       sink[0] = s;`,
    ) as (f: Fn, x: Float64Array, y: Float64Array, sink: Float64Array, reps: number) => void;
    loop(f, x, y, sink, 20);
    let reps = 8;
    for (;;) {
      const t0 = performance.now();
      loop(f, x, y, sink, reps);
      if (performance.now() - t0 >= 100) break;
      reps *= 2;
    }
    const runs: number[] = [];
    for (let i = 0; i < 7; i++) {
      const t0 = performance.now();
      loop(f, x, y, sink, reps);
      runs.push(((performance.now() - t0) * 1e6) / (reps * N));
    }
    return runs.sort((a, b) => a - b)[3]!;
  };
  const out: Record<string, Record<string, number>> = {};
  for (const [name, [gx, gy]] of Object.entries(TYPICAL)) {
    const x = draws(N, gx);
    const y = gy ? draws(N + 1, gy).slice(1) : x;
    const empty = time((a) => a, x, y);
    out[name] = {};
    for (const [c, fns] of Object.entries(CANDIDATES)) {
      const g = fns[name]!;
      // `Math` functions are called through an arrow, as an engine's source calls them.
      const call = gy
        ? (new Function('g', 'return (a, b) => g(a, b)')(g) as Fn)
        : (new Function('g', 'return (a) => g(a)')(g) as Fn);
      out[name][c] = Math.max(0, time(call, x, y) - empty);
    }
  }
  return out;
}

/**
 * Whether the exponent operator with a whole constant gives the same bits as multiplying out.
 * The comparison runs once in fresh code (interpreted) and again when hot (optimised).
 */
export function exponent(): Record<string, { inputs: number; cold: number; hot: number }> {
  const N = 1_000_000;
  const wide = draws(2 * N, (u) => u);
  const f = new Float64Array(1);
  const u = new Uint32Array(f.buffer);
  const x = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const a = wide[2 * i]!;
    const b = wide[2 * i + 1]!;
    if (i % 2) x[i] = 20 * a - 10;
    else {
      // Any exponent from 2^-120 to 2^120, so no power here overflows or underflows.
      u[0] = b * 4294967296;
      u[1] = (Math.floor(a * 240) + 903) * 1048576 + Math.floor(b * 1048575);
      x[i] = f[0]!;
    }
  }
  const cases: Record<string, [string, string]> = {
    'x ** 2 against x * x': ['x ** 2', 'x * x'],
    'Math.pow(x, 2) against x * x': ['Math.pow(x, 2)', 'x * x'],
    'x ** y, y = 2 held in a variable': ['x ** y', 'x * x'],
    'x ** 3 against x * x * x': ['x ** 3', 'x * x * x'],
    'x ** 4 against (x * x) * (x * x)': ['x ** 4', '(x * x) * (x * x)'],
    'x ** 0.5 against Math.sqrt(x), x > 0': ['Math.abs(x) ** 0.5', 'Math.sqrt(Math.abs(x))'],
    'x ** -1 against 1 / x': ['x ** -1', '1 / x'],
  };
  const out: Record<string, { inputs: number; cold: number; hot: number }> = {};
  for (const [label, [a, b]] of Object.entries(cases)) {
    let cold = 0;
    // New code for every 20 inputs: too few calls for any runtime to optimise it.
    for (let k = 0; k < 2000; k++) {
      const g = new Function('v', 'from', 'y', body(a, b, 20)) as Probe;
      cold += g(x, k * 20, 2);
    }
    const g = new Function('v', 'from', 'y', body(a, b, 10_000)) as Probe;
    for (let k = 0; k < 50; k++) g(x, 0, 2);
    let hot = 0;
    for (let k = 0; k < N; k += 10_000) hot += g(x, k, 2);
    out[label] = { inputs: N, cold, hot };
  }
  return out;
}
type Probe = (v: Float64Array, from: number, y: number) => number;
const body = (a: string, b: string, n: number) =>
  `let d = 0;
   for (let i = from; i < from + ${n}; i++) { const x = v[i]; if ((${a}) !== (${b})) d++; }
   return d;`;

/** Milliseconds to load each candidate are measured by the driver; this proves it loaded. */
export const loaded = true;
