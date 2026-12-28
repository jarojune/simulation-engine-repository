/**
 * Phase 4, step 0 spike: candidate A for exact maths (docs/phase-4-plan.md, P4-D1). A port of
 * the classic fdlibm algorithms (Sun Microsystems, 1993: e_exp, e_log, e_pow, s_expm1, s_log1p,
 * k_sin, k_cos, e_rem_pio2, e_hypot) to TypeScript. It uses only `+ − × ÷`, `Math.sqrt` and
 * integer operations on a double's bits, all of which ECMAScript defines exactly, so every
 * JavaScript engine must return the same bits. Accuracy: under 1 ulp, not correctly rounded.
 *
 * The owner chose this candidate, and step 1 moved it into the kernel, with more functions, as
 * packages/kernel/src/numerics/exact.ts. This copy stays as the spike measured it; no package
 * uses it.
 *
 * The constants and the order of operations come from fdlibm, whose notice is:
 *   Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved. Developed at SunPro, a
 *   Sun Microsystems, Inc. business. Permission to use, copy, modify, and distribute this
 *   software is freely granted, provided that this notice is preserved.
 */

/* eslint-disable no-loss-of-precision */

import { reducePio2Big } from './bigfloat.js';
import { HI, pow2 } from './bits.js';

const TWO_M1000 = pow2(-1000);
const TWO_M700 = pow2(-700);
const TWO_M450 = pow2(-450);
const TWO_M64 = pow2(-64);
const TWO_M27 = pow2(-27);
const TWO_53 = pow2(53);
const TWO_54 = pow2(54);
const TWO_510 = pow2(510);
const TWO_700 = pow2(700);

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
const LO = 1 - HI;

function high(x: number): number {
  f64[0] = x;
  return u32[HI]! | 0;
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
/** y·2^k for any k that arises here, rounded once. */
function scale(y: number, k: number): number {
  if (k > 1023) return y * 2 * pow2(k - 1);
  if (k >= -1021) return y * pow2(k);
  return y * pow2(k + 1000) * TWO_M1000;
}

const ln2Hi = 6.9314718036912381649e-1;
const ln2Lo = 1.90821492927058770002e-10;
const invLn2 = 1.442695040888963387;
const P1 = 1.66666666666666019037e-1;
const P2 = -2.77777777770155933842e-3;
const P3 = 6.61375632143793436117e-5;
const P4 = -1.6533902205465251539e-6;
const P5 = 4.13813679705723846039e-8;

export function exp(x: number): number {
  const h = high(x);
  const hx = h & 0x7fffffff;
  if (hx >= 0x40862e42) {
    if (x !== x) return NaN;
    if (x > 7.09782712893383973096e2) return Infinity;
    if (x < -7.4513321910194110842e2) return 0;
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
  } else if (hx < 0x3e300000) return 1 + x;
  const t = x * x;
  const c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  if (k === 0) return 1 - ((x * c) / (c - 2) - x);
  return scale(1 - (lo - (x * c) / (2 - c) - hi), k);
}

const Q1 = -3.33333333333331316428e-2;
const Q2 = 1.58730158725481460165e-3;
const Q3 = -7.93650757867487942473e-5;
const Q4 = 4.00821782732936239552e-6;
const Q5 = -2.01099218183624371326e-7;

export function expm1(x: number): number {
  const h = high(x);
  const hx = h & 0x7fffffff;
  if (hx >= 0x4043687a) {
    if (x !== x) return NaN;
    if (x > 7.09782712893383973096e2) return Infinity;
    if (h < 0) return -1;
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
  } else if (hx < 0x3c900000) return x;
  const hfx = 0.5 * x;
  const hxs = x * hfx;
  const r1 = 1 + hxs * (Q1 + hxs * (Q2 + hxs * (Q3 + hxs * (Q4 + hxs * Q5))));
  let t = 3 - r1 * hfx;
  let e = hxs * ((r1 - t) / (6 - x * t));
  if (k === 0) return x - (x * e - hxs);
  e = x * (e - c) - c;
  e -= hxs;
  if (k === -1) return 0.5 * (x - e) - 0.5;
  if (k === 1) return x < -0.25 ? -2 * (e - (x + 0.5)) : 1 + 2 * (x - e);
  if (k <= -2 || k > 56) return scale(1 - (e - x), k) - 1;
  if (k < 20) {
    t = 1 - pow2(-k);
    return (t - (e - x)) * pow2(k);
  }
  t = pow2(-k);
  return (x - (e + t) + 1) * pow2(k);
}

const Lg1 = 6.66666666666673513e-1;
const Lg2 = 3.999999999940941908e-1;
const Lg3 = 2.857142874366239149e-1;
const Lg4 = 2.222219843214978396e-1;
const Lg5 = 1.818357216161805012e-1;
const Lg6 = 1.531383769920937332e-1;
const Lg7 = 1.479819860511658591e-1;

export function log(x: number): number {
  let hx = high(x);
  let k = 0;
  if (hx < 0x00100000) {
    if (x === 0) return -Infinity;
    if (hx < 0) return NaN;
    k = -54;
    x *= TWO_54;
    hx = high(x);
  }
  if (hx >= 0x7ff00000) return x;
  k += (hx >> 20) - 1023;
  hx &= 0x000fffff;
  const i = (hx + 0x95f64) & 0x100000;
  x = withHigh(x, hx | (i ^ 0x3ff00000));
  k += i >> 20;
  const f = x - 1;
  if ((0x000fffff & (2 + hx)) < 3) {
    if (f === 0) return k === 0 ? 0 : k * ln2Hi + k * ln2Lo;
    const R = f * f * (0.5 - 0.33333333333333333 * f);
    return k === 0 ? f - R : k * ln2Hi - (R - k * ln2Lo - f);
  }
  const s = f / (2 + f);
  const z = s * s;
  const w = z * z;
  const t1 = w * (Lg2 + w * (Lg4 + w * Lg6));
  const t2 = z * (Lg1 + w * (Lg3 + w * (Lg5 + w * Lg7)));
  const R = t2 + t1;
  if (((hx - 0x6147a) | (0x6b851 - hx)) > 0) {
    const hfsq = 0.5 * f * f;
    if (k === 0) return f - (hfsq - s * (hfsq + R));
    return k * ln2Hi - (hfsq - (s * (hfsq + R) + k * ln2Lo) - f);
  }
  if (k === 0) return f - s * (f - R);
  return k * ln2Hi - (s * (f - R) - k * ln2Lo - f);
}

export function log1p(x: number): number {
  const hx = high(x);
  const ax = hx & 0x7fffffff;
  let k = 1;
  let f = 0;
  let hu = 1;
  let c = 0;
  if (hx < 0x3fda827a) {
    if (ax >= 0x3ff00000) return x === -1 ? -Infinity : NaN;
    if (ax < 0x3e200000) return ax < 0x3c900000 ? x : x - x * x * 0.5;
    if (hx > 0 || hx <= (0xbfd2bec4 | 0)) {
      k = 0;
      f = x;
    }
  }
  if (hx >= 0x7ff00000) return x;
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
    if (f === 0) return k === 0 ? 0 : k * ln2Hi + (c + k * ln2Lo);
    const R = hfsq * (1 - 0.66666666666666666 * f);
    return k === 0 ? f - R : k * ln2Hi - (R - (k * ln2Lo + c) - f);
  }
  const s = f / (2 + f);
  const z = s * s;
  const R = z * (Lg1 + z * (Lg2 + z * (Lg3 + z * (Lg4 + z * (Lg5 + z * (Lg6 + z * Lg7))))));
  if (k === 0) return f - (hfsq - s * (hfsq + R));
  return k * ln2Hi - (hfsq - (s * (hfsq + R) + (k * ln2Lo + c)) - f);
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

/** `Math.pow`, with ECMAScript's special cases (pow(±1, ±∞) and pow(1, NaN) are NaN). */
export function pow(x: number, y: number): number {
  if (y === 0) return 1;
  if (x !== x || y !== y) return NaN;
  // Exactly rounded by IEEE 754 itself.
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
  if (ax === 0 || ax === Infinity || ax === 1) {
    const z = y < 0 ? 1 / ax : ax;
    if (x < 0 && !yInt && ax === 1) return NaN;
    return (x < 0 || Object.is(x, -0)) && yOdd ? -z : z;
  }
  if (x < 0 && !yInt) return NaN;
  const s = x < 0 && yOdd ? -1 : 1;
  const iy = high(y) & 0x7fffffff;
  let ix = high(ax);
  let t1: number;
  let t2: number;
  if (iy > 0x41e00000) {
    // |y| > 2^31: the result overflows or underflows unless x is very near 1.
    if (iy > 0x43f00000) {
      if (ix <= 0x3fefffff) return y < 0 ? Infinity : 0;
      return y > 0 ? Infinity : 0;
    }
    if (ix < 0x3fefffff) return y < 0 ? s * Infinity : s * 0;
    if (ix > 0x3ff00000) return y > 0 ? s * Infinity : s * 0;
    const t = ax - 1;
    const w = t * t * (0.5 - t * (0.3333333333333333333333 - t * 0.25));
    const u = ivln2H * t;
    const v = t * ivln2L - w * invLn2;
    t1 = trunc32(u + v);
    t2 = v - (t1 - u);
  } else {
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
    t1 = trunc32(zH + zL + dh + t);
    t2 = zL - (t1 - t - dh - zH);
  }
  const y1 = trunc32(y);
  const pL = (y - y1) * t1 + y * t2;
  let pH = y1 * t1;
  const z = pL + pH;
  f64[0] = z;
  const jz = u32[HI]! | 0;
  const iz = u32[LO]! | 0;
  if (jz >= 0x40900000) {
    if (((jz - 0x40900000) | iz) !== 0) return s * Infinity;
    if (pL + ovt > z - pH) return s * Infinity;
  } else if ((jz & 0x7fffffff) >= 0x4090cc00) {
    if (((jz - (0xc090cc00 | 0)) | iz) !== 0) return s * 0;
    if (pL <= z - pH) return s * 0;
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
  return s * scale(1 - (r - zz), n);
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

function kSin(x: number, y: number): number {
  const z = x * x;
  const v = z * x;
  const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  return x - (z * (0.5 * y - v * r) - y - v * S1);
}
function kCos(x: number, y: number): number {
  const z = x * x;
  const w = z * z;
  const r = z * (C1 + z * (C2 + z * C3)) + w * w * (C4 + z * (C5 + z * C6));
  const hz = 0.5 * z;
  const t = 1 - hz;
  return t + (1 - t - hz + (z * r - x * y));
}

const invPio2 = 6.36619772367581382433e-1;
const pio2_1 = 1.57079632673412561417;
const pio2_1t = 6.07710050650619224932e-11;
const pio2_2 = 6.0771005063039659766e-11;
const pio2_2t = 2.02226624879595063154e-21;
const pio2_3 = 2.0222662487111664558e-21;
const pio2_3t = 8.47842766036889956997e-32;
/** The reduced argument, y0 + y1, written by `rem`. */
const red = new Float64Array(2);

/** Reduce x by multiples of π/2 into `red`; return the multiple, mod 4. */
function rem(x: number): number {
  const ax = Math.abs(x);
  // fdlibm's Payne–Hanek step for huge arguments is replaced by integer arithmetic (BigInt).
  if (ax > 823549) return reducePio2Big(x, red);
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
  return n & 3;
}

export function sin(x: number): number {
  const ax = Math.abs(x);
  if (ax < 0.7853981633974483) return ax < TWO_M27 ? x : kSin(x, 0);
  if (!(ax < Infinity)) return NaN;
  const n = rem(x);
  const v = n & 1 ? kCos(red[0]!, red[1]!) : kSin(red[0]!, red[1]!);
  return n & 2 ? -v : v;
}

export function cos(x: number): number {
  const ax = Math.abs(x);
  if (ax < 0.7853981633974483) return ax < TWO_M27 ? 1 : kCos(x, 0);
  if (!(ax < Infinity)) return NaN;
  const n = rem(x);
  const v = n & 1 ? kSin(red[0]!, red[1]!) : kCos(red[0]!, red[1]!);
  return n === 1 || n === 2 ? -v : v;
}

/** √(x² + y²) with Dekker's exact squares (the method of musl's hypot). */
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
  if (b < a * TWO_M64) return a + b;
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
  return z * Math.sqrt(ly + lx + hy + hx);
}
