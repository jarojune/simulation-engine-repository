import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as exact from './exact.js';
import { createRng } from './rng.js';

type Fn = (...args: number[]) => number;
const functions = exact as unknown as Record<string, Fn>;
const names = Object.keys(exact).sort();
const maths = Math as unknown as Record<string, Fn>;

const reference = JSON.parse(
  readFileSync(new URL('../../reference/exact-maths.json', import.meta.url), 'utf8'),
) as { functions: Record<string, number[][]> };

const f64 = new Float64Array(1);
const u64 = new BigUint64Array(f64.buffer);
/** The gap from |x| to the next double up. */
function ulp(x: number): number {
  f64[0] = Math.abs(x);
  u64[0]! += 1n;
  return f64[0]! - Math.abs(x);
}

/** Largest error in ulp, over the reference and wider sweeps (300,000 inputs each, 2026-12-28). */
const LIMIT: Record<string, number> = {
  log10: 2,
  atan2: 2,
  sinh: 2,
  cosh: 2,
  asinh: 2,
  atanh: 2,
  tanh: 2.5,
};

describe('exact maths (P4-D1)', () => {
  it('the reference covers every function', () => {
    expect(Object.keys(reference.functions).sort()).toEqual(names);
  });

  it.for(names)('%s is within its error of the exact value (MPFR)', (name) => {
    let worst = 0;
    for (const row of reference.functions[name]!) {
      const args = row.slice(0, -2);
      const [nearest, rest] = row.slice(-2) as [number, number];
      const got = functions[name]!(...args);
      worst = Math.max(worst, Math.abs((got - nearest) / ulp(nearest) - rest));
    }
    expect(worst).toBeLessThan(LIMIT[name] ?? 1);
  });

  /**
   * One number for the bits of many results. It pins them: any change here changes engines'
   * numbers, so it needs the golden traces and the claims done again (P4-D9). The browser test
   * (apps/gallery/e2e/exact.spec.ts) compares the same functions in Chromium with Node.
   */
  it('gives the bits it always has', () => {
    const print: Record<string, string> = {};
    for (const name of names) {
      const rng = createRng(1); // not testSeed: the hashes are of these inputs
      let h = 0x811c9dc5;
      const words = new Uint32Array(f64.buffer);
      for (let i = 0; i < 20_000; i++) {
        // Of either sign, from 2^-20 to 2^11: a power of two times a draw in [1, 2).
        const draw = () =>
          (rng.next() < 0.5 ? -1 : 1) * (1 + rng.next()) * (2 ** 10 / (1 << rng.int(31)));
        f64[0] = functions[name]!(draw(), draw());
        // NaN's bits are not specified; every other result's are.
        if (f64[0] !== f64[0]) h = Math.imul(h ^ 1, 0x01000193);
        else for (const w of words) h = Math.imul(h ^ w, 0x01000193);
      }
      print[name] = (h >>> 0).toString(16).padStart(8, '0');
    }
    expect(print).toMatchInlineSnapshot(`
      {
        "acos": "4a3c6d32",
        "asinh": "6ca8ac2d",
        "atan": "5c92867b",
        "atan2": "c2991e4f",
        "atanh": "24e75365",
        "cbrt": "d747b5d9",
        "cos": "9ad18a2b",
        "cosh": "4961c566",
        "exp": "386c1c4e",
        "expm1": "674b32f7",
        "hypot": "a4195e20",
        "log": "e6ae7dc0",
        "log10": "2c7fd4cb",
        "log1p": "97cfd6d6",
        "pow": "57e1a9ce",
        "sin": "9aba17fc",
        "sinh": "8a122ccc",
        "tan": "f5bc15d2",
        "tanh": "6c5845b4",
      }
    `);
  });

  it("special values are Math's", () => {
    const values = [
      0,
      0.25,
      0.5,
      1,
      2,
      3,
      22,
      710,
      745.2,
      1e10,
      2 ** 31,
      2 ** 53,
      2 ** 53 + 2,
      2 ** 66,
      1e300,
      5e-324,
      1e-310,
      2.2250738585072014e-308,
      1.7976931348623157e308,
      1e-20,
      823549,
      Infinity,
    ].flatMap((v) => [v, -v]);
    values.push(NaN);
    for (const name of names) {
      const two = maths[name]!.length === 2;
      for (const x of values)
        for (const y of two ? values : [0]) {
          const args = two ? [x, y] : [x];
          const got = functions[name]!(...args);
          const want = maths[name]!(...args);
          if (Number.isFinite(want) && want !== 0) {
            const near = Math.max(4e-16 * Math.abs(want), 5e-324);
            expect(Math.abs(got - want), `${name}(${args})`).toBeLessThanOrEqual(near);
          } else expect(got, `${name}(${args})`).toBe(want); // Object.is: −0 is not 0
        }
    }
  });

  it('is exact where the result is a double', () => {
    for (let k = -1074; k < 1024; k++) {
      const want = k < -1022 ? 5e-324 * 2 ** (k + 1074) : 2 ** k;
      expect(exact.pow(2, k), `2^${k}`).toBe(want);
    }
    for (let b = 2; b <= 200; b++)
      for (let e = 0; BigInt(b) ** BigInt(e) < 2n ** 53n; e++)
        expect(exact.pow(b, e), `${b}^${e}`).toBe(Number(BigInt(b) ** BigInt(e)));
    for (let n = 0; n <= 22; n++) expect(exact.log10(Number(`1e${n}`))).toBe(n);
    for (let n = 1; n <= 1000; n++) expect(exact.cbrt(-n * n * n)).toBe(-n);
    expect(exact.hypot(3 * 2 ** 600, 4 * 2 ** 600)).toBe(5 * 2 ** 600);
  });

  it('pow(x, 2) is x * x, so `x ** 2` may stay in the sources', () => {
    const rng = createRng(2);
    for (let i = 0; i < 100_000; i++) {
      const x = (rng.next() - 0.5) * 1e6;
      if (exact.pow(x, 2) !== x * x || x ** 2 !== x * x) expect.fail(`${x}`);
    }
  });
});
