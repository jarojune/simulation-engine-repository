/**
 * Runs recorded in Chromium for the Python replay (docs/phase-4-plan.md, step 7). With
 * `SIMENGR_RECORDS_DIR` set, this writes into that folder a run record of every preset of every
 * engine, recorded in a Web Worker through the built gallery's worker module with an action and
 * a param change mid-run (`<engine>--<preset>.json`), and the link of each engine's live demo
 * after a few seconds of play (`<engine>--demo.link`). CI then replays every one of them in
 * Python through `simengr serve` (`clients/python/replay.py`). Without the variable it skips.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkRunRecord } from '@simengr/runtime';
import { testSeed } from '@simengr/verify/seeds';
import { expect, test } from '@playwright/test';
import { ENGINES } from '../src/demo/engines.ts';
import { builtWorker } from './built.ts';
import { STEPS, TICKS, recordIn, script } from './in-page.ts';

const dir = process.env.SIMENGR_RECORDS_DIR;

test.describe('run records for the Python replay', () => {
  test.skip(!dir, 'set SIMENGR_RECORDS_DIR to write the records');

  test.beforeAll(() => {
    mkdirSync(dir!, { recursive: true });
  });

  for (const [id, engine] of Object.entries(ENGINES)) {
    test(`${id}: every preset, recorded in a Web Worker`, async ({ page }) => {
      await page.goto('/');
      const url = builtWorker();
      for (const [i, preset] of (engine.manifest.presets ?? []).entries()) {
        const seed = testSeed(i + 1, `python replay: ${id}`);
        const record = await recordIn(page, url, script(id, { ...preset.params }, seed), 'worker');
        expect(checkRunRecord(record), `${id}, preset "${preset.id}"`).toEqual([]);
        expect(record.steps).toBe(TICKS * STEPS);
        writeFileSync(join(dir!, `${id}--${preset.id}.json`), JSON.stringify(record) + '\n');
      }
    });

    test(`${id}: the live demo's link`, async ({ page }) => {
      await page.goto(`/${id}/`);
      await page.locator('.demo-play').click();
      await expect(page.locator('.demo-status')).toContainText('in a Web Worker');
      await expect(page).toHaveURL(/#run=/, { timeout: 10_000 });
      await page.waitForTimeout(2_500); // a few seconds of play, so the link holds a longer run
      await page.locator('.demo-play').click(); // pause
      await expect(page.locator('.demo-link-note')).toContainText('The link holds this run');
      await page.waitForTimeout(800); // the link follows the pause
      writeFileSync(join(dir!, `${id}--demo.link`), page.url() + '\n');
    });
  }
});
