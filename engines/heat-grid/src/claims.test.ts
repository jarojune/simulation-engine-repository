/**
 * Claims added in phase 2 for a claim class that applies to Heat Grid but had no test
 * (docs/phase-2-plan.md, step 4). They carry no @concept tag, so thermo-explore's Verified
 * panels do not count them.
 */

import { claim } from '@simengr/verify/conformance';
import { describe, expect, it } from 'vitest';
import { HEAT_MATERIALS, type Material } from './heat-grid.js';

/**
 * Properties at 300 K from Bergman, Lavine, Incropera and DeWitt, Fundamentals of Heat and
 * Mass Transfer, 7th ed. (bibliography key `incropera`): Table A.1 for pure copper and pure
 * aluminium, Table A.6 for saturated liquid water (ρ = 1/v_f), Table A.4 for air at 1 atm.
 *
 * Only these four are claimed. Steel, brick, glass, wood and foam stand for classes of
 * materials whose properties vary by tens of percent between grades and sources; MODEL.md
 * lists them as typical values.
 */
const INCROPERA_300K: Record<string, Pick<Material, 'k' | 'rho' | 'c'>> = {
  copper: { k: 401, rho: 8933, c: 385 },
  aluminium: { k: 237, rho: 2702, c: 903 },
  water: { k: 0.613, rho: 997, c: 4179 },
  air: { k: 0.0263, rho: 1.1614, c: 1007 },
};

describe('Heat Grid: reference data', () => {
  it('copper, aluminium, water and air have the handbook properties at 300 K, within 5 % @claim:heat-grid/material-properties', (ctx) => {
    let worst = 0;
    for (const [id, ref] of Object.entries(INCROPERA_300K)) {
      const m = HEAT_MATERIALS.find((x) => x.id === id)!;
      for (const key of ['k', 'rho', 'c'] as const) {
        const err = Math.abs(m[key] - ref[key]) / ref[key];
        expect(err, `${id} ${key}`).toBeLessThan(0.05);
        worst = Math.max(worst, err);
      }
    }
    claim(ctx, { measured: worst, tolerance: 0.05, note: 'largest relative difference' });
  });
});
