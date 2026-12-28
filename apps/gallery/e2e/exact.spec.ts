/**
 * The kernel's exact maths in Chromium and in Node (P4-D1): the same bits for every function,
 * over 100,000 inputs each. The page loads the kernel's built module as it ships.
 */

import { readFileSync } from 'node:fs';
import { exact } from '@simengr/kernel';
import { testSeed } from '@simengr/verify/seeds';
import { expect, test } from '@playwright/test';

/**
 * A hash of each function's results. Runs on both sides: in the page it is passed as source, so
 * it must not close over anything.
 */
function fingerprints(functions: Record<string, unknown>, seed: number): Record<string, string> {
  const value = new Float64Array(1);
  const words = new Uint32Array(value.buffer);
  const out: Record<string, string> = {};
  for (const name of Object.keys(functions).sort()) {
    const f = functions[name] as (x: number, y: number) => number;
    let s = seed >>> 0;
    const next = (): number => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 0x1_0000_0000;
    };
    // Of either sign, from 2^-20 to 2^11.
    const draw = (): number =>
      ((next() < 0.5 ? -1 : 1) * (1 + next()) * 1024) / (1 << Math.floor(31 * next()));
    let h = 0x811c9dc5;
    for (let i = 0; i < 100_000; i++) {
      value[0] = f(draw(), draw());
      if (value[0] !== value[0]) words.fill(1); // NaN's bits are not specified
      h = Math.imul(Math.imul(h ^ words[0]!, 0x01000193) ^ words[1]!, 0x01000193);
    }
    out[name] = (h >>> 0).toString(16);
  }
  return out;
}

test("the kernel's exact maths gives the same bits in the browser as in Node", async ({ page }) => {
  const module = readFileSync(
    new URL('../../../packages/kernel/dist/numerics/exact.js', import.meta.url),
    'utf8',
  );
  const seed = testSeed(1, 'exact maths in the browser');
  await page.goto('/');
  const browser = await page.evaluate(
    async ({ module, seed, source }) => {
      const url = URL.createObjectURL(new Blob([module], { type: 'text/javascript' }));
      const functions = (await import(url)) as Record<string, unknown>;
      return (new Function(`return (${source})`)() as typeof fingerprints)(functions, seed);
    },
    { module, seed, source: fingerprints.toString() },
  );
  expect(Object.keys(browser).length).toBeGreaterThan(0);
  expect(browser).toEqual(fingerprints(exact, seed));
});
