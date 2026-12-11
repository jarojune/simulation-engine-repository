/**
 * Seeded pseudo-random numbers: xoshiro128** seeded through splitmix32.
 * Everything stochastic in the project draws from an Rng so that a seed reproduces a run
 * exactly (architecture §7). Math.random is banned in packages/core by lint.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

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
  /** Internal state, for serialisation. */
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
    // 53 random bits → double in [0, 1)
    const hi = this.nextUint32() >>> 5; // 27 bits
    const lo = this.nextUint32() >>> 6; // 26 bits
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
    const m = Math.sqrt((-2 * Math.log(s)) / s);
    this.spare = v * m;
    return u * m;
  }

  exponential(rate = 1): number {
    return -Math.log(1 - this.next()) / rate;
  }

  clone(): Rng {
    return new Xoshiro128(this.s, this.spare);
  }

  state(): readonly number[] {
    return Array.from(this.s);
  }
}

export function createRng(seed = 1): Rng {
  const sm = splitmix32(seed);
  return new Xoshiro128([sm(), sm(), sm(), sm()]);
}

export function rngFromState(state: readonly number[]): Rng {
  if (state.length !== 4) throw new Error('xoshiro128** state must have 4 words');
  return new Xoshiro128(state);
}
