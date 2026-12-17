/**
 * Run records in the browser (docs/phase-4-plan.md, step 6). Every preset of every engine is
 * recorded through the gallery's built worker module, with an action and a param change
 * mid-run, in a Web Worker and on the page's main thread: the two records must be identical,
 * and each must replay bit for bit on the other thread. Then the live demo: its link holds the
 * run, opening the link replays it and says every checkpoint matched, and "Download run
 * record" gives the same record.
 *
 * Replaying the browser's records in Node is only reported, as in worker.spec.ts: until the
 * kernel's exact maths (phase 4, step 1, P4-D1) lands, V8 in Chromium and in Node may differ
 * in the last bit of `Math.exp` and its kin. Step 1 makes that comparison strict (P4-D8).
 */

import { readFileSync } from 'node:fs';
import { type RunRecord, checkRunRecord, replay } from '@simengr/runtime';
import { testSeed } from '@simengr/verify/seeds';
import { expect, test } from '@playwright/test';
import { ENGINES } from '../src/demo/engines.ts';
import { builtWorker } from './built.ts';
import { STEPS, TICKS, recordIn, replayIn, script } from './in-page.ts';

test.describe('run records in the built gallery', () => {
  for (const [id, engine] of Object.entries(ENGINES)) {
    test(`${id}: each preset records the same in a Web Worker as on the main thread, and replays on either`, async ({
      page,
    }) => {
      await page.goto('/');
      const url = builtWorker();
      const presets = engine.manifest.presets ?? [];
      const fromNode: string[] = [];
      for (const [i, preset] of presets.entries()) {
        const seed = testSeed(i + 1, `browser run records: ${id}`);
        const commands = script(id, { ...preset.params }, seed);
        const inWorker = await recordIn(page, url, commands, 'worker');
        const onMain = await recordIn(page, url, commands, 'main');
        const where = `${id}, preset "${preset.id}", seed ${seed}`;
        expect(checkRunRecord(inWorker), where).toEqual([]);
        expect(inWorker.steps, where).toBe(TICKS * STEPS);
        expect(inWorker, where).toEqual(onMain);
        const there = await replayIn(page, url, inWorker, 'main');
        expect(there.difference, `${where}: the worker's record, replayed on the main thread`).toBe(
          null,
        );
        expect(there.compared).toBe(inWorker.checkpoints.length);
        const back = await replayIn(page, url, onMain, 'worker');
        expect(back.difference, `${where}: the main thread's record, replayed in a worker`).toBe(
          null,
        );
        const node = replay(engine, inWorker);
        if (!node.matched)
          fromNode.push(`preset "${preset.id}", seed ${seed}: from step ${node.difference!.step}`);
      }
      test.info().annotations.push({
        type: 'node',
        description: fromNode.length
          ? `replayed in Node, differs (V8's Math functions, until step 1): ${fromNode.join('; ')}`
          : 'replays bit for bit in Node',
      });
    });
  }

  for (const id of Object.keys(ENGINES)) {
    test(`${id}: the demo's link holds its run, and opening it replays the run`, async ({
      page,
      context,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto(`/${id}/`);
      expect(page.url()).not.toContain('#run=');
      await page.locator('.demo-play').click();
      await expect(page.locator('.demo-status')).toContainText('in a Web Worker');
      await expect(page).toHaveURL(/#run=/, { timeout: 10_000 });
      await page.locator('.demo-play').click(); // pause
      await expect(page.locator('.demo-link-note')).toContainText('The link holds this run');
      await page.waitForTimeout(800); // the link follows the pause
      const link = page.url();

      const downloading = page.waitForEvent('download');
      await page.locator('.demo-download').click();
      const download = await downloading;
      const downloaded = JSON.parse(readFileSync((await download.path())!, 'utf8')) as RunRecord;
      expect(checkRunRecord(downloaded)).toEqual([]);
      expect(downloaded.engine).toBe(id);
      expect(downloaded.steps).toBeGreaterThan(0);

      const other = await context.newPage();
      other.on('pageerror', (e) => errors.push(String(e)));
      await other.goto(link);
      const status = other.locator('.demo-replay-status');
      await expect(status).toContainText('match bit for bit', { timeout: 30_000 });
      await expect(status).toContainText(`${downloaded.steps.toLocaleString('en-GB')} `);

      // The same record, pasted into the other page's replay box.
      await other.locator('.demo-replay summary').click();
      await other.locator('.demo-replay-input').fill(JSON.stringify(downloaded));
      await other.locator('.demo-replay-button').click();
      await expect(status).toContainText('the pasted record: all', { timeout: 30_000 });
      await expect(status).toContainText('match bit for bit');
      expect(errors).toEqual([]);
    });
  }

  test('a record of another engine points to its own page', async ({ page }) => {
    const ids = Object.keys(ENGINES);
    await page.goto('/');
    const record = await recordIn(page, builtWorker(), script(ids[1]!, {}, 1), 'worker');
    await page.goto(`/${ids[0]}/`);
    await page.locator('.demo-replay summary').click();
    await page.locator('.demo-replay-input').fill(JSON.stringify(record));
    await page.locator('.demo-replay-button').click();
    const status = page.locator('.demo-replay-status');
    await expect(status).toContainText(`of the engine "${ids[1]}"`);
    await status.getByRole('link').click();
    await expect(page).toHaveURL(new RegExp(`/${ids[1]}/#run=`));
    await expect(page.locator('.demo-replay-status')).toContainText('match bit for bit', {
      timeout: 30_000,
    });
  });
});
