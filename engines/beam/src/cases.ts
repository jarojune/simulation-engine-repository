/**
 * Beam's golden cases (P4-D12): the runs whose traces pin the numbers this version
 * produces. `contract.test.ts` runs them through the conformance suite, and
 * `pnpm golden:record beam` records them at seeds 1, 2 and 3 into
 * `golden/beam.json`. Dev-only: the build leaves this file out.
 *
 * Cover every preset, every action, every input and a param change that forces a fresh `init`.
 * Once traces are recorded, change this list only together with them (re-record), in a minor
 * release whose changelog names the claims re-verified (ADR 0017).
 */

import { MANIFEST } from './manifest.js';

/** One run: start params, steps, a checkpoint every `every` steps, and events at step counts. */
export interface GoldenCase {
  readonly name: string;
  readonly params: Readonly<Record<string, number>>;
  readonly steps: number;
  readonly every: number;
  readonly events?: readonly {
    readonly at: number;
    readonly params?: Readonly<Record<string, number>>;
    readonly inputs?: Readonly<Record<string, number>>;
    readonly action?: string;
    readonly args?: readonly number[];
  }[];
}

export const cases: readonly GoldenCase[] = [
  ...MANIFEST.presets!.map((p) => ({
    name: `preset ${p.id}`,
    params: p.params,
    steps: 2000,
    every: 200,
  })),
  {
    name: 'both loads put on, changed and taken off',
    params: { loadPosition: 0.6 },
    steps: 2000,
    every: 200,
    events: [
      { at: 200, inputs: { pointLoad: 15 } },
      { at: 700, inputs: { uniformLoad: -40 } },
      { at: 1200, inputs: { pointLoad: 0, uniformLoad: 0 } },
    ],
  },
  {
    name: 'loads, load position, damping and step count changed in place',
    params: { supports: 1, loadPosition: 0.25, pointLoad: 50 },
    steps: 2000,
    every: 200,
    events: [
      { at: 300, params: { loadPosition: 0.7 } },
      { at: 600, params: { dampingRatio: 0.08 } },
      { at: 900, params: { pointLoad: -20, uniformLoad: 60 } },
      { at: 1200, params: { dampingRatio: 0 } },
      { at: 1500, params: { stepsPerPeriod: 400 } },
    ],
  },
  {
    name: 'fewest and most elements, changed mid-run (fresh init)',
    params: { supports: 2, elements: 8, loadPosition: 0.3, preload: 200 },
    steps: 1000,
    every: 100,
    events: [{ at: 500, params: { elements: 32 } }],
  },
];
