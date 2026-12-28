/**
 * Elementary functions that give the same bits in every JavaScript engine (P4-D1).
 *
 * ECMAScript leaves `Math.exp`, `Math.sin`, `Math.pow` and their kin "implementation-
 * approximated", and the last bit does differ between V8 in Chromium and V8 in Node. These
 * use only `+ − × ÷`, `Math.sqrt` and integer operations on a double's bits, all of which
 * ECMAScript defines exactly, so a run gives the same numbers wherever it runs. Package and
 * engine sources use them in place of `Math`'s and of `**` (but for `** 2`); a lint rule
 * checks it:
 *
 *   import { exact } from '@simengr/kernel';
 *   exact.exp(-E / kT);
 *
 * A port of fdlibm (Sun Microsystems, 1993: e_exp, e_log, e_log10, e_pow, s_expm1, s_log1p,
 * k_sin, k_cos, k_tan, e_rem_pio2, s_atan, e_atan2, e_acos, e_sinh, e_cosh, s_tanh, s_asinh,
 * e_atanh), with FreeBSD's cbrt and musl's hypot. Two parts are not fdlibm's: hypot squares
 * exactly by Dekker's method, and angles beyond 823,549 rad are reduced by π/2 with integers.
 * Results are within 1 ulp of the exact value for exp, expm1, log, log1p, pow, sin, cos, tan,
 * acos, atan, cbrt and hypot, within 2 ulp for log10, atan2, sinh, cosh, asinh and atanh, and
 * within 2.5 ulp for tanh. Special values (NaN, ±0, ±∞, out of domain) are `Math`'s.
 *
 * exp, expm1, log, log1p, pow, sin, cos and tan allocate nothing, so a step may call them
 * (but for angles beyond 823,549 rad); each of the others may allocate a number or two. V8
 * boxes a number passed to or returned from a function it does not inline. So each function
 * here is a pair: `log`, short enough to inline anywhere, passes its numbers through an array
 * to `logCore`. That holds only while the core is over 460 bytes of bytecode, V8's limit for
 * inlining: a shorter one is inlined into `log`, which is then itself too long for its callers.
 *
 * The constants and the order of operations come from fdlibm, whose notice is:
 *   Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved. Developed at SunPro, a
 *   Sun Microsystems, Inc. business. Permission to use, copy, modify, and distribute this
 *   software is freely granted, provided that this notice is preserved.
 */

/* eslint-disable no-loss-of-precision */

/** A function's arguments, then its result. */
const io = new Float64Array(2);
/** Hand back a result early. V8 does not always inline this, so a core's last line writes `io`. */
function put(result: number): void {
  io[0] = result;
}

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
const i32 = new Int32Array(f64.buffer);
f64[0] = 1;
/** Index of a double's high word in `u32`: 1 on a little-endian machine. */
const HI = u32[1] === 0x3ff00000 ? 1 : 0;
const LO = 1 - HI;

/** 2^k for −1022 ≤ k ≤ 1023, from its bits: `2 ** k` is itself only approximated. */
function pow2(k: number): number {
  u32[HI] = (k + 1023) << 20;
  u32[LO] = 0;
  return f64[0]!;
}

const TWO_M1000 = pow2(-1000);
const TWO_M700 = pow2(-700);
const TWO_M450 = pow2(-450);
const TWO_M256 = pow2(-256);
const TWO_M64 = pow2(-64);
const TWO_M27 = pow2(-27);
const TWO_M28 = pow2(-28);
const TWO_28 = pow2(28);
const TWO_33 = pow2(33);
const TWO_53 = pow2(53);
const TWO_54 = pow2(54);
const TWO_66 = pow2(66);
const TWO_510 = pow2(510);
const TWO_700 = pow2(700);

/**
 * The high word, signed. V8 inlines a function of up to 27 bytes of bytecode whatever its
 * caller holds, and this is 26: `u32[HI]! | 0` would take it to 29, and box x at some calls.
 */
function high(x: number): number {
  f64[0] = x;
  return i32[HI]!;
}
function withHigh(x: number, h: number): number {
  f64[0] = x;
  u32[HI] = h;
  return f64[0]!;
}
/** x with its low 32 bits cleared. */
function trunc32(x: number): number {
  f64[0] = x;
  u32[LO] = 0;
  return f64[0]!;
}
/** `POW2[k + 1022]` is 2^k, for −1022 ≤ k ≤ 1023: a load, where a call might box its result. */
const POW2 = Float64Array.from({ length: 2046 }, (_, i) => pow2(i - 1022));
/** y·2^k for any k that arises here, rounded once, into `io`. */
function putScaled(k: number): void {
  if (k > 1023) io[0] = io[0]! * 2 * POW2[k + 1021]!;
  else if (k >= -1021) io[0] = io[0]! * POW2[k + 1022]!;
  else io[0] = io[0]! * POW2[k + 2022]! * TWO_M1000;
}

const ln2Hi = 6.9314718036912381649e-1;
const ln2Lo = 1.90821492927058770002e-10;
const invLn2 = 1.442695040888963387;
const P1 = 1.66666666666666019037e-1;
const P2 = -2.77777777770155933842e-3;
const P3 = 6.61375632143793436117e-5;
const P4 = -1.6533902205465251539e-6;
const P5 = 4.13813679705723846039e-8;

const Q1 = -3.33333333333331316428e-2;
const Q2 = 1.58730158725481460165e-3;
const Q3 = -7.93650757867487942473e-5;
const Q4 = 4.00821782732936239552e-6;
const Q5 = -2.01099218183624371326e-7;

/** e^x, or e^x − 1. One function for both, so that it is too long to inline (see above). */
function expCore(minusOne: boolean): void {
  if (!minusOne) {
    let x = io[0]!;
    const h = high(x);
    const hx = h & 0x7fffffff;
    if (hx >= 0x40862e42) {
      if (x !== x) return put(NaN);
      if (x > 7.09782712893383973096e2) return put(Infinity);
      if (x < -7.4513321910194110842e2) return put(0);
    }
    let k = 0;
    let hi = 0;
    let lo = 0;
    if (hx > 0x3fd62e42) {
      if (hx < 0x3ff0a2b2) k = h < 0 ? -1 : 1;
      else k = (invLn2 * x + (h < 0 ? -0.5 : 0.5)) | 0;
      hi = x - k * ln2Hi;
      lo = k * ln2Lo;
      x = hi - lo;
    } else if (hx < 0x3e300000) return put(1 + x);
    const t = x * x;
    const c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
    if (k === 0) return put(1 - ((x * c) / (c - 2) - x));
    io[0] = 1 - (lo - (x * c) / (2 - c) - hi);
    putScaled(k);
    return;
  }
  let x = io[0]!;
  const h = high(x);
  const hx = h & 0x7fffffff;
  if (hx >= 0x4043687a) {
    if (x !== x) return put(NaN);
    if (x > 7.09782712893383973096e2) return put(Infinity);
    if (h < 0) return put(-1);
  }
  let k = 0;
  let c = 0;
  if (hx > 0x3fd62e42) {
    if (hx < 0x3ff0a2b2) k = h < 0 ? -1 : 1;
    else k = (invLn2 * x + (h < 0 ? -0.5 : 0.5)) | 0;
    const hi = x - k * ln2Hi;
    const lo = k * ln2Lo;
    x = hi - lo;
    c = hi - x - lo;
  } else if (hx < 0x3c900000) return put(x);
  const hfx = 0.5 * x;
  const hxs = x * hfx;
  const r1 = 1 + hxs * (Q1 + hxs * (Q2 + hxs * (Q3 + hxs * (Q4 + hxs * Q5))));
  let t = 3 - r1 * hfx;
  let e = hxs * ((r1 - t) / (6 - x * t));
  if (k === 0) return put(x - (x * e - hxs));
  e = x * (e - c) - c;
  e -= hxs;
  if (k === -1) return put(0.5 * (x - e) - 0.5);
  if (k === 1) return put(x < -0.25 ? -2 * (e - (x + 0.5)) : 1 + 2 * (x - e));
  if (k <= -2 || k > 56) {
    io[0] = 1 - (e - x);
    putScaled(k);
    io[0] = io[0]! - 1;
    return;
  }
  if (k < 20) {
    t = 1 - POW2[1022 - k]!;
    return put((t - (e - x)) * POW2[k + 1022]!);
  }
  t = POW2[1022 - k]!;
  io[0] = (x - (e + t) + 1) * POW2[k + 1022]!;
}

export function exp(x: number): number {
  io[0] = x;
  expCore(false);
  return io[0]!;
}

export function expm1(x: number): number {
  io[0] = x;
  expCore(true);
  return io[0]!;
}

const Lg1 = 6.66666666666673513e-1;
const Lg2 = 3.999999999940941908e-1;
const Lg3 = 2.857142874366239149e-1;
const Lg4 = 2.222219843214978396e-1;
const Lg5 = 1.818357216161805012e-1;
const Lg6 = 1.531383769920937332e-1;
const Lg7 = 1.479819860511658591e-1;

function logCore(): void {
  let x = io[0]!;
  let hx = high(x);
  let k = 0;
  if (hx < 0x00100000) {
    if (x === 0) return put(-Infinity);
    if (hx < 0) return put(NaN);
    k = -54;
    x *= TWO_54;
    hx = high(x);
  }
  if (hx >= 0x7ff00000) return put(x);
  k += (hx >> 20) - 1023;
  hx &= 0x000fffff;
  const i = (hx + 0x95f64) & 0x100000;
  x = withHigh(x, hx | (i ^ 0x3ff00000));
  k += i >> 20;
  const f = x - 1;
  if ((0x000fffff & (2 + hx)) < 3) {
    if (f === 0) return put(k === 0 ? 0 : k * ln2Hi + k * ln2Lo);
    const R = f * f * (0.5 - 0.33333333333333333 * f);
    return put(k === 0 ? f - R : k * ln2Hi - (R - k * ln2Lo - f));
  }
  const s = f / (2 + f);
  const z = s * s;
  const w = z * z;
  const t1 = w * (Lg2 + w * (Lg4 + w * Lg6));
  const t2 = z * (Lg1 + w * (Lg3 + w * (Lg5 + w * Lg7)));
  const R = t2 + t1;
  if (((hx - 0x6147a) | (0x6b851 - hx)) > 0) {
    const hfsq = 0.5 * f * f;
    if (k === 0) return put(f - (hfsq - s * (hfsq + R)));
    return put(k * ln2Hi - (hfsq - (s * (hfsq + R) + k * ln2Lo) - f));
  }
  if (k === 0) return put(f - s * (f - R));
  io[0] = k * ln2Hi - (s * (f - R) - k * ln2Lo - f);
}

export function log(x: number): number {
  io[0] = x;
  logCore();
  return io[0]!;
}

function log1pCore(): void {
  const x = io[0]!;
  const hx = high(x);
  const ax = hx & 0x7fffffff;
  let k = 1;
  let f = 0;
  let hu = 1;
  let c = 0;
  if (hx < 0x3fda827a) {
    if (ax >= 0x3ff00000) return put(x === -1 ? -Infinity : NaN);
    if (ax < 0x3e200000) return put(ax < 0x3c900000 ? x : x - x * x * 0.5);
    if (hx > 0 || hx <= (0xbfd2bec4 | 0)) {
      k = 0;
      f = x;
    }
  }
  if (hx >= 0x7ff00000) return put(x);
  if (k !== 0) {
    let u: number;
    if (hx < 0x43400000) {
      u = 1 + x;
      hu = high(u);
      k = (hu >> 20) - 1023;
      c = (k > 0 ? 1 - (u - x) : x - (u - 1)) / u;
    } else {
      u = x;
      hu = high(u);
      k = (hu >> 20) - 1023;
    }
    hu &= 0x000fffff;
    if (hu < 0x6a09e) u = withHigh(u, hu | 0x3ff00000);
    else {
      k += 1;
      u = withHigh(u, hu | 0x3fe00000);
      hu = (0x00100000 - hu) >> 2;
    }
    f = u - 1;
  }
  const hfsq = 0.5 * f * f;
  if (hu === 0) {
    if (f === 0) return put(k === 0 ? 0 : k * ln2Hi + (c + k * ln2Lo));
    const R = hfsq * (1 - 0.66666666666666666 * f);
    return put(k === 0 ? f - R : k * ln2Hi - (R - (k * ln2Lo + c) - f));
  }
  const s = f / (2 + f);
  const z = s * s;
  const R = z * (Lg1 + z * (Lg2 + z * (Lg3 + z * (Lg4 + z * (Lg5 + z * (Lg6 + z * Lg7))))));
  if (k === 0) return put(f - (hfsq - s * (hfsq + R)));
  io[0] = k * ln2Hi - (hfsq - (s * (hfsq + R) + (k * ln2Lo + c)) - f);
}

export function log1p(x: number): number {
  io[0] = x;
  log1pCore();
  return io[0]!;
}

const dpH = 5.84962487220764160156e-1;
const dpL = 1.35003920212974897128e-8;
const L1 = 5.99999999999994648725e-1;
const L2 = 4.28571428578550184252e-1;
const L3 = 3.33333329818377432918e-1;
const L4 = 2.72728123808534006489e-1;
const L5 = 2.30660745775561754067e-1;
const L6 = 2.06975017800338417784e-1;
const lg2 = 6.93147180559945286227e-1;
const lg2H = 6.93147182464599609375e-1;
const lg2L = -1.90465429995776804525e-9;
const ovt = 8.0085662595372944372e-17;
const cp = 9.61796693925975554329e-1;
const cpH = 9.61796700954437255859e-1;
const cpL = -7.02846165095275826516e-9;
const ivln2H = 1.44269502162933349609;
const ivln2L = 1.92596299112661746887e-8;

/**
 * What the parts of `pow` pass each other, since a boxed number is what they must avoid: the
 * base ax > 0, then log₂ ax as a leading part of 21 bits or so and the rest, then the exponent
 * y and the result's sign.
 */
const parts = new Float64Array(5);

/** log₂ ax for ax within 2^-20 of 1, by its series. */
function log2Near1(): void {
  const ax = parts[0]!;
  const t = ax - 1;
  const w = t * t * (0.5 - t * (0.3333333333333333333333 - t * 0.25));
  const u = ivln2H * t;
  const v = t * ivln2L - w * invLn2;
  const t1 = trunc32(u + v);
  parts[1] = t1;
  parts[2] = v - (t1 - u);
}

/** log₂ ax, for any finite ax. */
function log2Parts(): void {
  const ax = parts[0]!;
  let ix = high(ax);
  let n = 0;
  let a = ax;
  if (ix < 0x00100000) {
    a *= TWO_53;
    n -= 53;
    ix = high(a);
  }
  n += (ix >> 20) - 0x3ff;
  const j = ix & 0x000fffff;
  ix = j | 0x3ff00000;
  let k = 0;
  if (j <= 0x3988e) k = 0;
  else if (j < 0xbb67a) k = 1;
  else {
    n += 1;
    ix -= 0x00100000;
  }
  a = withHigh(a, ix);
  const bp = k === 0 ? 1 : 1.5;
  const u = a - bp;
  const v = 1 / (a + bp);
  const ss = u * v;
  const sH = trunc32(ss);
  let tH = withHigh(0, ((ix >> 1) | 0x20000000) + 0x00080000 + (k << 18));
  let tL = a - (tH - bp);
  const sL = v * (u - sH * tH - sH * tL);
  let s2 = ss * ss;
  let r = s2 * s2 * (L1 + s2 * (L2 + s2 * (L3 + s2 * (L4 + s2 * (L5 + s2 * L6)))));
  r += sL * (sH + ss);
  s2 = sH * sH;
  tH = trunc32(3 + s2 + r);
  tL = r - (tH - 3 - s2);
  const uu = sH * tH;
  const vv = sL * tH + tL * ss;
  const pH = trunc32(uu + vv);
  const pL = vv - (pH - uu);
  const zH = cpH * pH;
  const zL = cpL * pH + pL * cp + (k === 0 ? 0 : dpL);
  const t = n;
  const dh = k === 0 ? 0 : dpH;
  const t1 = trunc32(zH + zL + dh + t);
  parts[1] = t1;
  parts[2] = zL - (t1 - t - dh - zH);
}

/** The result: s·2^(y·log₂ ax), for the sign s. */
function exp2Parts(): void {
  const y = parts[3]!;
  const s = parts[4]!;
  const t1 = parts[1]!;
  const t2 = parts[2]!;
  const y1 = trunc32(y);
  const pL = (y - y1) * t1 + y * t2;
  let pH = y1 * t1;
  const z = pL + pH;
  f64[0] = z;
  const jz = u32[HI]! | 0;
  const iz = u32[LO]! | 0;
  if (jz >= 0x40900000) {
    if (((jz - 0x40900000) | iz) !== 0) return put(s * Infinity);
    if (pL + ovt > z - pH) return put(s * Infinity);
  } else if ((jz & 0x7fffffff) >= 0x4090cc00) {
    if (((jz - (0xc090cc00 | 0)) | iz) !== 0) return put(s * 0);
    if (pL <= z - pH) return put(s * 0);
  }
  let n = 0;
  const i = jz & 0x7fffffff;
  if (i > 0x3fe00000) {
    n = Math.floor(z + 0.5);
    pH -= n;
  }
  const t = trunc32(pL + pH);
  const u = t * lg2H;
  const v = (pL - (t - pH)) * lg2 + t * lg2L;
  const zz = u + v;
  const w = v - (zz - u);
  const q = zz * zz;
  const c = zz - q * (P1 + q * (P2 + q * (P3 + q * (P4 + q * P5))));
  const r = (zz * c) / (c - 2) - (w + zz * w);
  io[0] = 1 - (r - zz);
  putScaled(n);
  io[0] = s * io[0]!;
}

function powCore(): void {
  const x = io[0]!;
  const y = io[1]!;
  if (y === 0) return put(1);
  if (x !== x || y !== y) return put(NaN);
  // Exactly rounded by IEEE 754 itself.
  if (y === 1) return put(x);
  if (y === 2) return put(x * x);
  if (y === -1) return put(1 / x);
  const ax = Math.abs(x);
  if (y === Infinity || y === -Infinity) {
    if (ax === 1) return put(NaN);
    return put(ax > 1 === y > 0 ? Infinity : 0);
  }
  if (y === 0.5 && x >= 0) return put(Math.sqrt(x + 0));
  const yInt = Math.floor(y) === y;
  const yOdd = yInt && Math.abs(y) < TWO_53 && Math.abs(y) % 2 === 1;
  if (ax === 0 || ax === Infinity || ax === 1) {
    const z = y < 0 ? 1 / ax : ax;
    if (x < 0 && !yInt && ax === 1) return put(NaN);
    return put((x < 0 || Object.is(x, -0)) && yOdd ? -z : z);
  }
  if (x < 0 && !yInt) return put(NaN);
  const s = x < 0 && yOdd ? -1 : 1;
  parts[0] = ax;
  parts[3] = y;
  parts[4] = s;
  const iy = high(y) & 0x7fffffff;
  if (iy > 0x41e00000) {
    // |y| > 2^31: the result overflows or underflows unless x is very near 1.
    if (iy > 0x43f00000) {
      if (high(ax) <= 0x3fefffff) return put(y < 0 ? Infinity : 0);
      return put(y > 0 ? Infinity : 0);
    }
    if (high(ax) < 0x3fefffff) return put(y < 0 ? s * Infinity : s * 0);
    if (high(ax) > 0x3ff00000) return put(y > 0 ? s * Infinity : s * 0);
    log2Near1();
  } else log2Parts();
  exp2Parts();
}

/** `Math.pow`, with ECMAScript's special cases (pow(±1, ±∞) and pow(1, NaN) are NaN). */
export function pow(x: number, y: number): number {
  io[0] = x;
  io[1] = y;
  powCore();
  return io[0]!;
}

const S1 = -1.66666666666666324348e-1;
const S2 = 8.33333333332248946124e-3;
const S3 = -1.98412698298579493134e-4;
const S4 = 2.75573137070700676789e-6;
const S5 = -2.50507602534068634195e-8;
const S6 = 1.58969099521155010221e-10;
const C1 = 4.16666666666666019037e-2;
const C2 = -1.38888888888741095749e-3;
const C3 = 2.48015872894767294178e-5;
const C4 = -2.75573143513906633035e-7;
const C5 = 2.0875723212981748279e-9;
const C6 = -1.13596475577881948265e-11;

/** The reduced argument, y0 + y1, as `trigCore` and `kTan` share it. */
const red = new Float64Array(2);

const invPio2 = 6.36619772367581382433e-1;
const pio2_1 = 1.57079632673412561417;
const pio2_1t = 6.07710050650619224932e-11;
const pio2_2 = 6.0771005063039659766e-11;
const pio2_2t = 2.02226624879595063154e-21;
const pio2_3 = 2.0222662487111664558e-21;
const pio2_3t = 8.47842766036889956997e-32;
/** Fraction bits of π below: enough to reduce the largest double by multiples of π/2. */
const PI_BITS = 1400n;
let halfPi: bigint | undefined;

/** π/2 with PI_BITS fraction bits, by Machin's formula: π = 16 atan(1/5) − 4 atan(1/239). */
function bigHalfPi(): bigint {
  const guard = 32n;
  const atanInverse = (n: bigint): bigint => {
    let p = (1n << (PI_BITS + guard)) / n;
    let s = p;
    for (let k = 3n; p !== 0n; k += 2n) {
      p /= n * n;
      s += k % 4n === 1n ? p / k : -(p / k);
    }
    return s;
  };
  return (8n * atanInverse(5n) - 2n * atanInverse(239n)) >> guard;
}

/**
 * Reduce x by multiples of π/2 into `red`, and return the multiple, mod 4, for |x| > 823,549:
 * integer arithmetic, where fdlibm has its Payne–Hanek step.
 */
function remHuge(x: number): number {
  const half = (halfPi ??= bigHalfPi());
  // Below 2^53, x is a whole multiple of 2^-33.
  const X = Math.abs(x) < TWO_53 ? BigInt(x * TWO_33) << (PI_BITS - 33n) : BigInt(x) << PI_BITS;
  // The nearest multiple of π/2: floor(X / half + 1/2), BigInt division truncating towards 0.
  const twice = 2n * X + half;
  let n = twice / (2n * half);
  if (twice < 0n && n * 2n * half !== twice) n -= 1n;
  const r = (X - n * half) >> (PI_BITS - 256n);
  const y0 = Number(r); // rounded to nearest, by definition
  red[0] = y0 * TWO_M256;
  red[1] = Number(r - BigInt(y0)) * TWO_M256;
  return Number(((n % 4n) + 4n) % 4n);
}

const SIN = 0;
const COS = 1;
const TAN = 2;

/**
 * sin, cos or tan of `io[0]`: the argument less a multiple q of π/2, then fdlibm's kernel for
 * the quadrant. One function, so that it is too long to inline (see above).
 */
function trigCore(kind: typeof SIN | typeof COS | typeof TAN): void {
  const x = io[0]!;
  const ax = Math.abs(x);
  let q = 0;
  if (ax < 0.7853981633974483) {
    if (ax < (kind === TAN ? TWO_M28 : TWO_M27)) return put(kind === COS ? 1 : x);
    red[0] = x;
    red[1] = 0;
  } else {
    if (!(ax < Infinity)) return put(NaN);
    if (ax > 823549) q = remHuge(x);
    else {
      const n = Math.floor(x * invPio2 + 0.5);
      let r = x - n * pio2_1;
      let w = n * pio2_1t;
      let y0 = r - w;
      const ex = (high(ax) >> 20) & 0x7ff;
      if (ex - ((high(y0) >> 20) & 0x7ff) > 16) {
        let t = r;
        w = n * pio2_2;
        r = t - w;
        w = n * pio2_2t - (t - r - w);
        y0 = r - w;
        if (ex - ((high(y0) >> 20) & 0x7ff) > 49) {
          t = r;
          w = n * pio2_3;
          r = t - w;
          w = n * pio2_3t - (t - r - w);
          y0 = r - w;
        }
      }
      red[0] = y0;
      red[1] = r - y0 - w;
      q = n & 3;
    }
  }
  if (kind === TAN) return kTan((q & 1) === 1);
  if (kind === COS) q += 1;
  const y0 = red[0]!;
  const y1 = red[1]!;
  const z = y0 * y0;
  let result: number;
  if (q & 1) {
    const w = z * z;
    const r = z * (C1 + z * (C2 + z * C3)) + w * w * (C4 + z * (C5 + z * C6));
    const hz = 0.5 * z;
    const t = 1 - hz;
    result = t + (1 - t - hz + (z * r - y0 * y1));
  } else {
    const v = z * y0;
    const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
    result = y0 - (z * (0.5 * y1 - v * r) - y1 - v * S1);
  }
  io[0] = q & 2 ? -result : result;
}

export function sin(x: number): number {
  io[0] = x;
  trigCore(SIN);
  return io[0]!;
}

export function cos(x: number): number {
  io[0] = x;
  trigCore(COS);
  return io[0]!;
}

function hypotCore(): void {
  const x = io[0]!;
  const y = io[1]!;
  let a = Math.abs(x);
  let b = Math.abs(y);
  if (a === Infinity || b === Infinity) return put(Infinity);
  if (a !== a || b !== b) return put(NaN);
  if (a < b) {
    const t = a;
    a = b;
    b = t;
  }
  if (b === 0) return put(a);
  if (b < a * TWO_M64) return put(a + b);
  let z = 1;
  if (a > TWO_510) {
    z = TWO_700;
    a *= TWO_M700;
    b *= TWO_M700;
  } else if (b < TWO_M450) {
    z = TWO_M700;
    a *= TWO_700;
    b *= TWO_700;
  }
  let c = a * 134217729;
  let h = c - (c - a);
  let l = a - h;
  const hx = a * a;
  const lx = h * h - hx + 2 * h * l + l * l;
  c = b * 134217729;
  h = c - (c - b);
  l = b - h;
  const hy = b * b;
  const ly = h * h - hy + 2 * h * l + l * l;
  io[0] = z * Math.sqrt(ly + lx + hy + hx);
}

/** √(x² + y²), without overflow on the way. */
export function hypot(x: number, y: number): number {
  io[0] = x;
  io[1] = y;
  hypotCore();
  return io[0]!;
}

const T0 = 3.33333333333334091986e-1;
const T1 = 1.33333333333201242699e-1;
const T2 = 5.39682539762260521377e-2;
const T3 = 2.18694882948595424599e-2;
const T4 = 8.86323982359930005737e-3;
const T5 = 3.59207910759131235356e-3;
const T6 = 1.45620945432529025516e-3;
const T7 = 5.88041240820264096874e-4;
const T8 = 2.46463134818469906812e-4;
const T9 = 7.817944429395570923e-5;
const T10 = 7.14072491382608190305e-5;
const T11 = -1.85586374855275456654e-5;
const T12 = 2.59073051863633712884e-5;
const pio4 = 7.85398163397448278999e-1;
const pio4Lo = 3.06161699786838301793e-17;

/** tan(y0 + y1) for |y0| ≤ π/4, or −1/tan(y0 + y1) when `inverse`. */
function kTan(inverse: boolean): void {
  let x = red[0]!;
  let y = red[1]!;
  const big = Math.abs(x) >= 0.6743354797363281;
  const negative = x < 0;
  if (big) {
    if (negative) {
      x = -x;
      y = -y;
    }
    x = pio4 - x + (pio4Lo - y);
    y = 0;
  }
  const z = x * x;
  let w = z * z;
  let r = T1 + w * (T3 + w * (T5 + w * (T7 + w * (T9 + w * T11))));
  const v = z * (T2 + w * (T4 + w * (T6 + w * (T8 + w * (T10 + w * T12)))));
  const s = z * x;
  r = y + z * (s * (r + v) + y);
  r += T0 * s;
  w = x + r;
  if (big) {
    const one = inverse ? -1 : 1;
    const t = one - 2 * (x - ((w * w) / (w + one) - r));
    return put(negative ? -t : t);
  }
  if (!inverse) return put(w);
  // −1/(x + r), to more than a double's precision in the division.
  const wH = trunc32(w);
  const wL = r - (wH - x);
  const a = -1 / w;
  const t = trunc32(a);
  io[0] = t + a * (1 + t * wH + t * wL);
}

export function tan(x: number): number {
  io[0] = x;
  trigCore(TAN);
  return io[0]!;
}

const pio2 = 1.570796326794896558;
const pio2Lo = 6.12323399573676603587e-17;
const pi = 3.141592653589793116;
const piLo = 1.2246467991473531772e-16;
const aT0 = 3.33333333333329318027e-1;
const aT1 = -1.99999999998764832476e-1;
const aT2 = 1.42857142725034663711e-1;
const aT3 = -1.1111110405462355788e-1;
const aT4 = 9.09088713343650656196e-2;
const aT5 = -7.69187620504482999495e-2;
const aT6 = 6.66107313738753120669e-2;
const aT7 = -5.83357013379057348645e-2;
const aT8 = 4.97687799461593236017e-2;
const aT9 = -3.6531572744216915527e-2;
const aT10 = 1.62858201153657823623e-2;

function atanCore(): void {
  const x = io[0]!;
  let a = Math.abs(x);
  if (a !== a) return put(NaN);
  if (a >= TWO_66) return put(x < 0 ? -pio2 - pio2Lo : pio2 + pio2Lo);
  if (a < TWO_M27) return put(x);
  // atan(|x|) = hi + lo + atan(a), with a small.
  let hi = 0;
  let lo = 0;
  if (a >= 0.4375) {
    if (a < 0.6875) {
      hi = 4.63647609000806093515e-1;
      lo = 2.26987774529616870924e-17;
      a = (2 * a - 1) / (2 + a);
    } else if (a < 1.1875) {
      hi = pio4;
      lo = pio4Lo;
      a = (a - 1) / (a + 1);
    } else if (a < 2.4375) {
      hi = 9.82793723247329054082e-1;
      lo = 1.39033110312309984516e-17;
      a = (a - 1.5) / (1 + 1.5 * a);
    } else {
      hi = pio2;
      lo = pio2Lo;
      a = -1 / a;
    }
  }
  const z = a * a;
  const w = z * z;
  const s1 = z * (aT0 + w * (aT2 + w * (aT4 + w * (aT6 + w * (aT8 + w * aT10)))));
  const s2 = w * (aT1 + w * (aT3 + w * (aT5 + w * (aT7 + w * aT9))));
  const r = hi === 0 ? a - a * (s1 + s2) : hi - (a * (s1 + s2) - lo - a);
  io[0] = x < 0 ? -r : r;
}

export function atan(x: number): number {
  io[0] = x;
  atanCore();
  return io[0]!;
}

function atan2Core(): void {
  const y = io[0]!;
  const x = io[1]!;
  if (x !== x || y !== y) return put(NaN);
  const below = y < 0 || Object.is(y, -0);
  const left = x < 0 || Object.is(x, -0);
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  let z: number;
  if (ay === 0) z = left ? pi : 0;
  else if (ax === 0) z = pio2;
  else if (ax === Infinity) {
    if (ay === Infinity) z = left ? 3 * pio4 : pio4;
    else z = left ? pi : 0;
  } else if (ay === Infinity) z = pio2;
  else {
    const k = (high(ay) - high(ax)) >> 20;
    if (k > 60) z = pio2;
    else {
      z = left && k < -60 ? 0 : atan(ay / ax);
      if (left) z = pi - (z - piLo);
    }
  }
  io[0] = below ? -z : z;
}

export function atan2(y: number, x: number): number {
  io[0] = y;
  io[1] = x;
  atan2Core();
  return io[0]!;
}

const pS0 = 1.66666666666666657415e-1;
const pS1 = -3.25565818622400915405e-1;
const pS2 = 2.01212532134862925881e-1;
const pS3 = -4.00555345006794114027e-2;
const pS4 = 7.91534994289814532176e-4;
const pS5 = 3.4793310759602116757e-5;
const qS1 = -2.40339491173441421878;
const qS2 = 2.02094576023350569471;
const qS3 = -6.8828397160545329303e-1;
const qS4 = 7.70381505559019352791e-2;

/** (asin(√z) − √z) / √z, for 0 ≤ z ≤ 1/4. */
function asinRatio(z: number): number {
  const p = z * (pS0 + z * (pS1 + z * (pS2 + z * (pS3 + z * (pS4 + z * pS5)))));
  return p / (1 + z * (qS1 + z * (qS2 + z * (qS3 + z * qS4))));
}

function acosCore(): void {
  const x = io[0]!;
  const ax = Math.abs(x);
  if (!(ax <= 1)) return put(NaN);
  if (x === 1) return put(0);
  if (x === -1) return put(pi);
  if (ax < 0.5) return put(pio2 - (x - (pio2Lo - x * asinRatio(x * x))));
  if (x < 0) {
    const z = (1 + x) * 0.5;
    const s = Math.sqrt(z);
    return put(pi - 2 * (s + (asinRatio(z) * s - pio2Lo)));
  }
  const z = (1 - x) * 0.5;
  const s = Math.sqrt(z);
  const df = trunc32(s);
  const c = (z - df * df) / (s + df);
  io[0] = 2 * (df + (asinRatio(z) * s + c));
}

export function acos(x: number): number {
  io[0] = x;
  acosCore();
  return io[0]!;
}

/** e^a / 2 for a ≥ 22, without overflowing before the result does. */
function halfExp(a: number): number {
  if (a < 7.09782712893383973096e2) return 0.5 * exp(a);
  const w = exp(0.5 * a);
  return 0.5 * w * w;
}

function sinhCore(): void {
  const x = io[0]!;
  const a = Math.abs(x);
  if (a < TWO_M28 || !(a < Infinity)) return put(x);
  let r: number;
  if (a < 22) {
    const t = expm1(a);
    r = 0.5 * (a < 1 ? 2 * t - (t * t) / (t + 1) : t + t / (t + 1));
  } else r = halfExp(a);
  io[0] = x < 0 ? -r : r;
}

export function sinh(x: number): number {
  io[0] = x;
  sinhCore();
  return io[0]!;
}

function coshCore(): void {
  const x = io[0]!;
  const a = Math.abs(x);
  if (!(a < Infinity)) return put(a);
  if (a < 0.34657359027997264) {
    const t = expm1(a);
    const w = 1 + t;
    return put(1 + (t * t) / (w + w));
  }
  if (a < 22) {
    const t = exp(a);
    return put(0.5 * t + 0.5 / t);
  }
  io[0] = halfExp(a);
}

export function cosh(x: number): number {
  io[0] = x;
  coshCore();
  return io[0]!;
}

function tanhCore(): void {
  const x = io[0]!;
  const a = Math.abs(x);
  if (a !== a || a < TWO_M28) return put(x);
  let z = 1;
  if (a < 1) {
    const t = expm1(-2 * a);
    z = -t / (t + 2);
  } else if (a < 22) z = 1 - 2 / (expm1(2 * a) + 2);
  io[0] = x < 0 ? -z : z;
}

export function tanh(x: number): number {
  io[0] = x;
  tanhCore();
  return io[0]!;
}

function asinhCore(): void {
  const x = io[0]!;
  const a = Math.abs(x);
  if (a < TWO_M28 || !(a < Infinity)) return put(x);
  let w: number;
  if (a > TWO_28) w = log(a) + lg2;
  else if (a > 2) w = log(2 * a + 1 / (Math.sqrt(a * a + 1) + a));
  else {
    const t = a * a;
    w = log1p(a + t / (1 + Math.sqrt(1 + t)));
  }
  io[0] = x < 0 ? -w : w;
}

export function asinh(x: number): number {
  io[0] = x;
  asinhCore();
  return io[0]!;
}

function atanhCore(): void {
  const x = io[0]!;
  const a = Math.abs(x);
  if (!(a <= 1)) return put(NaN);
  if (a < TWO_M28) return put(x);
  const t = a + a;
  const w = 0.5 * log1p(a < 0.5 ? t + (t * a) / (1 - a) : t / (1 - a));
  io[0] = x < 0 ? -w : w;
}

export function atanh(x: number): number {
  io[0] = x;
  atanhCore();
  return io[0]!;
}

function log10Core(): void {
  let x = io[0]!;
  if (!(x > 0) || x === Infinity) return put(log(x));
  let k = 0;
  let h = high(x);
  if (h < 0x00100000) {
    k = -54;
    x *= TWO_54;
    h = high(x);
  }
  k += (h >> 20) - 1023;
  const below = k < 0 ? 1 : 0;
  const m = withHigh(x, (h & 0x000fffff) | ((0x3ff - below) << 20));
  const y = k + below;
  io[0] =
    y * 3.69423907715893078616e-13 +
    4.34294481903251816668e-1 * log(m) +
    y * 3.01029995663611771306e-1;
}

/** Base 10, and exactly n for x = 10^n, 0 ≤ n ≤ 22. */
export function log10(x: number): number {
  io[0] = x;
  log10Core();
  return io[0]!;
}

function cbrtCore(): void {
  const x = io[0]!;
  const a = Math.abs(x);
  if (a === 0 || !(a < Infinity)) return put(x);
  // Five bits, from a third of the exponent; then 23 bits; then one Newton step to 53.
  let h = high(a);
  if (h < 0x00100000) h = ((high(a * TWO_54) / 3) | 0) + 696219795;
  else h = ((h / 3) | 0) + 715094163;
  let t = withHigh(0, h);
  let r = t * t * (t / a);
  t *=
    1.87595182427177009643 +
    r * (-1.88497979543377169875 + r * 1.62142972010535446614) +
    r * r * r * (-0.758397934778766047437 + r * 0.145996192886612446982);
  // Round t to 23 bits, so that t·t below is exact.
  f64[0] = t;
  const up = u32[LO]! + 0x80000000;
  u32[LO] = up & 0xc0000000;
  if (up > 0xffffffff) u32[HI] = u32[HI]! + 1;
  t = f64[0]!;
  r = a / (t * t);
  t += t * ((r - t) / (t + t + r));
  io[0] = x < 0 ? -t : t;
}

/** The real cube root, of either sign. */
export function cbrt(x: number): number {
  io[0] = x;
  cbrtCore();
  return io[0]!;
}
