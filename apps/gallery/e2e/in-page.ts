/**
 * Recording and replaying runs in the built gallery's worker module, in a Web Worker or on the
 * page's main thread: shared by run-records.spec.ts and python-records.spec.ts.
 */

import type { Preset } from '@simengr/kernel';
import type { FromWorker, RunRecord, ToWorker } from '@simengr/runtime';
import type { Page } from '@playwright/test';
import { ENGINES } from '../src/demo/engines.ts';
import { demoSpec, presetModel } from '../src/demo/spec.ts';

export const TICKS = 30;
export const STEPS = 20;
export const EVERY = 50;

/**
 * One recorded run: a preset on its model, recording from the start, ticks, the first button
 * action and a change to the first continuous param halfway, and for an engine that takes a
 * model a change to its first input, then the record. (On its model alone, an engine such as
 * Pipe Network sits at rest.)
 */
export function script(id: string, preset: Preset | undefined, seed: number): ToWorker[] {
  const engine = ENGINES[id]!;
  const params = { ...preset?.params };
  const model = presetModel(engine, preset);
  const input = model === undefined ? undefined : engine.manifest.inputs?.[0];
  const spec = demoSpec(engine);
  const action = spec.actions[0]?.name;
  const param = spec.params.find((c) => !c.options && c.relevant(params));
  const out: ToWorker[] = [
    { type: 'init', engine: id, params, seed, ...(model !== undefined && { model }) },
    { type: 'record-start', every: EVERY },
  ];
  for (let i = 0; i < TICKS; i++) {
    if (i === TICKS / 2) {
      if (action) out.push({ type: 'action', name: action });
      if (param) {
        const p = engine.params[param.key] as { min: number; max: number };
        out.push({ type: 'params', params: { [param.key]: (p.min + p.max) / 2 } });
      }
      if (input) out.push({ type: 'inputs', inputs: { [input.key]: (input.min + input.max) / 2 } });
    }
    out.push({ type: 'tick', steps: STEPS, snapshot: false, sentAt: 0 });
  }
  out.push({ type: 'record', id: 1 });
  return out;
}

/**
 * Use an engine's live demo as a person would, so that its link comes to hold a run: press play, or
 * for a steady engine, which has no play button (ADR 0031), set its first input. `done` ends it.
 */
export async function useDemo(page: Page, id: string): Promise<{ done: () => Promise<void> }> {
  const engine = ENGINES[id]!;
  if (!engine.manifest.steady) {
    await page.locator('.demo-play').click();
    return { done: () => page.locator('.demo-play').click() };
  }
  const input = demoSpec(engine).inputs[0]!;
  const set = async (value: number) => {
    const field = page.locator(`#demo-${id}-input-${input.key}`);
    await field.fill(String(value));
    await field.press('Enter');
  };
  await set(input.min + (input.max - input.min) / 8);
  return { done: () => set(input.min + (input.max - input.min) / 4) };
}

/**
 * Send the commands to the built worker module, in a Web Worker or on this thread, and
 * resolve with the first reply to a request (`record` or `replay`), or an error.
 */
export async function inPage(
  page: Page,
  url: string,
  commands: readonly ToWorker[],
  where: 'worker' | 'main',
): Promise<FromWorker> {
  return page.evaluate(
    async ({ url, commands, where }) => {
      let settle = (_: unknown): void => {};
      const done = new Promise<unknown>((resolve) => (settle = resolve));
      const receive = (data: { type: string; id?: number }): void => {
        if (data.id !== undefined || (data.type === 'error' && 'fatal' in data)) settle(data);
      };
      if (where === 'worker') {
        const worker = new Worker(url, { type: 'module' });
        worker.onerror = (e) => settle({ type: 'error', message: e.message });
        worker.onmessage = (e: MessageEvent) => receive(e.data);
        for (const c of commands) worker.postMessage(c);
        const out = await done;
        worker.terminate();
        return out as never;
      }
      // The main thread: the same module, with this window standing in for the worker's
      // global scope, as worker.spec.ts does.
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
      scope.__receive = receive as (data: unknown) => void;
      for (const c of commands) scope.__serve({ data: structuredClone(c) });
      return (await done) as never;
    },
    // As unknown: the commands are plain JSON, and a model's recursive JSON type (ADR 0027) is
    // too deep for Playwright's check of what it can serialise.
    { url, commands: commands as readonly unknown[], where },
  );
}

export async function recordIn(
  page: Page,
  url: string,
  commands: ToWorker[],
  where: 'worker' | 'main',
) {
  const reply = await inPage(page, url, commands, where);
  if (reply.type !== 'record') throw new Error(`no record: ${JSON.stringify(reply)}`);
  return reply.record;
}

export async function replayIn(
  page: Page,
  url: string,
  record: RunRecord,
  where: 'worker' | 'main',
) {
  const commands: ToWorker[] = [
    { type: 'init', engine: record.engine, params: {}, seed: 1 },
    { type: 'replay', id: 2, record },
  ];
  const reply = await inPage(page, url, commands, where);
  if (reply.type !== 'replayed') throw new Error(`no replay: ${JSON.stringify(reply)}`);
  return reply.result;
}
