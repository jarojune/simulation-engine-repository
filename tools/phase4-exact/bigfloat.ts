/**
 * Phase 4, step 0 spike: elementary functions in integer (BigInt) arithmetic, to any precision.
 * They build the correctly rounded candidate's tables when the module loads, and are its last
 * resort when a result lies too close to the midpoint of two doubles (correct.ts). Values are
 * fixed point: an integer N with F fraction bits stands for N / 2^F.
 */

import { pow2 } from './bits.js';

const TWO_M100 = pow2(-100);
const TWO_900 = pow2(900);

const f64 = new Float64Array(1);
const u64 = new BigUint64Array(f64.buffer);

/** A finite x as m·2^e with m an integer (signed). */
export function decompose(x: number): { m: bigint; e: number } {
  f64[0] = x;
  const b = u64[0]!;
  const ex = Number((b >> 52n) & 0x7ffn);
  const frac = b & 0xfffffffffffffn;
  const m = ex === 0 ? frac : frac | 0x10000000000000n;
  return { m: b >> 63n ? -m : m, e: (ex === 0 ? 1 : ex) - 1075 };
}

export const shift = (n: bigint, k: number): bigint => (k >= 0 ? n << BigInt(k) : n >> BigInt(-k));

/** x in fixed point with F fraction bits (truncated below them). */
export function fixed(x: number, F: number): bigint {
  const { m, e } = decompose(x);
  return shift(m, e + F);
}

export const bitLength = (n: bigint): number => {
  const s = n.toString(16);
  return (s.length - 1) * 4 + (32 - Math.clz32(parseInt(s[0]!, 16)));
};

/** N·2^e rounded to the nearest double, ties to even, with subnormals and overflow. */
export function toDouble(N: bigint, e: number): number {
  if (N === 0n) return 0;
  const neg = N < 0n;
  const a = neg ? -N : N;
  // The weight of the last bit kept: 53 significant bits, but never below 2^-1074.
  const q = Math.max(bitLength(a) + e - 53, -1074);
  const drop = q - e;
  let m: bigint;
  if (drop <= 0) m = a << BigInt(-drop);
  else {
    const d = BigInt(drop);
    m = a >> d;
    const rest = a - (m << d);
    const half = 1n << (d - 1n);
    if (rest > half || (rest === half && m & 1n)) m += 1n;
  }
  // m ≤ 2^53 and 2^q is at least the smallest subnormal, so both products are exact.
  let v = Number(m);
  if (q > 900) v = v * TWO_900 * pow2(q - 900);
  else if (q < -1000) v = v * pow2(q + 100) * TWO_M100;
  else v *= pow2(q);
  return neg ? -v : v;
}

const memo = (f: (F: number) => bigint) => {
  const seen = new Map<number, bigint>();
  return (F: number): bigint => {
    let v = seen.get(F);
    if (v === undefined) seen.set(F, (v = f(F)));
    return v;
  };
};

/** atan(1/n) or, with sign +1, atanh(1/n), with F fraction bits. */
function arcInverse(n: bigint, F: number, sign: 1 | -1): bigint {
  let p = (1n << BigInt(F)) / n;
  let s = p;
  for (let k = 3n; p !== 0n; k += 2n) {
    p /= n * n;
    s += sign === 1 || k % 4n === 1n ? p / k : -(p / k);
  }
  return s;
}
/** π by Machin's formula, and ln 2 = 18 atanh(1/26) − 2 atanh(1/4801) + 8 atanh(1/8749). */
export const bigPi = memo((F) => {
  const G = F + 32;
  return (16n * arcInverse(5n, G, -1) - 4n * arcInverse(239n, G, -1)) >> 32n;
});
export const bigLn2 = memo((F) => {
  const G = F + 32;
  const s =
    18n * arcInverse(26n, G, 1) - 2n * arcInverse(4801n, G, 1) + 8n * arcInverse(8749n, G, 1);
  return s >> 32n;
});

const nearest = (a: bigint, b: bigint): bigint => {
  // round(a / b) for b > 0
  const t = 2n * a + b;
  const q = t / (2n * b);
  return t < 0n && t % (2n * b) !== 0n ? q - 1n : q;
};

/** e^X for fixed-point X: e^X = N/2^F · 2^k. */
export function bigExp(X: bigint, F: number): { N: bigint; k: number } {
  const G = F + 32;
  const x = X << 32n;
  const k = nearest(x, bigLn2(G));
  const r = (x - k * bigLn2(G)) >> 8n;
  const g = BigInt(G);
  let term = 1n << g;
  let s = term;
  for (let n = 1n; term !== 0n && term !== -1n; n++) {
    term = ((term * r) >> g) / n;
    s += term;
  }
  for (let i = 0; i < 8; i++) s = (s * s) >> g;
  return { N: s >> 32n, k: Number(k) };
}

/** ln(m·2^e) for an integer m > 0, with F fraction bits. */
export function bigLog(m: bigint, e: number, F: number): bigint {
  const G = F + 32;
  const g = BigInt(G);
  let k = bitLength(m);
  // y = m / 2^k in [√½, √2)
  if (m * m * 2n < 1n << BigInt(2 * k)) k -= 1;
  const num = m - (1n << BigInt(k));
  const den = m + (1n << BigInt(k));
  const z = (num << g) / den;
  const z2 = (z * z) >> g;
  let p = z;
  let s = z;
  for (let n = 3n; p !== 0n && p !== -1n; n += 2n) {
    p = (p * z2) >> g;
    s += p / n;
  }
  return (2n * s + BigInt(k + e) * bigLn2(G)) >> 32n;
}

/** sin and cos of a fixed-point angle |R| < 1. */
export function bigSinCos(R: bigint, F: number): { s: bigint; c: bigint } {
  const g = BigInt(F);
  const sum = (first: bigint, start: bigint): bigint => {
    let t = first;
    let s = first;
    for (let n = start; t !== 0n && t !== -1n; n += 2n) {
      t = -(((((t * R) >> g) * R) >> g) / (n * (n + 1n)));
      s += t;
    }
    return s;
  };
  return { s: sum(R, 2n), c: sum(1n << g, 1n) };
}

/** x − n·π/2 with F fraction bits, and n mod 4. */
export function bigReduce(x: number, F: number): { R: bigint; n: number } {
  const { m, e } = decompose(x);
  const G = F + Math.max(0, e + 64);
  const X = shift(m, e + G);
  const half = bigPi(G) >> 1n;
  const n = nearest(X, half);
  return { R: shift(X - n * half, F - G), n: Number(((n % 4n) + 4n) % 4n) };
}

/** x − n·π/2 as two doubles into `out`; returns n mod 4. For arguments too large for fdlibm's
 * three-part π/2. */
export function reducePio2Big(x: number, out: Float64Array): number {
  const { R, n } = bigReduce(x, 256);
  const hi = toDouble(R, -256);
  out[0] = hi;
  out[1] = toDouble(R - fixed(hi, 256), -256);
  return n;
}
