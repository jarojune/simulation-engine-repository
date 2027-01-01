/**
 * Record Driveline's motion of shaft lines that Torsional Modes can describe (docs/phase-6-plan.md,
 * step 4). Engines may not import each other, so the traces are checked in.
 *
 *   pnpm exec tsx tools/references/torsional-modes-driveline.ts [--check]
 *
 * Two kinds of run, with no steady torque:
 *
 * - **ringing:** an undamped line let go at rest from a twist of its first spring;
 * - **shaken:** a damped line under a drive torque T sin(w t) on its first shaft, held through each
 *   step at its value mid-step, until the start has died away. What is kept is the twist's
 *   Fourier component at w over the last period: `inPhase` with the torque, and `behind` by a quarter.
 *
 * Each case gives the same line in both engines' terms. Driveline's vehicle line has a clutch, locked
 * throughout, and a gearbox whose inertia is on the input side. Its model here puts that inertia on
 * the gear's output, times the ratio squared, which is the same line.
 *
 * Writes engines/torsional-modes/reference/driveline.json; with --check, compares bit for bit.
 */

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  type DrivelineParams,
  type DrivelineState,
  SCENE,
  driveline,
} from '../../engines/driveline/src/driveline.js';
import type { ShaftLine } from '../../engines/torsional-modes/src/line.js';
import { createRng, defaultParams } from '../../packages/kernel/src/index.js';

const SCRIPT = 'tools/references/torsional-modes-driveline.ts';
const root = new URL('../../', import.meta.url);
const out = new URL('engines/torsional-modes/reference/driveline.json', root);

const lines: {
  name: string;
  params: Partial<DrivelineParams>;
  model: Omit<ShaftLine, 'orders'>;
}[] = [
  {
    name: 'two inertias',
    params: { scene: SCENE.twoInertia, J1: 1, J2: 2, k1: 1000 },
    model: {
      inertias: [
        { id: 'J1', inertia: 1 },
        { id: 'J2', inertia: 2 },
      ],
      springs: [{ id: 'k1', from: 'J1', to: 'J2', stiffness: 1000 }],
      gears: [],
    },
  },
  {
    name: 'three inertias',
    params: { scene: SCENE.threeInertia, J1: 1, J2: 0.5, J3: 2, k1: 1000, k2: 2000 },
    model: {
      inertias: [
        { id: 'J1', inertia: 1 },
        { id: 'J2', inertia: 0.5 },
        { id: 'J3', inertia: 2 },
      ],
      springs: [
        { id: 'k1', from: 'J1', to: 'J2', stiffness: 1000 },
        { id: 'k2', from: 'J2', to: 'J3', stiffness: 2000 },
      ],
      gears: [],
    },
  },
  {
    name: 'engine, gear and wheel',
    params: { scene: SCENE.engineLine, J1: 0.2, J2: 0.02, J3: 135, gearRatio: 14, k1: 10_000 },
    model: {
      inertias: [
        { id: 'engine', inertia: 0.2 },
        { id: 'gear', inertia: 0.02 * 14 * 14 },
        { id: 'wheel', inertia: 135 },
      ],
      springs: [{ id: 'driveshaft', from: 'gear', to: 'wheel', stiffness: 10_000 }],
      gears: [{ id: 'gearbox', from: 'engine', to: 'gear', ratio: 14 }],
    },
  },
];

function start(over: Partial<DrivelineParams>) {
  const p = {
    ...defaultParams(driveline.params),
    c1: 0,
    c2: 0,
    clutch: 1,
    clutchCapacity: 2000,
    twist0: 0,
    ...over,
  } as DrivelineParams;
  const rng = createRng(1);
  return { p, rng, s: driveline.init(p, rng) };
}

/** Refuses a run in which the clutch let go: its line would not be the model's. */
function checkLocked(s: DrivelineState): void {
  if (s.clutchA >= 0 && s.locked !== 1) throw new Error('the clutch slipped');
}

const TWIST = 0.01; // rad
const SAMPLES = 100;
const EVERY = 20;

const ringing = lines.map(({ name, params, model }) => {
  const { p, rng, s } = start({ ...params, twist0: TWIST });
  const dt = driveline.timestep(p);
  const twists = [Array.from(s.twist)];
  for (let i = 0; i < SAMPLES; i++) {
    for (let j = 0; j < EVERY; j++) {
      driveline.step(s, p, dt, rng);
      checkLocked(s);
    }
    twists.push(Array.from(s.twist));
  }
  return { name, model, twist0: TWIST, dt, every: EVERY, twists };
});

const PER_PERIOD = 400;
const PERIODS = 150;
const TORQUE = 10; // N·m

/**
 * One spring, so one mode: its damper c gives the damping ratio c ω / 2k, whatever the inertias.
 * `c1` is Driveline's own param, `w` the torque's angular frequency.
 */
const shaken = [
  { line: lines[0]!, c1: 2.5, w: 25 },
  { line: lines[0]!, c1: 2.5, w: 38.7 },
  { line: lines[0]!, c1: 2.5, w: 60 },
  { line: lines[2]!, c1: 100, w: 20 },
].map(({ line, c1, w }) => {
  const { p, rng, s } = start({ ...line.params, c1 });
  const dt = (2 * Math.PI) / (w * PER_PERIOD);
  let inPhase = 0;
  let behind = 0;
  for (let n = 0; n < PERIODS * PER_PERIOD; n++) {
    const driveTorque = TORQUE * Math.sin(w * (n + 0.5) * dt);
    driveline.applyInputs!(s, { driveTorque, loadTorque: 0, clutch: 1 }, p);
    driveline.step(s, p, dt, rng);
    checkLocked(s);
    if (n >= (PERIODS - 1) * PER_PERIOD) {
      const angle = w * (n + 1) * dt;
      inPhase += (2 / PER_PERIOD) * s.twist[0]! * Math.sin(angle);
      behind -= (2 / PER_PERIOD) * s.twist[0]! * Math.cos(angle);
    }
  }
  return {
    name: `${line.name}, ${w} rad/s`,
    model: line.model,
    c1,
    torque: TORQUE,
    w,
    dt,
    inPhase,
    behind,
  };
});

const version = (
  JSON.parse(readFileSync(new URL('engines/driveline/package.json', root), 'utf8')) as {
    version: string;
  }
).version;
const text =
  JSON.stringify(
    {
      engine: 'torsional-modes',
      reference: '@simengr/driveline',
      drivelineVersion: version,
      script: SCRIPT,
      scriptSha256: createHash('sha256')
        .update(readFileSync(new URL(SCRIPT, root)))
        .digest('hex'),
      ringing,
      shaken,
    },
    null,
    1,
  ) + '\n';

if (process.argv.includes('--check')) {
  if (readFileSync(out, 'utf8') !== text) {
    console.error('The Driveline traces differ.');
    process.exit(1);
  }
  console.error('The Driveline traces reproduce.');
} else {
  writeFileSync(out, text);
  console.error('Wrote engines/torsional-modes/reference/driveline.json');
}
