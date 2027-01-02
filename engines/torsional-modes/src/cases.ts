/**
 * Torsional Modes' golden cases (P4-D12): the runs whose traces pin the numbers this version
 * produces. `contract.test.ts` runs them through the conformance suite, and
 * `pnpm golden:record torsional-modes` records them at seeds 1, 2 and 3 into
 * `golden/torsional-modes.json`. Dev-only: the build leaves this file out.
 *
 * Every preset (each on its own line, so every example line), the input over a run-up through the
 * critical speeds, and a change of every param. No param needs a fresh `init`. Once traces are
 * recorded, change this list only together with them (re-record), in a minor release whose changelog
 * names the claims re-verified (ADR 0017).
 */

import type { JsonValue } from '@simengr/kernel';
import { EXAMPLES } from './examples.js';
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

export const cases: readonly GoldenCase[] = [
  ...MANIFEST.presets!.map((p) => ({
    name: `preset ${p.id}`,
    params: p.params,
    steps: 4,
    every: 1,
    model: example(p.model!),
  })),
  {
    name: 'run up through the critical speeds',
    params: { speed: 0 },
    steps: 20,
    every: 1,
    model: example('engine-generator'),
    events: Array.from({ length: 19 }, (_, i) => ({ at: i + 1, inputs: { speed: 20 * (i + 1) } })),
  },
  {
    name: 'every param changed in turn, then the speed',
    params: {},
    steps: 12,
    every: 1,
    model: example('ship-propeller'),
    events: [
      { at: 2, params: { dampingRatio: 0.05 } },
      { at: 4, params: { rangeLow: 300 } },
      { at: 6, params: { margin: 0.3 } },
      { at: 8, params: { speed: 40, rangeHigh: 20 } },
      { at: 10, inputs: { speed: 110 } },
    ],
  },
];
