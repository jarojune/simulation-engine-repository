/**
 * The span drawing in the live demo (phase 6, step 3), on Beam's page: it shows the numbers the
 * engine gives in Node, draws the mode picked from the list, and follows the supports and a live
 * load. Beam uses no Math function but √, so Chromium and Node agree to the last bit.
 */

import { EngineDriver } from '@simengr/runtime';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { ENGINES } from '../src/demo/engines.ts';
import { short } from '../src/demo/spec.ts';

const engine = ENGINES.beam!;

const cells = (table: Locator): Promise<string[][]> =>
  table
    .locator('tbody tr')
    .evaluateAll((trs) =>
      trs.map((tr) => [...(tr as HTMLTableRowElement).cells].map((c) => c.textContent)),
    );

/** Both tables as the page should show them, from the driver's results in Node. */
function expected(driver: EngineDriver): { motion: string[][]; modes: string[][] } {
  const r = driver.results()!;
  // The page reads the snapshot, which is in single precision.
  const f = (x: number) => short(Math.fround(x));
  return {
    motion: Array.from(r.positions!, (x, i) => [
      f(x),
      f(r.deflections![i]!),
      f(r.velocities![i]!),
      f(r.staticDeflections![i]!),
    ]),
    modes: Array.from(r.frequencies!, (o, k) => [
      String(k + 1),
      short(Math.fround(o) / (2 * Math.PI)),
      f(o),
    ]),
  };
}

async function shows(page: Page, driver: EngineDriver): Promise<void> {
  const { motion, modes } = expected(driver);
  await expect.poll(() => cells(page.locator('.demo-span-motion'))).toEqual(motion);
  await expect.poll(() => cells(page.locator('.demo-span-modes'))).toEqual(modes);
}

/** A cantilever's natural frequency from its frequency equation's root, on the presets' strip, Hz. */
const exact = (root: number) => (root ** 2 * Math.sqrt(875 / 3.925)) / (2 * Math.PI);

const preset = (id: string) =>
  new EngineDriver(engine, engine.manifest.presets!.find((p) => p.id === id)!.params, 1);

test('the beam is drawn as the engine has it, with its modes to pick from', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/beam/');
  const step = page.getByRole('button', { name: 'Step', exact: true });
  const member = page.locator('.demo-span-member');
  const caption = page.locator('.demo-span-caption');

  // A released cantilever: one wall, and no load.
  const cantilever = preset('released-cantilever');
  await shows(page, cantilever);
  await expect(page.locator('.demo-span-support')).toHaveCount(1);
  await expect(page.locator('.demo-span-point')).toHaveAttribute('d', '');
  await step.click();
  cantilever.tick(1);
  await shows(page, cantilever);

  // A live load, applied by the next step.
  await page.locator('#demo-beam-input-pointLoad').fill('-30');
  await page.locator('#demo-beam-input-pointLoad').press('Enter');
  await step.click();
  cantilever.setInputs({ pointLoad: -30 });
  cantilever.tick(1);
  await shows(page, cantilever);
  await expect(page.locator('.demo-span-label')).toHaveText('30 N');

  // The mode picker names each mode's frequency, and draws its shape instead of the motion.
  const picker = page.getByRole('combobox', { name: 'What to draw' });
  await expect(picker.locator('option')).toHaveCount(7);
  await expect(picker.locator('option').nth(1)).toHaveText(`Mode 1: ${short(exact(1.8751041))} Hz`);
  const moving = await member.getAttribute('d');
  await picker.selectOption({ index: 2 });
  await expect(caption).toContainText(`Mode 2 at ${short(exact(4.6940911))} Hz`);
  await expect(page.locator('.demo-span-point')).toHaveAttribute('d', '');
  const second = await member.getAttribute('d');
  expect(second).not.toBe(moving);
  // A mode does not move with the run.
  await step.click();
  await expect(page.locator('.demo-link-note')).toContainText('3 steps');
  expect(await member.getAttribute('d')).toBe(second);

  // Another preset: two supports that turn, then two walls. The mode picked stays picked.
  const presets = page.getByRole('combobox', { name: 'Preset' });
  await presets.selectOption('sudden-load');
  await shows(page, preset('sudden-load'));
  await expect(page.locator('.demo-span-support')).toHaveCount(2);
  await expect(caption).toContainText('Mode 2 at');
  await presets.selectOption('uniform-load-fixed-ends');
  await shows(page, preset('uniform-load-fixed-ends'));
  await picker.selectOption({ index: 0 });
  await expect(caption).toContainText('a uniform load of 500 N/m');
  expect(errors).toEqual([]);
});
