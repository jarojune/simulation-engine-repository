/**
 * Determinism across threads, in a browser (P3-D11; P2-D11 left it for this phase). Each
 * engine's presets run through the gallery's built worker module twice in Chromium: in a Web
 * Worker, and on the page's main thread. Every frame's observables must agree bit for bit, and
 * every snapshot byte for byte. The commands are the runtime's worker protocol, so this is the
 * path the live demos take.
 *
 * Node must agree too, bit for bit (P4-D8): the engines take `exp`, `sin` and their kin from
 * the kernel's exact maths (P4-D1), since V8's own differ in the last bit between Chromium and
 * Node. Runs at random params are compared as well as the presets, which alone once hid a
 * difference in Heat Grid.
 */

import { createWorkerEndpoint, type FromWorker, type ToWorker } from '@simengr/runtime';
import { type Preset, createRng } from '@simengr/kernel';
import { sampleModel, sampleParams } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { type Page, expect, test } from '@playwright/test';
import { ENGINES } from '../src/demo/engines.ts';
import { demoSpec, presetModel } from '../src/demo/spec.ts';
import { builtWorker } from './built.ts';
import { useDemo } from './in-page.ts';

/** Frames per preset, and engine steps per frame (the demo's default speed). */
const FRAMES = 40;
const STEPS = 20;
/** Runs at random params inside each engine's envelope, and their frames. */
const RANDOM_RUNS = 20;
const RANDOM_FRAMES = 10;

/** One frame, reduced to what must match: each value's IEEE 754 bits and a snapshot hash. */
interface Print {
  readonly seq: number;
  readonly obs: Readonly<Record<string, string>>;
  readonly snapshot: string | null;
}

/** The commands for one run: start a preset, then tick, with an action halfway when there is one. */
function script(
  id: string,
  preset: Preset,
  seed: number,
  frames = FRAMES,
  model = presetModel(ENGINES[id]!, preset),
): ToWorker[] {
  const params = { ...preset.params };
  // The first button action, as the demo shows them: one that takes no args.
  const action = demoSpec(ENGINES[id]!).actions[0]?.name;
  const out: ToWorker[] = [
    { type: 'init', engine: id, params, seed, ...(model !== undefined && { model }) },
  ];
  for (let i = 0; i < frames; i++) {
    if (action && i === frames / 2) out.push({ type: 'action', name: action });
    out.push({ type: 'tick', steps: STEPS, snapshot: true, sentAt: 0 });
  }
  return out;
}

/**
 * The same reduction runs on both sides: in the page it is passed as source, so it must not
 * close over anything.
 */
function print(msg: FromWorker): Print | string {
  if (msg.type === 'error') return msg.message;
  if (msg.type !== 'frame') return `unexpected ${msg.type}`;
  const f = msg.frame;
  const view = new DataView(new ArrayBuffer(8));
  const bits = (x: number): string => {
    view.setFloat64(0, x);
    return view.getBigUint64(0).toString(16);
  };
  const obs: Record<string, string> = {};
  for (const k of Object.keys(f.obs).sort()) obs[k] = bits(f.obs[k]!);
  for (const k of Object.keys(f.measured).sort()) obs[`measured:${k}`] = bits(f.measured[k]!);
  let snapshot: string | null = null;
  if (f.snapshot) {
    const bytes = new Uint8Array(f.snapshot.buffer, f.snapshot.byteOffset, f.snapshot.byteLength);
    let h = 0x811c9dc5; // FNV-1a, 32 bits
    for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
    snapshot = `${bytes.length}:${h.toString(16)}`;
  }
  return { seq: f.seq, obs, snapshot };
}

function inNode(commands: readonly ToWorker[]): (Print | string)[] {
  const out: (Print | string)[] = [];
  const handle = createWorkerEndpoint(ENGINES, (msg) => out.push(print(msg)));
  for (const c of commands) handle(c);
  return out;
}

/** Run the commands through the built worker module, in a Web Worker or on this thread. */
async function inPage(
  page: Page,
  url: string,
  commands: readonly ToWorker[],
  where: 'worker' | 'main',
): Promise<unknown[]> {
  return page.evaluate(
    async ({ url, commands, where, printSource }) => {
      const reduce = new Function(`return (${printSource})`)() as (m: unknown) => unknown;
      const ticks = commands.filter((c) => c.type === 'tick').length;
      const out: unknown[] = [];
      let finish = (): void => {};
      let fail = (_: Error): void => {};
      const done = new Promise<void>((resolve, reject) => {
        finish = resolve;
        fail = reject;
      });
      const receive = (data: unknown): void => {
        out.push(reduce(data));
        if (out.length === ticks) finish();
      };
      if (where === 'worker') {
        const worker = new Worker(url, { type: 'module' });
        worker.onerror = (e) => fail(new Error(e.message));
        worker.onmessage = (e: MessageEvent) => receive(e.data);
        for (const c of commands) worker.postMessage(c);
        await done;
        worker.terminate();
        return out;
      }
      // The main thread: the same module, with this window standing in for the worker's
      // global scope. `serveEngines` sets `onmessage` and looks up `postMessage` per message.
      const scope = window as unknown as {
        __serve?: (e: { data: unknown }) => void;
        __receive?: (data: unknown) => void;
        onmessage: ((e: { data: unknown }) => void) | null;
        postMessage: unknown;
      };
      if (!scope.__serve) {
        scope.postMessage = (data: unknown) => scope.__receive?.(data);
        await import(url);
        scope.__serve = scope.onmessage!;
        scope.onmessage = null;
      }
      scope.__receive = receive;
      for (const c of commands) scope.__serve({ data: structuredClone(c) });
      await done;
      return out;
    },
    // Typed only as far as the page reads them: a model's recursive JSON type (ADR 0027) is too
    // deep for Playwright's check of what it can serialise.
    {
      url,
      commands: commands as readonly { readonly type: string }[],
      where,
      printSource: print.toString(),
    },
  );
}

test.describe('the built gallery', () => {
  for (const [id, engine] of Object.entries(ENGINES)) {
    test(`${id}: each preset gives the same frames in a Web Worker as on the main thread`, async ({
      page,
    }) => {
      await page.goto('/');
      const url = builtWorker();
      const presets = engine.manifest.presets ?? [];
      expect(presets.length).toBeGreaterThan(0);
      for (const [i, preset] of presets.entries()) {
        const seed = testSeed(i + 1, `browser worker determinism: ${id}`);
        const commands = script(id, preset, seed);
        const worker = await inPage(page, url, commands, 'worker');
        const main = await inPage(page, url, commands, 'main');
        expect(worker.length, `${preset.id}: frames in the worker`).toBe(FRAMES);
        expect(main.length, `${preset.id}: frames on the main thread`).toBe(FRAMES);
        main.forEach((m, k) => {
          expect(worker[k], `${id}, preset "${preset.id}", seed ${seed}, frame ${k}`).toEqual(m);
        });
        inNode(commands).forEach((n, k) => {
          expect(n, `${id}, preset "${preset.id}", seed ${seed}, frame ${k}: Node`).toEqual(
            main[k],
          );
        });
      }
    });
  }

  for (const [id, engine] of Object.entries(ENGINES)) {
    test(`${id}: runs at random params give the same frames in the browser as in Node`, async ({
      page,
    }) => {
      await page.goto('/');
      const url = builtWorker();
      const rng = createRng(testSeed(1, `browser and Node at random params: ${id}`));
      for (let i = 0; i < RANDOM_RUNS; i++) {
        const model = sampleModel(engine, rng);
        const preset = { id: `random ${i}`, label: '', params: sampleParams(engine, rng) };
        const commands = script(id, preset, rng.int(0x1_0000_0000), RANDOM_FRAMES, model);
        const main = await inPage(page, url, commands, 'main');
        const where = `${id}, params ${JSON.stringify(preset.params)}`;
        expect(main.length, where).toBe(RANDOM_FRAMES);
        inNode(commands).forEach((n, k) => {
          expect(n, `${where}, frame ${k}`).toEqual(main[k]);
        });
      }
    });
  }

  for (const id of Object.keys(ENGINES)) {
    test(`${id}: the page's live demo runs in a Web Worker`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto(`/${id}/`);
      await useDemo(page, id);
      await expect(page.locator('.demo-status')).toContainText('in a Web Worker');
      await expect(page.locator('.demo-readouts tbody tr:not([hidden])').first()).toBeVisible();
      expect(errors).toEqual([]);
    });
  }
});
