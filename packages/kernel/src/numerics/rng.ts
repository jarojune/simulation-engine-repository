/**
 * Seeded pseudo-random numbers: xoshiro128** seeded through splitmix32.
 * Everything stochastic in the project draws from an Rng so that a seed reproduces a run
 * exactly (architecture §7). Math.random is banned in packages/core by lint.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import * as exact from './exact.js';

export interface Rng {
  /** Uniform in [0, 1). */
  next(): number;
  /** Uniform 32-bit unsigned integer. */
  nextUint32(): number;
  /** Uniform in [a, b). */
  uniform(a: number, b: number): number;
  /** Integer in [0, n). */
  int(n: number): number;
  /** Standard normal (mean 0, variance 1). */
  normal(): number;
  /** Exponential with the given rate. */
  exponential(rate?: number): number;
  /** Independent copy with identical future output. */
  clone(): Rng;
  /**
   * Internal state, for serialisation: the generator's four 32-bit words, then, while one is
   * held, the second normal deviate of the last pair `normal()` drew. `rngFromState` reads it
   * back, so a restored generator continues exactly where this one is (P4-D3).
   */
  state(): readonly number[];
}

function splitmix32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x9e3779b9) >>> 0;
    let z = a;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return (z ^ (z >>> 16)) >>> 0;
  };
}

const rotl = (x: number, k: number) => ((x << k) | (x >>> (32 - k))) >>> 0;

class Xoshiro128 implements Rng {
  private s: Uint32Array;
  private spare: number | undefined;

  constructor(state: ArrayLike<number>, spare?: number) {
    this.s = Uint32Array.from(state);
    this.spare = spare;
    if (this.s.every((x) => x === 0)) this.s[0] = 1; // all-zero state is a fixed point
  }

  nextUint32(): number {
    const s = this.s;
    const result = Math.imul(rotl(Math.imul(s[1]!, 5) >>> 0, 7), 9) >>> 0;
    const t = (s[1]! << 9) >>> 0;
    s[2]! ^= s[0]!;
    s[3]! ^= s[1]!;
    s[1]! ^= s[2]!;
    s[0]! ^= s[3]!;
    s[2]! ^= t;
    s[3] = rotl(s[3]!, 11);
    return result;
  }

  next(): number {
    // 53 random bits → double in [0, 1): two steps of nextUint32, the first giving 27 bits and
    // the second 26. Written out over locals, with the state read and written once, so that
    // V8 can inline next() into a hot loop: a double returned from a call it does not inline
    // is boxed, which costs an allocation per draw.
    const s = this.s;
    let s0 = s[0]!,
      s1 = s[1]!,
      s2 = s[2]!,
      s3 = s[3]!;
    let x = Math.imul(s1, 5);
    const hi = Math.imul((x << 7) | (x >>> 25), 9) >>> 5;
    let t = s1 << 9;
    s2 ^= s0;
    s3 ^= s1;
    s1 ^= s2;
    s0 ^= s3;
    s2 ^= t;
    s3 = (s3 << 11) | (s3 >>> 21);
    x = Math.imul(s1, 5);
    const lo = Math.imul((x << 7) | (x >>> 25), 9) >>> 6;
    t = s1 << 9;
    s2 ^= s0;
    s3 ^= s1;
    s1 ^= s2;
    s0 ^= s3;
    s2 ^= t;
    s[0] = s0;
    s[1] = s1;
    s[2] = s2;
    s[3] = (s3 << 11) | (s3 >>> 21);
    return (hi * 67108864 + lo) / 9007199254740992;
  }

  uniform(a: number, b: number): number {
    return a + (b - a) * this.next();
  }

  int(n: number): number {
    return Math.floor(this.next() * n);
  }

  normal(): number {
    if (this.spare !== undefined) {
      const v = this.spare;
      this.spare = undefined;
      return v;
    }
    // Marsaglia polar method
    let u: number, v: number, s: number;
    do {
      u = 2 * this.next() - 1;
      v = 2 * this.next() - 1;
      s = u * u + v * v;
    } while (s >= 1 || s === 0);
    const m = Math.sqrt((-2 * exact.log(s)) / s);
    this.spare = v * m;
    return u * m;
  }

  exponential(rate = 1): number {
    return -exact.log(1 - this.next()) / rate;
  }

  clone(): Rng {
    return new Xoshiro128(this.s, this.spare);
  }

  state(): readonly number[] {
    const words = Array.from(this.s);
    return this.spare === undefined ? words : [...words, this.spare];
  }
}

export function createRng(seed = 1): Rng {
  const sm = splitmix32(seed);
  return new Xoshiro128([sm(), sm(), sm(), sm()]);
}

/**
 * A generator that continues exactly where the one whose `state()` this is left off: the four
 * words, and the held normal deviate when there is a fifth entry.
 */
export function rngFromState(state: readonly number[]): Rng {
  if (state.length !== 4 && state.length !== 5)
    throw new Error('xoshiro128** state must have 4 words, and optionally a held normal deviate');
  for (let i = 0; i < 4; i++) {
    const w = state[i]!;
    if (!Number.isInteger(w) || w < 0 || w > 0xffffffff)
      throw new Error(`xoshiro128** state word ${i} is ${w}, not a 32-bit unsigned integer`);
  }
  if (state.length === 5 && !Number.isFinite(state[4]))
    throw new Error(`the held normal deviate is ${state[4]}, not a finite number`);
  return new Xoshiro128(state.slice(0, 4), state[4]);
}
