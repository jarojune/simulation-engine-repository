import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  MC_MODELS,
  MC_START,
  createLattice,
  decodeMonteCarloSnapshot,
  measureAt,
  metropolisAcceptance,
  monteCarlo,
  sweep,
  totals,
} from './monte-carlo.js';
import { defaultParams } from '@simengr/kernel';
import { createRng } from '@simengr/kernel';
import {
  ISING_TC,
  isingDensityOfStates,
  isingEnergyPerSpin,
  isingExact,
  isingSpontaneousMagnetization,
  paramagnet,
} from '@simengr/equations/models/stat-mech';

const RUNS = { numRuns: 60, endOnFailure: true };

describe('Metropolis sampling @concept:ising-model', () => {
  it('every single-spin move satisfies detailed balance: π(a) P(a→b) = π(b) P(b→a) @claim:monte-carlo/detailed-balance', (ctx) => {
    const seed = testSeed(20261210);
    let worst = 0;
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 9 - 1 }),
        fc.integer({ min: 0, max: 8 }),
        fc.constantFrom(0, 1),
        fc.double({ min: 0.2, max: 6, noNaN: true }),
        fc.double({ min: -2, max: 2, noNaN: true }),
        (bits, site, J, kT, h) => {
          const s = createLattice(3, J, kT, h, MC_START.up, createRng(testSeed(1)));
          for (let i = 0; i < 9; i++) s.s[i] = (bits >> i) & 1 ? 1 : -1;
          const Ea = totals(s).E;
          s.s[site] = -s.s[site]! as -1 | 1;
          const Eb = totals(s).E;
          // Each site is proposed with probability 1/N either way, so only acceptance matters.
          const forward = Math.exp(-Ea / kT) * metropolisAcceptance(Eb - Ea, kT);
          const backward = Math.exp(-Eb / kT) * metropolisAcceptance(Ea - Eb, kT);
          expect(Math.abs(forward - backward)).toBeLessThanOrEqual(
            1e-12 * Math.max(forward, backward),
          );
          worst = Math.max(worst, Math.abs(forward - backward) / Math.max(forward, backward));
        },
      ),
      { ...RUNS, seed },
    );
    claim(ctx, { measured: worst, tolerance: 1e-12, seeds: [seed], note: 'relative' });
  });

  it('running energy and magnetization stay equal to a fresh count @claim:monte-carlo/running-totals', (ctx) => {
    const seed = testSeed(3);
    const rng = createRng(seed);
    const s = createLattice(16, 1, 2.3, 0.3, MC_START.random, rng);
    for (let k = 0; k < 200; k++) sweep(s, rng);
    const t = totals(s);
    expect(s.E).toBeCloseTo(t.E, 9);
    expect(s.M).toBe(t.M);
    // toBeCloseTo(x, 9) allows a difference below 5e-10; M must be exact.
    claim(ctx, {
      measured: Math.abs(s.E - t.E) + Math.abs(s.M - t.M),
      tolerance: 5e-10,
      seeds: [seed],
      note: 'J',
    });
  });

  it('a 4×4 lattice samples the exact Boltzmann averages @claim:monte-carlo/exact-4x4', (ctx) => {
    const dos = isingDensityOfStates(4);
    const seed = testSeed(11);
    const rng = createRng(seed);
    let worst = 0;
    for (const [kT, h] of [
      [1.5, 0],
      [2.5, 0],
      [3.5, 0.4],
    ] as const) {
      const s = createLattice(4, 1, kT, h, MC_START.random, rng);
      const p = measureAt(s, kT, h, 2000, 200_000, rng);
      const exact = isingExact(dos, kT, h);
      // Tolerances are about 4 standard errors, measured over ten seeds (the scatter, not a
      // bias: the mean error over seeds is within its own standard error of zero).
      expect(Math.abs(p.e - exact.energy)).toBeLessThan(0.015);
      expect(Math.abs(p.absM - exact.absMagnetization)).toBeLessThan(0.01);
      expect(Math.abs(p.heatCapacity - exact.heatCapacity) / exact.heatCapacity).toBeLessThan(0.1);
      worst = Math.max(
        worst,
        Math.abs(p.e - exact.energy) / 0.015,
        Math.abs(p.absM - exact.absMagnetization) / 0.01,
        Math.abs(p.heatCapacity - exact.heatCapacity) / exact.heatCapacity / 0.1,
      );
    }
    claim(ctx, {
      measured: worst,
      tolerance: 1,
      seeds: [seed],
      statistical: true,
      note: 'largest error as a fraction of its tolerance: 0.015 J in e, 0.01 in ⟨|m|⟩, 10 % in C',
    });
  });
});

describe('Monte Carlo paramagnet @concept:paramagnet-and-negative-temperature', () => {
  it('independent spins in a field reach ⟨m⟩ = tanh(μB/k_BT) @claim:monte-carlo/paramagnet', (ctx) => {
    const seed = testSeed(5);
    const rng = createRng(seed);
    let worst = 0;
    for (const [kT, h] of [
      [1, 0.5],
      [0.5, 1],
      [4, 0.3],
    ] as const) {
      const s = createLattice(32, 0, kT, h, MC_START.random, rng);
      const p = measureAt(s, kT, h, 50, 400, rng);
      expect(Math.abs(p.m - paramagnet(h / kT).magnetization)).toBeLessThan(0.01);
      expect(Math.abs(p.e - -h * paramagnet(h / kT).magnetization)).toBeLessThan(0.01);
      worst = Math.max(
        worst,
        Math.abs(p.m - paramagnet(h / kT).magnetization),
        Math.abs(p.e - -h * paramagnet(h / kT).magnetization),
      );
    }
    claim(ctx, {
      measured: worst,
      tolerance: 0.01,
      seeds: [seed],
      statistical: true,
      note: 'in ⟨m⟩ and ⟨e⟩',
    });
  });
});

describe('Ising model against Onsager @concept:ising-model', () => {
  // One 32 × 32 lattice, heated gradually from the ordered state.
  const seed = testSeed(2026);
  const rng = createRng(seed);
  const s = createLattice(32, 1, 1.5, 0, MC_START.up, rng);
  const temps = [1.5, 1.8, 2.0, 2.1, 2.2, 2.25, 2.3, 2.35, 2.4, 2.5, 2.6, 2.8, 3.0, 3.5];
  const scan = temps.map((kT) => measureAt(s, kT, 0, 600, 3000, rng));
  const at = (kT: number) => scan[temps.indexOf(kT)]!;

  it('well below T_c the magnetization matches Yang’s exact result @claim:monte-carlo/spontaneous-magnetisation', (ctx) => {
    let worst = 0;
    for (const kT of [1.5, 1.8, 2.0]) {
      expect(Math.abs(at(kT).absM - isingSpontaneousMagnetization(kT))).toBeLessThan(0.02);
      worst = Math.max(worst, Math.abs(at(kT).absM - isingSpontaneousMagnetization(kT)));
    }
    claim(ctx, {
      measured: worst,
      tolerance: 0.02,
      seeds: [seed],
      statistical: true,
      note: 'in ⟨|m|⟩',
    });
  });

  it('the energy per spin follows Onsager’s exact curve away from T_c @claim:monte-carlo/onsager-energy', (ctx) => {
    let worst = 0;
    for (const kT of [1.5, 2.0, 2.6, 3.0, 3.5]) {
      expect(Math.abs(at(kT).e - isingEnergyPerSpin(kT))).toBeLessThan(0.02);
      worst = Math.max(worst, Math.abs(at(kT).e - isingEnergyPerSpin(kT)));
    }
    claim(ctx, {
      measured: worst,
      tolerance: 0.02,
      seeds: [seed],
      statistical: true,
      note: 'J per spin',
    });
  });

  it('the magnetization collapses near T_c ≈ 2.269 J/k_B @claim:monte-carlo/critical-temperature', (ctx) => {
    expect(at(2.0).absM).toBeGreaterThan(0.85);
    expect(at(2.6).absM).toBeLessThan(0.3);
    expect(at(3.5).absM).toBeLessThan(0.1);
    // Halfway down between ordered and disordered somewhere within 0.15 J/k_B of T_c.
    const half = temps.find((kT) => at(kT).absM < 0.5)!;
    expect(Math.abs(half - ISING_TC)).toBeLessThan(0.15);
    claim(ctx, {
      measured: half - ISING_TC,
      tolerance: 0.15,
      seeds: [seed],
      statistical: true,
      note: 'first scan temperature with ⟨|m|⟩ < 0.5, from T_c, J/k_B',
    });
  });

  it('the modified susceptibility χ′ and the heat capacity peak near T_c @claim:monte-carlo/critical-peaks', (ctx) => {
    const peak = (f: (p: (typeof scan)[number]) => number) =>
      scan.reduce((a, b) => (f(b) > f(a) ? b : a)).kT;
    expect(Math.abs(peak((p) => p.susceptibility) - ISING_TC)).toBeLessThan(0.2);
    expect(Math.abs(peak((p) => p.heatCapacity) - ISING_TC)).toBeLessThan(0.2);
    const worst = Math.max(
      Math.abs(peak((p) => p.susceptibility) - ISING_TC),
      Math.abs(peak((p) => p.heatCapacity) - ISING_TC),
    );
    claim(ctx, {
      measured: worst,
      tolerance: 0.2,
      seeds: [seed],
      statistical: true,
      note: 'J/k_B',
    });
  });
});

describe('Monte Carlo engine', () => {
  it('is reproducible from its seed and round-trips its snapshot', () => {
    const p = { ...defaultParams(monteCarlo.params), L: 16 };
    const run = () => {
      const rng = createRng(testSeed(9));
      const st = monteCarlo.init(p, rng);
      monteCarlo.step(st, p, 20, rng);
      return monteCarlo.observe(st, p);
    };
    expect(run()).toEqual(run());
    const rng = createRng(testSeed(9));
    const st = monteCarlo.init(p, rng);
    const snap = decodeMonteCarloSnapshot(monteCarlo.snapshot!(st));
    expect(snap.L).toBe(16);
    expect(snap.spins.length).toBe(256);
    expect(snap.m).toBeCloseTo(monteCarlo.observe(st, p).m, 6);
  });

  it('reconfigures temperature and field in place, but not the lattice size', () => {
    const p = defaultParams(monteCarlo.params);
    const rng = createRng(testSeed(1));
    const st = monteCarlo.init(p, rng);
    expect(monteCarlo.reconfigure!(st, p, { ...p, kT: 3, h: 0.5 }, rng)).toBe(true);
    expect(st.kT).toBe(3);
    expect(st.E).toBeCloseTo(totals(st).E, 9);
    expect(monteCarlo.reconfigure!(st, p, { ...p, L: 32 }, rng)).toBe(false);
    expect(monteCarlo.reconfigure!(st, p, { ...p, model: MC_MODELS.paramagnet }, rng)).toBe(true);
    expect(st.J).toBe(0);
  });

  it('actions set the ordered and random states, and flipping all spins keeps the zero-field energy', () => {
    const p = defaultParams(monteCarlo.params);
    const rng = createRng(testSeed(4));
    const st = monteCarlo.init(p, rng);
    monteCarlo.actions!.allUp!(st, p, rng);
    expect(monteCarlo.observe(st, p).m).toBe(1);
    expect(monteCarlo.observe(st, p).e).toBe(-2);
    monteCarlo.actions!.randomize!(st, p, rng);
    expect(Math.abs(monteCarlo.observe(st, p).m)).toBeLessThan(0.1);
    const e = st.E;
    monteCarlo.actions!.flipAll!(st, p, rng);
    expect(st.E).toBeCloseTo(e, 9);
  });
});
