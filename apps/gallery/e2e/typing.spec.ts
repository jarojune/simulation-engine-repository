/** The live demo's number fields: a run that is playing does not write over what is being typed. */

import { expect, test } from '@playwright/test';

test('a value typed slowly into a running demo is kept, then used', async ({ page }) => {
  await page.goto('/vibration-lab/');
  await page.locator('.demo-play').click();
  await expect(page.locator('.demo-status')).toContainText('in a Web Worker');
  const field = page.locator('#demo-vibration-lab-input-force');
  await expect(field).toHaveValue('0');
  await field.press('ControlOrMeta+a');
  const typed = '1.25';
  await field.pressSequentially(typed, { delay: 120 }); // frames refresh the fields every 200 ms
  await page.waitForTimeout(500);
  await expect(field).toHaveValue(typed);
  await field.press('Enter');
  await page.waitForTimeout(500);
  await expect(field).toHaveValue(typed);
});
