/**
 * @simengr/verify/seeds: seeds in tests (P3-D7). Node only, for use in Vitest, like
 * `@simengr/verify/conformance` (ADR 0013).
 *
 * A test writes `createRng(testSeed(5))` where it wrote `createRng(5)`.
 * By default `testSeed(n)` is `n`, so the test runs as it always did. With `SIMENGR_SEEDS=random`
 * it is a seed derived from a base, the test's name and `n`, so a run of the whole suite tries
 * other seeds, seeds that differed still differ, and one variable, `SIMENGR_SEED_BASE`,
 * reproduces any failure:
 *
 *   SIMENGR_SEEDS=random pnpm test                          # a base is drawn and printed
 *   SIMENGR_SEEDS=random SIMENGR_SEED_BASE=12345 pnpm test  # that run again
 *
 * The base is drawn once per run by the global setup `@simengr/verify/seed-setup`, so every
 * test file gets the same one; the claims record it, and `verification.json` with them.
 * `testSeed(n)` also seeds fast-check: `fc.assert(property, { seed: testSeed(7) })`.
 */

import { relative, sep } from 'node:path';
import { expect } from 'vitest';

/** How a run chose its seeds: each test's own, or derived from a base (P3-D7). */
export type SeedMode =
  { readonly mode: 'fixed' } | { readonly mode: 'random'; readonly base: number };

type Env = Readonly<Record<string, string | undefined>>;

const UINT32 = /^(0|[1-9][0-9]{0,9})$/;

function isSeed(n: number): boolean {
  return Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
}

/** The seed mode the environment asks for. Throws on a value it does not understand. */
export function seedMode(env: Env = globalThis.process?.env ?? {}): SeedMode {
  const mode = env.SIMENGR_SEEDS ?? '';
  const base = env.SIMENGR_SEED_BASE ?? '';
  if (mode === '' || mode === 'fixed') {
    if (base !== '')
      throw new Error(
        `SIMENGR_SEED_BASE is ${base}, but SIMENGR_SEEDS is not "random", so the base would be ignored`,
      );
    return { mode: 'fixed' };
  }
  if (mode !== 'random')
    throw new Error(`SIMENGR_SEEDS is "${mode}": use "random", or leave it unset for fixed seeds`);
  if (base === '')
    throw new Error(
      'SIMENGR_SEEDS is "random", but there is no SIMENGR_SEED_BASE: set one, or add the global setup @simengr/verify/seed-setup, which draws one',
    );
  if (!UINT32.test(base) || !isSeed(Number(base)))
    throw new Error(`SIMENGR_SEED_BASE is "${base}", not an integer from 0 to 4294967295`);
  return { mode: 'random', base: Number(base) };
}

/**
 * The seed for `n` in the test `name` from `base`: FNV-1a over the three, NUL-separated, then
 * MurmurHash3's finaliser. The step 0 seed sweep derived its seeds the same way.
 */
export function deriveSeed(base: number, name: string, n: number): number {
  const s = `${base}\u0000${name}\u0000${n}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * The running test's full name, or, outside a test, its file relative to the working directory,
 * so a base gives the same seeds on any machine.
 */
function currentName(): string {
  const state = expect.getState();
  if (state.currentTestName !== undefined) return state.currentTestName;
  return state.testPath ? relative(process.cwd(), state.testPath).split(sep).join('/') : '';
}

/**
 * A test's seed: `n` itself, or with `SIMENGR_SEEDS=random` a seed derived from the base, the
 * test's name and `n` (P3-D7). The name is the running test's full name, or `name` if given;
 * called outside a test, in a `describe` body, it is the test file's path. Two tests with the
 * same full name in different files get the same seeds.
 */
export function testSeed(n: number, name?: string): number {
  if (!isSeed(n)) throw new Error(`testSeed(${n}): a seed is an integer from 0 to 4294967295`);
  const m = seedMode();
  return m.mode === 'fixed' ? n : deriveSeed(m.base, name ?? currentName(), n);
}
