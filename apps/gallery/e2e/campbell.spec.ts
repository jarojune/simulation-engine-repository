/**
 * The Campbell diagram in the live demo (phase 6, step 4), on Torsional Modes' page: the tables hold
 * the numbers the engine gives in Node, the dots are those of the critical speeds within the axes, and
 * both follow a change at once, with nothing to play. The engine uses no Math function but √, so
 * Chromium and Node agree to the last bit.
 */

import { EngineDriver } from '@simengr/runtime';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { ENGINES } from '../src/demo/engines.ts';
import { presetModel, short } from '../src/demo/spec.ts';

const engine = ENGINES['torsional-modes']!;

const cells = (table: Locator): Promise<string[][]> =>
  table
    .locator('tbody tr')
    .evaluateAll((trs) =>
      trs.map((tr) => [...(tr as HTMLTableRowElement).cells].map((c) => c.textContent)),
    );

const preset = (id: string) => {
  const p = engine.manifest.presets!.find((x) => x.id === id)!;
  return new EngineDriver(engine, p.params, 1, presetModel(engine, p));
};

/** The tables show what the driver has, through the snapshot's single precision. */
async function shows(page: Page, driver: EngineDriver): Promise<void> {
  const r = driver.results()!;
  const f = (x: number) => short(Math.fround(x));
  await expect
    .poll(async () => (await cells(page.locator('.demo-campbell-torques'))).map((c) => c[1]))
    .toEqual(Array.from(r.springTorques!, f));
  await expect
    .poll(async () => (await cells(page.locator('.demo-campbell-modes'))).map((c) => c[1]))
    .toEqual(Array.from(r.frequencies!, f));
  const criticals = (await cells(page.locator('.demo-campbell-criticals'))).map((c) => c[2]);
  expect(criticals).toEqual([...r.criticalSpeeds!].sort((a, b) => a - b).map((x) => short(x)));
}

test('the Campbell diagram holds the engine’s critical speeds and follows each change', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/torsional-modes/');
  const pump = preset('pump-clear');
  await shows(page, pump);

  // A steady engine: nothing to play, no grid and no strip charts.
  await expect(page.locator('.demo-play')).toHaveCount(0);
  await expect(page.locator('.demo-grid')).toHaveCount(0);
  await expect(page.locator('.demo-chart')).toHaveCount(0);

  // The range meets none until it is widened to hold one.
  await expect(page.locator('.demo-campbell-met')).toHaveCount(0);
  const low = page.locator('#demo-torsional-modes-param-rangeLow');
  await low.fill('60');
  await low.press('Enter');
  await expect(page.locator('.demo-campbell-met')).toHaveCount(1);
  await page.locator('.demo-campbell-hit').first().hover();
  await expect(page.locator('.demo-campbell-hover')).toContainText('vanes-6x meets mode 1 at');

  // The running speed is live.
  const speed = page.locator('#demo-torsional-modes-input-speed');
  await speed.fill('80');
  await speed.press('Enter');
  pump.setInputs({ speed: 80 });
  pump.tick(1);
  await shows(page, pump);

  // Another preset is another line, with more modes to pick from.
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('ship-propeller');
  await shows(page, preset('ship-propeller'));
  const picker = page.getByRole('combobox', { name: 'What to draw' });
  await expect(picker.locator('option')).toHaveCount(3);
  await picker.selectOption('2');
  await expect(page.locator('.demo-campbell-caption')).toContainText('Mode 2 at');
  await expect(page.locator('.demo-campbell-inertia')).toHaveCount(5);
  await picker.selectOption('0');
  await expect(page.locator('.demo-campbell-speed')).toHaveCount(1);
  expect(errors).toEqual([]);
});
