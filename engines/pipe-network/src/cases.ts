/**
 * Pipe Network's golden cases (P4-D12): the runs whose traces pin the numbers this version
 * produces. `contract.test.ts` runs them through the conformance suite, and
 * `pnpm golden:record pipe-network` records them at seeds 1, 2 and 3 into
 * `golden/pipe-network.json`. Dev-only: the build leaves this file out.
 *
 * Every preset, every example network, both inputs (the flow reversal by `headShift`), a
 * change of the tolerance, and Darcy–Weisbach from turbulent to laminar flow. Once traces are recorded, change this list only together with them.
 */

import type { JsonValue } from '@simengr/kernel';
import { EXAMPLES } from './examples.js';
import { underLaw } from './friction-cases.js';
import { MANIFEST } from './manifest.js';

/** One run: start params, steps, a checkpoint every `every` steps, and events at step counts. */
export interface GoldenCase {
  readonly name: string;
  readonly params: Readonly<Record<string, number>>;
  readonly steps: number;
  readonly every: number;
  readonly model?: JsonValue;
  readonly events?: readonly {
    readonly at: number;
    readonly params?: Readonly<Record<string, number>>;
    readonly inputs?: Readonly<Record<string, number>>;
    readonly action?: string;
    readonly args?: readonly number[];
  }[];
}

const example = (id: string) => EXAMPLES.find((e) => e.id === id)!.model as unknown as JsonValue;
const named = new Set(MANIFEST.presets!.map((p) => p.model));

export const cases: readonly GoldenCase[] = [
  ...MANIFEST.presets!.map((p) => ({
    name: `preset ${p.id}`,
    params: p.params,
    steps: 20,
    every: 5,
    model: example(p.model!),
  })),
  ...EXAMPLES.filter((e) => !named.has(e.id)).map((e) => ({
    name: `network ${e.id}`,
    params: {},
    steps: 20,
    every: 5,
    model: e.model as unknown as JsonValue,
  })),
  {
    name: 'flow reversed by the head shift, then restored',
    params: {},
    steps: 30,
    every: 5,
    model: example('two-reservoirs'),
    events: [
      { at: 5, inputs: { headShift: -15 } },
      { at: 15, inputs: { headShift: 0 } },
    ],
  },
  {
    name: 'demand multiplied, tolerance tightened',
    params: { tol: 1e-6 },
    steps: 30,
    every: 5,
    model: example('loop'),
    events: [
      { at: 5, inputs: { demandMultiplier: 2.5 } },
      { at: 10, params: { tol: 1e-12 } },
      { at: 20, inputs: { demandMultiplier: 0.2, headShift: 10 } },
    ],
  },
  {
    name: 'Darcy–Weisbach, demand cut from turbulent to laminar flow',
    params: {},
    steps: 30,
    every: 5,
    model: underLaw(
      EXAMPLES.find((e) => e.id === 'loop')!.model,
      'darcy-weisbach',
    ) as unknown as JsonValue,
    events: [
      { at: 5, inputs: { demandMultiplier: 0.1 } },
      { at: 10, inputs: { demandMultiplier: 0.02 } },
      { at: 20, inputs: { demandMultiplier: 0.005 } },
    ],
  },
];
