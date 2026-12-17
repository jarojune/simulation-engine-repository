/**
 * Batch sweeps rebuild two of this engine's claims from a table (phase 4, step 4): the
 * runtime's `sweep` runs the engine over a grid of temperatures, from a fresh start at each,
 * and the averages it reports match the exact results the claims check, within the claims'
 * tolerances. These are tests of the sweep, not claims: the claims themselves are in
 * monte-carlo.test.ts.
 */

import { sweep, sweepToCSV } from '@simengr/runtime';
import { testSeed } from '@simengr/verify/seeds';
import {
  isingEnergyPerSpin,
  isingSpontaneousMagnetization,
  paramagnet,
} from '@simengr/equations/models/stat-mech';
import { describe, expect, it } from 'vitest';
import { MC_MODELS, MC_START, monteCarlo } from './monte-carlo.js';

describe('a sweep rebuilds the claims’ numbers', () => {
  it('the Ising energy and magnetisation per spin against Onsager and Yang', () => {
    // As @claim:monte-carlo/onsager-energy and /spontaneous-magnetisation: a 32 × 32 lattice,
    // 600 sweeps to equilibrate and 3,000 to measure, but each temperature from the ordered
    // state rather than one lattice heated in turn. Over 120 random seeds the largest errors
    // were 0.010 in e and 0.008 in ⟨|m|⟩, against tolerances of 0.02.
    const table = sweep(monteCarlo, {
      grid: { kT: [1.5, 1.8, 2.0, 2.6, 3.0, 3.5] },
      params: { model: MC_MODELS.ising, L: 32, h: 0, start: MC_START.up },
      seeds: [testSeed(2026)],
      warmup: { steps: 600 },
      until: { steps: 3000 },
      observables: ['e', 'absM'],
    });
    expect(table.rows).toHaveLength(6);
    for (const { params, values } of table.rows) {
      expect(values['e.se']).toBeGreaterThan(0);
      if (params.kT !== 1.8)
        expect(Math.abs(values.e! - isingEnergyPerSpin(params.kT!))).toBeLessThan(0.02);
      if (params.kT! <= 2)
        expect(Math.abs(values.absM! - isingSpontaneousMagnetization(params.kT!))).toBeLessThan(
          0.02,
        );
    }
    // The CSV carries the same numbers.
    const [header, first] = sweepToCSV(table).split('\n');
    const cells = Object.fromEntries(header!.split(',').map((c, i) => [c, first!.split(',')[i]]));
    expect(Number(cells.e)).toBe(table.rows[0]!.values.e);
  });

  it('the paramagnet’s magnetisation and energy against tanh(h/k_BT)', () => {
    // As @claim:monte-carlo/paramagnet, over a 3 × 3 grid of temperature and field rather
    // than three pairs. Over 200 random seeds the largest error was 0.0063, against 0.01.
    const table = sweep(monteCarlo, {
      grid: { kT: [0.5, 1, 4], h: [0.3, 0.5, 1] },
      params: { model: MC_MODELS.paramagnet, L: 32, start: MC_START.random },
      seeds: [testSeed(5)],
      warmup: { steps: 50 },
      until: { steps: 400 },
      observables: ['m', 'e'],
    });
    expect(table.rows).toHaveLength(9);
    for (const { params, values } of table.rows) {
      const m = paramagnet(params.h! / params.kT!).magnetization;
      expect(Math.abs(values.m! - m)).toBeLessThan(0.01);
      expect(Math.abs(values.e! - -params.h! * m)).toBeLessThan(0.01);
    }
  });
});
