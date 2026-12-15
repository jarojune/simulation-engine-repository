/** Phase 4, step 0 spike: powers of two from their bits, since `2 ** k` is itself only
 * "implementation-approximated" in ECMAScript. */

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
f64[0] = 1;
/** Index of a double's high word in a Uint32Array: 1 on a little-endian machine. */
export const HI = u32[1] === 0x3ff00000 ? 1 : 0;

/** 2^k for −1022 ≤ k ≤ 1023. */
export function pow2(k: number): number {
  u32[HI] = (k + 1023) << 20;
  u32[1 - HI] = 0;
  return f64[0]!;
}
