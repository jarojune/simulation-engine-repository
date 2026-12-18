/**
 * The network drawing in the live demo (phase 5, step 5), on Pipe Network's page: it shows the
 * numbers the engine gives in Node, follows a live input, and changes network with the preset,
 * and a link to a run on another network brings that network back.
 */

import { prepareModel } from '@simengr/kernel';
import { EngineDriver } from '@simengr/runtime';
import { expect, type Page, test } from '@playwright/test';
import { ENGINES } from '../src/demo/engines.ts';
import { presetModel, short } from '../src/demo/spec.ts';

const engine = ENGINES['pipe-network']!;
const preset = (id: string) => engine.manifest.presets!.find((p) => p.id === id)!;

/** The table's values, by the first word of each row. */
async function table(page: Page): Promise<Record<string, string[]>> {
  const rows = await page
    .locator('.demo-network-tables tbody tr')
    .evaluateAll((trs) =>
      trs.map((tr) => [...(tr as HTMLTableRowElement).cells].map((c) => c.textContent)),
    );
  return Object.fromEntries(rows.map(([name, ...values]) => [name!.split(' ')[0]!, values]));
}

/** The same table from the engine in Node, after a step on these inputs. */
function expected(id: string, inputs: Record<string, number>): Record<string, string[]> {
  const model = prepareModel(engine.manifest, presetModel(engine, preset(id)));
  const driver = new EngineDriver(engine, {}, 1, model);
  driver.setInputs(inputs);
  driver.tick(1);
  const r = driver.results()!;
  const m = model as unknown as {
    junctions: { id: string }[];
    reservoirs: { id: string; head: number }[];
    pipes: { id: string }[];
  };
  return Object.fromEntries([
    ...m.junctions.map((j, k) => [j.id, [short(r.heads![k]), short(r.pressures![k])]]),
    ...m.reservoirs.map((n, k) => [
      n.id,
      [short(n.head + (k === 0 ? (inputs.headShift ?? 0) : 0)), '0'],
    ]),
    ...m.pipes.map((p, k) => [p.id, [short(r.flows![k])]]),
  ]) as Record<string, string[]>;
}

test('the network drawing shows the solution, follows the inputs, and changes with the preset', async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/pipe-network/');
  const links = page.locator('.demo-network-link');
  await expect(links).toHaveCount(8);
  await expect(page.locator('.demo-network-nodes > circle')).toHaveCount(6);
  await expect(page.locator('.demo-network-nodes > rect')).toHaveCount(1);
  await expect.poll(() => table(page)).toEqual(expected('two-loops', {}));

  // A live input, applied by the next step.
  await page.locator('#demo-pipe-network-input-demandMultiplier').fill('2');
  await page.locator('#demo-pipe-network-input-demandMultiplier').press('Enter');
  await page.getByRole('button', { name: 'Step', exact: true }).click();
  await expect.poll(() => table(page)).toEqual(expected('two-loops', { demandMultiplier: 2 }));

  // Another preset runs on another network; the inputs start again.
  const presets = page.getByRole('combobox', { name: 'Preset' });
  await presets.selectOption('two-reservoirs');
  await expect(links).toHaveCount(2);
  await expect(page.locator('.demo-network-nodes > rect')).toHaveCount(2);
  await expect.poll(() => table(page)).toEqual(expected('two-reservoirs', {}));
  await page.locator('#demo-pipe-network-input-headShift').fill('-15');
  await page.locator('#demo-pipe-network-input-headShift').press('Enter');
  await page.getByRole('button', { name: 'Step', exact: true }).click();
  const reversed = expected('two-reservoirs', { headShift: -15 });
  expect(reversed.P1![0]).toMatch(/^−/);
  await expect.poll(() => table(page)).toEqual(reversed);

  // The link holds the network: another page replays the run on it.
  await expect(page.locator('.demo-link-note')).toContainText('1 step');
  const other = await context.newPage();
  other.on('pageerror', (e) => errors.push(String(e)));
  await other.goto(page.url());
  await expect(other.locator('.demo-replay-status')).toContainText('match bit for bit');
  await expect(other.getByRole('combobox', { name: 'Preset' })).toHaveValue('two-reservoirs');
  await expect.poll(() => table(other)).toEqual(reversed);

  // A balanced pipe is drawn still: dashed, with no arrow.
  await presets.selectOption('balanced-bridge');
  await expect(page.locator('.demo-network-still')).toHaveCount(1);
  expect(errors).toEqual([]);
});
