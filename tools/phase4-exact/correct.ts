/**
 * Phase 4, step 0 spike: candidate B for exact maths (docs/phase-4-plan.md, P4-D1). Correctly
 * rounded functions, built the way CORE-MATH builds its own: compute the result as an
 * unevaluated sum of two doubles, with a known bound on its error; if every value within that
 * bound rounds to the same double, return it; otherwise compute it again more precisely. It is
 * not a port of CORE-MATH, whose C relies on a fused multiply-add that JavaScript does not have.
 *
 * - The fast path works in double-double arithmetic (about 100 bits), with `+ − × ÷` and
 *   `Math.sqrt` only.
 * - The slow path uses integers (BigInt, bigfloat.ts) and raises its precision until the
 *   rounding is certain. It is needed for roughly one random input in 2^35, for exact
 *   midpoints of `pow`, and for subnormal results.
 * - The tables are computed from integers when the module loads, so none is typed in by hand.
 *
 * Not used by any package; see fdlibm.ts.
 */

import {
  bigExp,
  bigLn2,
  bigLog,
  bigPi,
  bigReduce,
  bigSinCos,
  bitLength,
  decompose,
  fixed,
  shift,
  toDouble,
} from './bigfloat.js';
import { HI, pow2 } from './bits.js';

const TWO_M1022 = pow2(-1022);
const TWO_M1000 = pow2(-1000);
const TWO_M400 = pow2(-400);
const TWO_M98 = pow2(-98);
const TWO_M94 = pow2(-94);
const TWO_M93 = pow2(-93);
const TWO_M92 = pow2(-92);
const TWO_M84 = pow2(-84);
const TWO_M55 = pow2(-55);
const TWO_M54 = pow2(-54);
const TWO_M27 = pow2(-27);
const TWO_53 = pow2(53);
const TWO_500 = pow2(500);

// ── Double-double arithmetic ────────────────────────────────────────────────────────────────
// A function that returns a pair leaves the low part in L[0] and returns the high part.
// A typed array, not a module variable, so nothing is allocated.

const L = new Float64Array(1);

function twoSum(a: number, b: number): number {
  const s = a + b;
  const t = s - a;
  L[0] = a - (s - t) + (b - t);
  return s;
}
function fastTwoSum(a: number, b: number): number {
  const s = a + b;
  L[0] = b - (s - a);
  return s;
}
function twoProd(a: number, b: number): number {
  const p = a * b;
  let c = 134217729 * a;
  const ah = c - (c - a);
  const al = a - ah;
  c = 134217729 * b;
  const bh = c - (c - b);
  const bl = b - bh;
  L[0] = ah * bh - p + ah * bl + al * bh + al * bl;
  return p;
}
function mul(ah: number, al: number, bh: number, bl: number): number {
  const p = twoProd(ah, bh);
  return fastTwoSum(p, L[0]! + (ah * bl + al * bh));
}
function add(ah: number, al: number, bh: number, bl: number): number {
  const s = twoSum(ah, bh);
  const e = L[0]!;
  const t = twoSum(al, bl);
  const f = L[0]!;
  const u = fastTwoSum(s, e + t);
  return fastTwoSum(u, L[0]! + f);
}

/** A fixed-point integer as a double-double. */
function pair(N: bigint, F: number): [number, number] {
  const h = toDouble(N, -F);
  return [h, toDouble(N - fixed(h, F), -F)];
}

// ── Scaling ─────────────────────────────────────────────────────────────────────────────────

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);

/** How often the slow path ran, for the tests and the write-up. */
export const slow = { count: 0 };

/**
 * Round N/2^F·2^k, known to within 2^(guard) units of N, if that settles the rounding. NaN
 * means it does not.
 */
function settle(N: bigint, F: number, k: number, guard = 24n): number {
  const d = 1n << guard;
  const a = toDouble(N - d, k - F);
  return a === toDouble(N + d, k - F) ? a : NaN;
}

// ── exp, expm1 ──────────────────────────────────────────────────────────────────────────────

const F0 = 256;
const EXP_H = new Float64Array(128);
const EXP_L = new Float64Array(128);
for (let j = 0; j < 128; j++) {
  const { N, k } = bigExp((BigInt(j) * bigLn2(F0)) >> 7n, F0);
  [EXP_H[j], EXP_L[j]] = pair(shift(N, k), F0) as [number, number];
}
/** Split N into parts of `bits` bits, so that a multiple of 20 bits times each is exact. */
function parts(N: bigint, F: number, bits: number): [number, number, number, number] {
  const out: number[] = [];
  for (let i = 0; i < 3; i++) {
    const h = toDouble(N, -F);
    const u = pow2(bitLength(N) - F - bits);
    const p = Math.floor(h / u) * u;
    out.push(p);
    N -= fixed(p, F);
  }
  out.push(toDouble(N, -F));
  return out as [number, number, number, number];
}
const [E1, E2, E3] = parts(bigLn2(F0) >> 7n, F0, 33);
const E4 = parts(bigLn2(F0) >> 7n, F0, 33)[3];
const INV = 184.6649652337873; // 128 / ln 2
const INV_LN2 = 1.4426950408889634;
const THIRD_H = 1 / 3;
const THIRD_L = 1.850371707708594e-17;
const SIXTH_H = 1 / 6;
const SIXTH_L = 9.25185853854297e-18;
const T24_H = 1 / 24;
const T24_L = 2.3129646346357427e-18;

/** e^(r + s) − 1 as a pair, for |r| < 2^-8.5. */
function expm1Small(r: number, s: number): number {
  const tail = r * (1 / 120 + r * (1 / 720 + r * (1 / 5040 + r * (1 / 40320 + r * (1 / 362880)))));
  let h = fastTwoSum(T24_H, tail + T24_L);
  let l = L[0]!;
  h = mul(h, l, r, s);
  h = add(SIXTH_H, SIXTH_L, h, L[0]!);
  l = L[0]!;
  h = mul(h, l, r, s);
  h = add(0.5, 0, h, L[0]!);
  l = L[0]!;
  h = mul(h, l, r, s);
  h = add(1, 0, h, L[0]!);
  l = L[0]!;
  return mul(h, l, r, s);
}

/** The power of two that `expPair`'s result must be multiplied by. */
let expK = 0;
/** e^(x + y) = (h + l)·2^expK, for |x| < 746. */
function expPair(x: number, y: number): number {
  const k = Math.floor(x * INV + 0.5);
  let r = x - k * E1;
  r = twoSum(r, -k * E2);
  let s = L[0]!;
  r = twoSum(r, -k * E3);
  s += L[0]! + (y - k * E4);
  r = fastTwoSum(r, s);
  const h = expm1Small(r, L[0]!);
  const l = L[0]!;
  const j = k & 127;
  expK = (k - j) / 128;
  const th = EXP_H[j]!;
  const tl = EXP_L[j]!;
  const ph = mul(th, tl, h, l);
  return add(th, tl, ph, L[0]!);
}

function expSlow(x: number): number {
  slow.count++;
  for (let F = F0; ; F *= 2) {
    const { N, k } = bigExp(fixed(x, F), F);
    const v = settle(N, F, k);
    if (v === v) return v;
  }
}

export function exp(x: number): number {
  if (x > 709.782712893384) return Infinity;
  if (x < -745.1332191019412) return 0;
  if (x !== x) return NaN;
  if (Math.abs(x) < TWO_M54) return 1;
  const h = expPair(x, 0);
  const l = L[0]!;
  const e = h * TWO_M94;
  const v = h + (l + e);
  if (v !== h + (l - e) || expK < -1020) return expSlow(x);
  return expK > 1023 ? v * 2 * pow2(expK - 1) : v * pow2(expK);
}

function expm1Slow(x: number): number {
  slow.count++;
  for (let F = F0; ; F *= 2) {
    const { N, k } = bigExp(fixed(x, F), F);
    const v = settle(shift(N, k) - (1n << BigInt(F)), F, 0, BigInt(24 + Math.max(0, k)));
    if (v === v) return v;
  }
}

export function expm1(x: number): number {
  if (x > 709.782712893384) return Infinity;
  if (x < -38) return -1;
  if (x !== x) return NaN;
  const ax = Math.abs(x);
  if (ax < TWO_M54) return x;
  let h: number;
  let l: number;
  let e: number;
  let k = 0;
  if (ax < 0.0026) {
    h = expm1Small(x, 0);
    l = L[0]!;
    e = Math.abs(h) * TWO_M94;
  } else {
    h = expPair(x, 0);
    l = L[0]!;
    k = expK;
    if (k > 110) {
      // The 1 is below the error bound.
      e = h * TWO_M93;
    } else {
      const p = pow2(k);
      h = add(h * p, l * p, -1, 0);
      l = L[0]!;
      e = (Math.abs(h) + p) * TWO_M93;
      k = 0;
    }
  }
  const v = h + (l + e);
  if (v !== h + (l - e)) return expm1Slow(x);
  return k > 1023 ? v * 2 * pow2(k - 1) : v * pow2(k);
}

// ── log, log1p ──────────────────────────────────────────────────────────────────────────────

/** For i = 90 … 182: c ≈ 128/i with 9 significant bits, and −ln c as a pair. */
const LOG_C = new Float64Array(183);
const LOG_H = new Float64Array(183);
const LOG_L = new Float64Array(183);
for (let i = 90; i <= 182; i++) {
  const n = Math.round((256 * 128) / i);
  LOG_C[i] = n / 256;
  if (n === 256) continue;
  [LOG_H[i], LOG_L[i]] = pair(-bigLog(BigInt(n), -8, F0), F0) as [number, number];
}
const [N1, N2, N3] = parts(bigLn2(F0), F0, 40);
const FIFTH_L = -1.1102230246251566e-17;

/**
 * ln(x + y) as a pair, for a normal x > 0 and |y| ≤ ulp(x)/2. Relative error below 2^-96.
 */
function logPair(x: number, y: number): number {
  f64[0] = x;
  const w = u32[HI]!;
  let e = (w >>> 20) - 1023;
  u32[HI] = (w & 0xfffff) | 0x3ff00000;
  let m = f64[0]!;
  let n = y === 0 ? 0 : e > 1000 ? y * TWO_M1000 * pow2(1000 - e) : y * pow2(-e);
  if (m > 1.4142135623730951) {
    m *= 0.5;
    n *= 0.5;
    e += 1;
  }
  const i = Math.floor(m * 128 + 0.5);
  const c = LOG_C[i]!;
  // r + s = (m + n)·c − 1: the product is exact, and so is the subtraction.
  let r = twoProd(m, c);
  let s = L[0]!;
  r = twoSum(r - 1, s + n * c);
  s = L[0]!;
  const tail =
    r *
    (1 / 7 +
      r *
        (-1 / 8 +
          r *
            (1 / 9 +
              r *
                (-1 / 10 +
                  r * (1 / 11 + r * (-1 / 12 + r * (1 / 13 + r * (-1 / 14 + r * (1 / 15)))))))));
  let h = fastTwoSum(-SIXTH_H, tail - SIXTH_L);
  h = mul(h, L[0]!, r, s);
  h = add(0.2, FIFTH_L, h, L[0]!);
  h = mul(h, L[0]!, r, s);
  h = add(-0.25, 0, h, L[0]!);
  h = mul(h, L[0]!, r, s);
  h = add(THIRD_H, THIRD_L, h, L[0]!);
  h = mul(h, L[0]!, r, s);
  h = add(-0.5, 0, h, L[0]!);
  h = mul(h, L[0]!, r, s);
  h = add(1, 0, h, L[0]!);
  h = mul(h, L[0]!, r, s);
  let l = L[0]!;
  if (i !== 128) {
    h = add(LOG_H[i]!, LOG_L[i]!, h, l);
    l = L[0]!;
  }
  if (e === 0) {
    L[0] = l;
    return h;
  }
  // e·N1 and e·N2 are exact.
  const t = twoSum(e * N1, e * N2);
  const u = L[0]! + e * N3;
  return add(t, u, h, l);
}

/** ln(m·2^e), correctly rounded. */
function logSlow(m: bigint, e: number): number {
  slow.count++;
  for (let F = F0; ; F *= 2) {
    const v = settle(bigLog(m, e, F), F, 0);
    if (v === v) return v;
  }
}

export function log(x: number): number {
  if (!(x > 0)) return x === 0 ? -Infinity : NaN;
  if (x === Infinity) return x;
  if (x === 1) return 0;
  if (x < TWO_M1022) {
    const { m, e } = decompose(x);
    return logSlow(m, e);
  }
  const h = logPair(x, 0);
  const l = L[0]!;
  const e = h * TWO_M94;
  const v = h + (l + e);
  if (v !== h + (l - e)) {
    const { m, e } = decompose(x);
    return logSlow(m, e);
  }
  return v;
}

export function log1p(x: number): number {
  if (!(x > -1)) return x === -1 ? -Infinity : NaN;
  if (x === Infinity || Math.abs(x) < TWO_M54) return x;
  const u = twoSum(1, x);
  const h = logPair(u, L[0]!);
  const l = L[0]!;
  const e = h * TWO_M94;
  const v = h + (l + e);
  if (v !== h + (l - e)) {
    const d = decompose(x);
    if (d.e >= 0) return logSlow((1n << 0n) + (d.m << BigInt(d.e)), 0);
    return logSlow((1n << BigInt(-d.e)) + d.m, d.e);
  }
  return v;
}

// ── pow ─────────────────────────────────────────────────────────────────────────────────────

function powSlow(ax: number, y: number): number {
  slow.count++;
  const X = decompose(ax);
  const Y = decompose(y);
  for (let F = F0; ; F *= 2) {
    // ln(ax) needs more fraction bits than F, since y multiplies its error.
    const G = F + 64 + Math.max(0, Y.e + 53);
    const p = shift(bigLog(X.m, X.e, G) * Y.m, Y.e + F - G);
    const { N, k } = bigExp(p, F);
    const v = settle(N, F, k, 32n);
    if (v === v) return v;
    // No double power that is not exactly a midpoint comes this close to one (the worst cases
    // known need under 120 bits beyond the 53), so this one is exact: drop the noise.
    if (F >= 512) return toDouble((N + (1n << 63n)) >> 64n, k - F + 64);
  }
}

/** `Math.pow`, with ECMAScript's special cases (pow(±1, ±∞) and pow(1, NaN) are NaN). */
export function pow(x: number, y: number): number {
  if (y === 0) return 1;
  if (x !== x || y !== y) return NaN;
  if (y === 1) return x;
  if (y === 2) return x * x;
  if (y === -1) return 1 / x;
  const ax = Math.abs(x);
  if (y === Infinity || y === -Infinity) {
    if (ax === 1) return NaN;
    return ax > 1 === y > 0 ? Infinity : 0;
  }
  if (y === 0.5 && x >= 0) return Math.sqrt(x + 0);
  const yInt = Math.floor(y) === y;
  const yOdd = yInt && Math.abs(y) < TWO_53 && Math.abs(y) % 2 === 1;
  const s = (x < 0 || Object.is(x, -0)) && yOdd ? -1 : 1;
  if (ax === 0 || ax === Infinity) return s * (y < 0 ? 1 / ax : ax);
  if (x < 0 && !yInt) return NaN;
  if (ax === 1) return s;
  if (ax < TWO_M1022) return s * powRange(ax, y, logPair(ax * TWO_500, 0) * INV_LN2 - 500);
  const lh = logPair(ax, 0);
  const ll = L[0]!;
  const est = lh * y;
  if (!(Math.abs(est) < 708)) return s * powRange(ax, y, lh * INV_LN2);
  if (Math.abs(est) < TWO_M55) return s;
  // |y| is at most 708·2^53 here, so the splitting in `twoProd` cannot overflow.
  const ph = mul(lh, ll, y, 0);
  const h = expPair(ph, L[0]!);
  const l = L[0]!;
  const e = h * TWO_M84;
  const v = h + (l + e);
  if (v !== h + (l - e) || expK < -1020) return s * powSlow(ax, y);
  return s * (expK > 1023 ? v * 2 * pow2(expK - 1) : v * pow2(expK));
}

/** Results that overflow, underflow or come close: settle the clear cases, then go slow. */
function powRange(ax: number, y: number, log2x: number): number {
  const b = log2x * y;
  if (b > 1025) return Infinity;
  if (b < -1076) return 0;
  return powSlow(ax, y);
}

// ── sin, cos ────────────────────────────────────────────────────────────────────────────────

/** sin and cos of jπ/128, j = 0 … 255, as pairs. */
const SIN_H = new Float64Array(256);
const SIN_L = new Float64Array(256);
{
  const eighth = bigPi(F0) >> 7n;
  const quarter: [number, number][] = [];
  for (let j = 0; j <= 64; j++) {
    // Above π/4, the cosine of the complement: the series needs an angle below 1.
    const { s, c } = bigSinCos(BigInt(j <= 32 ? j : 64 - j) * eighth, F0);
    quarter.push(pair(j <= 32 ? s : c, F0));
  }
  for (let j = 0; j < 256; j++) {
    const q = j & 127;
    const [h, l] = quarter[q <= 64 ? q : 128 - q]!;
    SIN_H[j] = j < 128 ? h : -h;
    SIN_L[j] = j < 128 ? l : -l;
  }
}
const [A1, A2, A3, A4] = parts(bigPi(F0) >> 7n, F0, 33);
const INV_A = 40.74366543152521; // 128 / π
const C120_H = 1 / 120;
const C120_L = 1.1564823173178714e-19;

/** sin(x + jπ/2) for |x| < 2^20·π/128, as a pair. */
function sinPair(x: number, quarterTurns: number): number {
  const k = Math.floor(x * INV_A + 0.5);
  let r = x - k * A1;
  r = twoSum(r, -k * A2);
  let s = L[0]!;
  r = twoSum(r, -k * A3);
  s = L[0]! + s;
  r = fastTwoSum(r, s);
  s = L[0]!;
  r = fastTwoSum(r, s - k * A4);
  s = L[0]!;
  const zh = mul(r, s, r, s);
  const zl = L[0]!;
  // sin r = r·(1 + z·(−1/6 + z·(1/120 + …)))
  let h = fastTwoSum(C120_H, C120_L + zh * (-1 / 5040 + zh * (1 / 362880 + zh * (-1 / 39916800))));
  h = mul(h, L[0]!, zh, zl);
  h = add(-SIXTH_H, -SIXTH_L, h, L[0]!);
  h = mul(h, L[0]!, zh, zl);
  h = add(1, 0, h, L[0]!);
  const sh = mul(h, L[0]!, r, s);
  const sl = L[0]!;
  const j = (k + 64 * quarterTurns) & 255;
  if ((j & 127) === 0) {
    L[0] = j === 0 ? sl : -sl;
    return j === 0 ? sh : -sh;
  }
  // cos r − 1 = z·(−1/2 + z·(1/24 + …))
  h = fastTwoSum(
    T24_H,
    T24_L + zh * (-1 / 720 + zh * (1 / 40320 + zh * (-1 / 3628800 + zh * (1 / 479001600)))),
  );
  h = mul(h, L[0]!, zh, zl);
  h = add(-0.5, 0, h, L[0]!);
  const ch = mul(h, L[0]!, zh, zl);
  const cl = L[0]!;
  const ah = SIN_H[j]!;
  const al = SIN_L[j]!;
  const i = (j + 64) & 255;
  const p = mul(ah, al, ch, cl);
  const pl = L[0]!;
  const q = mul(SIN_H[i]!, SIN_L[i]!, sh, sl);
  const t = add(p, pl, q, L[0]!);
  return add(ah, al, t, L[0]!);
}

function sinSlow(x: number, quarterTurns: number): number {
  slow.count++;
  for (let F = F0; ; F *= 2) {
    const { R, n } = bigReduce(x, F);
    const { s, c } = bigSinCos(R, F);
    const q = (n + quarterTurns) & 3;
    const N = q & 1 ? c : s;
    const v = settle(q & 2 ? -N : N, F, 0);
    if (v === v) return v;
  }
}

function sinTurned(x: number, quarterTurns: number): number {
  if (!(Math.abs(x) < 25000)) {
    return Math.abs(x) < Infinity ? sinSlow(x, quarterTurns) : NaN;
  }
  const h = sinPair(x, quarterTurns);
  const l = L[0]!;
  const e = h * TWO_M92;
  const v = h + (l + e);
  return v === h + (l - e) ? v : sinSlow(x, quarterTurns);
}

export const sin = (x: number): number => (Math.abs(x) < TWO_M27 ? x : sinTurned(x, 0));
export const cos = (x: number): number => (Math.abs(x) < TWO_M27 ? 1 : sinTurned(x, 1));

// ── hypot ───────────────────────────────────────────────────────────────────────────────────

function bigSqrt(n: bigint): bigint {
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

function hypotSlow(a: number, b: number): number {
  slow.count++;
  const A = decompose(a);
  const B = decompose(b);
  const e = Math.min(A.e, B.e);
  const n = shift(A.m, A.e - e) ** 2n + shift(B.m, B.e - e) ** 2n;
  // 64 extra bits of root; the last bit records whether anything is left over.
  const N = n << 128n;
  const r = bigSqrt(N);
  return toDouble((r << 1n) | (r * r === N ? 0n : 1n), e - 65);
}

export function hypot(x: number, y: number): number {
  let a = Math.abs(x);
  let b = Math.abs(y);
  if (a === Infinity || b === Infinity) return Infinity;
  if (a !== a || b !== b) return NaN;
  if (a < b) {
    const t = a;
    a = b;
    b = t;
  }
  if (b === 0) return a;
  // Outside this range the squares, or their error terms, could overflow or underflow.
  if (a > TWO_500 || b < TWO_M400) return hypotSlow(a, b);
  const p = twoProd(a, a);
  const pl = L[0]!;
  const q = twoProd(b, b);
  const s = add(p, pl, q, L[0]!);
  const sl = L[0]!;
  const r = Math.sqrt(s);
  const r2 = twoProd(r, r);
  const l = (s - r2 - L[0]! + sl) / (2 * r);
  const e = r * TWO_M98;
  const v = r + (l + e);
  return v === r + (l - e) ? v : hypotSlow(a, b);
}

/** The double-double fast paths, for measuring their error against their bounds. */
export const pairs = {
  exp: (x: number): [number, number, number] => {
    const h = expPair(x, 0);
    return [h, L[0]!, expK];
  },
  log: (x: number): [number, number, number] => {
    const h = logPair(x, 0);
    return [h, L[0]!, 0];
  },
  sin: (x: number): [number, number, number] => {
    const h = sinPair(x, 0);
    return [h, L[0]!, 0];
  },
  cos: (x: number): [number, number, number] => {
    const h = sinPair(x, 1);
    return [h, L[0]!, 0];
  },
};
export const slowPaths = { expSlow, expm1Slow, logSlow, powSlow, sinSlow, hypotSlow };
