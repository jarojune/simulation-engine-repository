/**
 * Phase 4 planning: how often each engine calls the `Math` functions that ECMAScript leaves
 * "implementation-approximated" (exp, log, pow, sin, cos …), in `init`, in one `observe` and
 * per `step`, at its defaults and every preset (docs/phase-4-plan.md, P4-D1). These are the
 * calls whose last bit differs between Chromium and Node (docs/phase-3-plan.md, step 7). The
 * exponent operator (`**`) cannot be intercepted and is not counted.
 *
 * Usage: pnpm maths-calls
 */

import { clampParams, createRng, defaultParams } from '../packages/kernel/src/index.js';
import type { Engine, Observables } from '../packages/kernel/src/index.js';
import { heatGrid } from '../engines/heat-grid/src/heat-grid.js';
import { monteCarlo } from '../engines/monte-carlo/src/monte-carlo.js';
import { particleLab } from '../engines/particle-lab/src/particle-lab.js';
import { pistonLab } from '../engines/piston-lab/src/piston-lab.js';
import { quantaExchange } from '../engines/quanta-exchange/src/quanta-exchange.js';
import { thermalNetwork } from '../engines/thermal-network/src/thermal-network.js';

type AnyEngine = Engine<Record<string, number>, unknown, Observables> & {
  manifest: { presets?: readonly { id: string; params: Record<string, number> }[] };
};

const names = [
  'exp',
  'expm1',
  'log',
  'log1p',
  'log2',
  'log10',
  'sin',
  'cos',
  'tan',
  'atan2',
  'pow',
  'hypot',
  'cbrt',
  'tanh',
];
const M = Math as unknown as Record<string, (...a: number[]) => number>;
const original = Object.fromEntries(names.map((n) => [n, M[n]!]));
const counts: Record<string, number> = {};

/** Run `f` with every function counted; return the calls by function. */
function counted(f: () => void): Record<string, number> {
  for (const n of names) {
    counts[n] = 0;
    M[n] = (...a: number[]) => {
      counts[n]!++;
      return original[n]!(...a);
    };
  }
  try {
    f();
  } finally {
    for (const n of names) M[n] = original[n]!;
  }
  return Object.fromEntries(names.filter((n) => counts[n]).map((n) => [n, counts[n]!]));
}

const show = (c: Record<string, number>, per = 1) =>
  Object.entries(c)
    .map(([n, k]) => `${n} ${+(k / per).toFixed(2)}`)
    .join(', ') || '–';

const STEPS = 2000;
const engines = [
  heatGrid,
  thermalNetwork,
  particleLab,
  pistonLab,
  quantaExchange,
  monteCarlo,
] as unknown as AnyEngine[];
console.log(
  `| Engine | Preset | \`init\` | one \`observe\` | per \`step\` (${STEPS} steps) | µs per step, uncounted |`,
);
console.log('| --- | --- | --- | --- | --- | --: |');
for (const e of engines) {
  for (const preset of [{ id: 'defaults', params: {} }, ...(e.manifest.presets ?? [])]) {
    const p = clampParams(e.params, { ...defaultParams(e.params), ...preset.params });
    const rng = createRng(1);
    let s: unknown;
    const init = counted(() => (s = e.init(p, rng)));
    const dt = e.timestep(p);
    for (let i = 0; i < 200; i++) e.step(s, p, dt, rng);
    const observe = counted(() => e.observe(s, p));
    const step = counted(() => {
      for (let i = 0; i < STEPS; i++) e.step(s, p, dt, rng);
    });
    const t0 = performance.now();
    for (let i = 0; i < STEPS; i++) e.step(s, p, dt, rng);
    const us = ((performance.now() - t0) * 1e3) / STEPS;
    const time = us < 10 ? us.toFixed(2) : us.toFixed(0);
    console.log(
      `| ${e.id} | ${preset.id} | ${show(init)} | ${show(observe)} | ${show(step, STEPS)} | ${time} |`,
    );
  }
}
