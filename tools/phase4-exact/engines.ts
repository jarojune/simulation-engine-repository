/**
 * Phase 4, step 0 spike: every engine at its defaults and every preset, on whichever maths
 * `patch.ts` put in place: the bits of a run, as the gallery's browser test takes them, and the
 * time of `init`, `observe` and `step`.
 */

import { clampParams, createRng, defaultParams } from '../../packages/kernel/src/index.js';
import type { Engine, Observables } from '../../packages/kernel/src/index.js';
import { sampleParams } from '../../packages/verify/src/conformance/sample.js';
import { heatGrid } from '../../engines/heat-grid/src/heat-grid.js';
import { monteCarlo } from '../../engines/monte-carlo/src/monte-carlo.js';
import { particleLab } from '../../engines/particle-lab/src/particle-lab.js';
import { pistonLab } from '../../engines/piston-lab/src/piston-lab.js';
import { quantaExchange } from '../../engines/quanta-exchange/src/quanta-exchange.js';
import { thermalNetwork } from '../../engines/thermal-network/src/thermal-network.js';

type AnyEngine = Engine<Record<string, number>, unknown, Observables> & {
  manifest: { presets?: readonly { id: string; params: Record<string, number> }[] };
};
const ENGINES: Record<string, AnyEngine> = {
  'heat-grid': heatGrid as unknown as AnyEngine,
  'thermal-network': thermalNetwork as unknown as AnyEngine,
  'particle-lab': particleLab as unknown as AnyEngine,
  'piston-lab': pistonLab as unknown as AnyEngine,
  'quanta-exchange': quantaExchange as unknown as AnyEngine,
  'monte-carlo': monteCarlo as unknown as AnyEngine,
};

/** Frames per run and steps per frame, as in the gallery's browser test. */
const FRAMES = 40;
const STEPS = 20;

export interface Run {
  readonly engine: string;
  readonly preset: string;
  /** Per frame: a hash of the snapshot's bytes, and each observable's bits. */
  readonly frames: string[];
}

function setup(engine: AnyEngine, params: Record<string, number>, seed: number) {
  const p = clampParams(engine.params, { ...defaultParams(engine.params), ...params });
  const rng = createRng(seed);
  return { p, rng, s: engine.init(p, rng), dt: engine.timestep(p) };
}
function* cases() {
  for (const [id, e] of Object.entries(ENGINES))
    for (const preset of [{ id: 'defaults', params: {} }, ...(e.manifest.presets ?? [])])
      yield { id, e, preset };
}

/** One run's frames: STEPS steps each, with every action, in turn, before frame `actAt`. */
function frames(
  e: AnyEngine,
  params: Record<string, number>,
  seed: number,
  count: number,
  actAt = -1,
): string[] {
  const view = new DataView(new ArrayBuffer(8));
  const bits = (x: number) => {
    view.setFloat64(0, x);
    return view.getBigUint64(0).toString(16);
  };
  const { p, rng, s, dt } = setup(e, params, seed);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    if (i === actAt)
      for (const act of Object.values(e.actions ?? {}))
        (act as (s: unknown, p: unknown, rng: unknown) => void)(s, p, rng);
    for (let k = 0; k < STEPS; k++) e.step(s, p, dt, rng);
    const o = e.observe(s, p) as Record<string, number>;
    const snap = e.snapshot!(s);
    const bytes = new Uint8Array(snap.buffer, snap.byteOffset, snap.byteLength);
    let h = 0x811c9dc5;
    for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
    const keys = Object.keys(o).sort();
    out.push(`${h.toString(16)} ${keys.map((k) => `${k}=${bits(o[k]!)}`).join(' ')}`);
  }
  return out;
}

export function runs(): Run[] {
  const out: Run[] = [];
  for (const { id, e, preset } of cases())
    out.push({ engine: id, preset: preset.id, frames: frames(e, preset.params, 1, FRAMES) });
  return out;
}

/** Runs at random params inside each engine's envelope: 20 frames, actions before the 11th. */
export function random(): Run[] {
  const out: Run[] = [];
  for (const [id, e] of Object.entries(ENGINES)) {
    const rng = createRng(4);
    for (let i = 0; i < 100; i++) {
      // Rounded, since drawing on a log scale itself calls `Math.exp`.
      const p = Object.fromEntries(
        Object.entries(sampleParams(e as never, rng)).map(([k, v]) => [k, +v.toPrecision(6)]),
      );
      out.push({ engine: id, preset: `random ${i}`, frames: frames(e, p, i + 1, 20, 10) });
    }
  }
  return out;
}

/** Median µs per call, from 5 batches of at least 40 ms. */
function time(f: () => void): number {
  for (let i = 0; i < 20; i++) f();
  let n = 1;
  for (;;) {
    const t0 = performance.now();
    for (let i = 0; i < n; i++) f();
    if (performance.now() - t0 >= 40) break;
    n *= 2;
  }
  const r: number[] = [];
  for (let k = 0; k < 5; k++) {
    const t0 = performance.now();
    for (let i = 0; i < n; i++) f();
    r.push(((performance.now() - t0) * 1000) / n);
  }
  return r.sort((a, b) => a - b)[2]!;
}

export interface Cost {
  readonly engine: string;
  readonly preset: string;
  readonly init: number;
  readonly observe: number;
  readonly step: number;
}
export function costs(): Cost[] {
  const out: Cost[] = [];
  for (const { id, e, preset } of cases()) {
    const { p, rng, s, dt } = setup(e, preset.params, 1);
    const step = time(() => e.step(s, p, dt, rng));
    const observe = time(() => e.observe(s, p));
    const init = time(() => e.init(p, createRng(1)));
    out.push({ engine: id, preset: preset.id, init, observe, step });
  }
  return out;
}
