/**
 * Driveline's golden cases (P4-D12): the runs whose traces pin the numbers this version
 * produces. `contract.test.ts` runs them through the conformance suite, and
 * `pnpm golden:record driveline` records them at seeds 1, 2 and 3 into
 * `golden/driveline.json`. Dev-only: the build leaves this file out.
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

const LAUNCH = MANIFEST.presets!.find((p) => p.id === 'vehicle-launch')!.params;

export const cases: readonly GoldenCase[] = [
  ...MANIFEST.presets!.map((p) => ({
    name: `preset ${p.id}`,
    params: p.params,
    steps: 2000,
    every: 200,
  })),
  {
    name: 'engine line: throttle, clutch pedal and load moved by inputs',
    params: { ...LAUNCH, clutch: 0, driveTorque: 20 },
    steps: 3000,
    every: 200,
    events: [
      { at: 300, inputs: { driveTorque: 120, loadTorque: 100, clutch: 0.3 } },
      { at: 900, inputs: { driveTorque: 120, loadTorque: 100, clutch: 1 } },
      { at: 1600, inputs: { driveTorque: 0, loadTorque: 400, clutch: 1 } },
      { at: 2300, inputs: { driveTorque: 60, loadTorque: 400, clutch: 0 } },
    ],
  },
  {
    name: 'damper, clutch capacity and torques changed in place',
    params: { ...LAUNCH },
    steps: 2000,
    every: 200,
    events: [
      { at: 400, params: { c1: 300 } },
      { at: 800, params: { clutchCapacity: 120 } },
      { at: 1200, params: { driveTorque: -50, loadTorque: -20 } },
      { at: 1600, params: { stepsPerPeriod: 50 } },
    ],
  },
  {
    name: 'three-inertia rig with a load and the step changed',
    params: { scene: 1, J3: 4, driveTorque: 30, loadTorque: 10, c2: 5 },
    steps: 2000,
    every: 200,
    events: [
      { at: 700, params: { maxTimestep: 1e-4, stepsPerPeriod: 400 } },
      { at: 1400, inputs: { driveTorque: -30, loadTorque: 10, clutch: 1 } },
    ],
  },
  {
    // Not a change of scene: the golden check hashes the observables of a trace's last
    // checkpoint at every checkpoint, so a case whose scenes report different observables
    // cannot be traced (docs/spikes/driveline.md, section 6).
    name: 'inertia changed mid-run (fresh init)',
    params: { scene: 0, omega0: 30 },
    steps: 1000,
    every: 100,
    events: [{ at: 500, params: { J1: 3 } }],
  },
];
