/**
 * Vibration Lab's golden cases (P4-D12): the runs whose traces pin the numbers this version
 * produces. `contract.test.ts` runs them through the conformance suite, and
 * `pnpm golden:record vibration-lab` records them at seeds 1, 2 and 3 into
 * `golden/vibration-lab.json`. Dev-only: the build leaves this file out.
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
    name: 'force input pushed, released and reversed',
    params: { x0: 0 },
    steps: 2000,
    every: 200,
    events: [
      { at: 200, inputs: { force: 5 } },
      { at: 700, inputs: { force: 0 } },
      { at: 1200, inputs: { force: -3 } },
    ],
  },
  {
    name: 'damper and drive changed in place',
    params: { driveAmplitude: 1, driveFrequency: 8 },
    steps: 2000,
    every: 200,
    events: [
      { at: 400, params: { c: 5 } },
      { at: 800, params: { driveAmplitude: 2 } },
      { at: 1200, params: { driveFrequency: 25 } },
      { at: 1600, params: { stepsPerPeriod: 50 } },
    ],
  },
  {
    name: 'mass changed mid-run (fresh init)',
    params: { x0: 0.5 },
    steps: 1000,
    every: 100,
    events: [{ at: 500, params: { m: 4 } }],
  },
];
