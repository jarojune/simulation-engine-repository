/**
 * Vitest global setup for random seeds (P3-D7). With `SIMENGR_SEEDS=random` and no
 * `SIMENGR_SEED_BASE`, it draws a base, prints it, and sets it for the test workers, so every
 * test file in the run uses the same base. Add it to an engine's Vitest config:
 *
 *   test: { globalSetup: ['@simengr/verify/seed-setup'] }
 */

import { randomInt } from 'node:crypto';
import { seedMode } from './seeds.js';

export default function setup(): void {
  const env = process.env;
  if (env.SIMENGR_SEEDS === 'random' && !env.SIMENGR_SEED_BASE) {
    const base = randomInt(0, 0x1_0000_0000);
    env.SIMENGR_SEED_BASE = String(base);
    console.log(
      `Random seeds from base ${base}. To run these seeds again: SIMENGR_SEEDS=random SIMENGR_SEED_BASE=${base}`,
    );
  }
  seedMode(env); // fail here, once, on a value testSeed would reject
}
