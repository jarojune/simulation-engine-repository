import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  ISING_TC,
  barometricBins,
  barometricMeanHeight,
  barometricRatio,
  boltzmannQuanta,
  reservoirBoltzmannFactor,
  canonical,
  debye,
  debyeT3,
  diatomicHeatCapacity,
  einsteinSolid3d,
  ellipticK,
  isingDensityOfStates,
  isingEnergyPerSpin,
  isingExact,
  isingSpontaneousMagnetization,
  oscillator,
  paramagnet,
  paramagnetState,
  paramagnetTemperatureStirling,
  rotor,
  twoLevel,
  type Level,
} from './stat-mech.js';
import { sharedQuanta } from './einstein-solid.js';
import { lnBinomial } from '@simengr/kernel';

const RUNS = { seed: 20261210, numRuns: 100, endOnFailure: true };

/** Random level schemes: up to 8 levels, energies in [0, 10], degeneracies 1–5. */
const levelsArb = fc
  .array(
    fc.record({
      E: fc.double({ min: 0, max: 10, noNaN: true }),
      g: fc.integer({ min: 1, max: 5 }),
    }),
    { minLength: 1, maxLength: 8 },
  )
  .map((ls) => ls as Level[]);
const kTArb = fc.double({ min: 0.05, max: 20, noNaN: true });

const rel = (a: number, b: number) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-300);

describe('the Boltzmann distribution @concept:boltzmann-distribution', () => {
  it('a small system touching a big reservoir: P(n+1)/P(n) → e^{−ε/kT} as the reservoir grows', () => {
    // One oscillator sharing q quanta with N_R reservoir oscillators. The reservoir's
    // temperature follows from its energy per oscillator: kT/ε = 1/ln(1 + N_R/q).
    const errors: number[] = [];
    for (const NR of [50, 500, 5000]) {
      const q = NR; // one quantum per oscillator: kT/ε = 1/ln 2
      const d = sharedQuanta(1, NR, q);
      const expected = Math.exp(-Math.log(1 + NR / q));
      const ratio = d.probability[3]! / d.probability[2]!;
      errors.push(Math.abs(ratio - expected));
    }
    // The error shrinks roughly as 1/N_R.
    expect(errors[1]!).toBeLessThan(errors[0]! / 5);
    expect(errors[2]!).toBeLessThan(errors[1]! / 5);
    expect(errors[2]!).toBeLessThan(2e-3);
  });

  it('populations are Boltzmann factors over Z, and sum to 1', () => {
    fc.assert(
      fc.property(levelsArb, kTArb, (levels, kT) => {
        const c = canonical(levels, kT);
        const sum = c.populations.reduce((a, b) => a + b, 0);
        expect(sum).toBeCloseTo(1, 12);
        levels.forEach((l, i) => {
          const p = (l.g * Math.exp(-l.E / kT)) / c.Z;
          expect(Math.abs(c.populations[i]! - p)).toBeLessThan(1e-12);
        });
      }),
      RUNS,
    );
  });

  it('a level that is higher by ΔE is less populated by e^{−ΔE/kT} per state', () => {
    fc.assert(
      fc.property(levelsArb, kTArb, (levels, kT) => {
        const c = canonical(levels, kT);
        const [a, b] = [0, levels.length - 1];
        const perStateA = c.populations[a]! / levels[a]!.g;
        const perStateB = c.populations[b]! / levels[b]!.g;
        const expected = Math.exp(-(levels[b]!.E - levels[a]!.E) / kT);
        if (perStateA > 1e-200 && perStateB > 1e-200)
          expect(rel(perStateB / perStateA, expected)).toBeLessThan(1e-9);
      }),
      RUNS,
    );
  });

  it('the barometric formula halves the density every k_BT ln 2 / mg of height', () => {
    expect(barometricRatio(Math.LN2, 1)).toBeCloseTo(0.5, 14);
    expect(barometricRatio(0, 3)).toBe(1);
  });
});

describe('the partition function @concept:partition-function', () => {
  it('⟨E⟩ = −∂ln Z/∂β, checked by finite differences', () => {
    fc.assert(
      fc.property(levelsArb, kTArb, (levels, kT) => {
        const beta = 1 / kT;
        const h = 1e-5 * beta;
        const lnZ = (b: number) => canonical(levels, 1 / b).lnZ;
        const fd = -(lnZ(beta + h) - lnZ(beta - h)) / (2 * h);
        const scale = Math.max(...levels.map((l) => Math.abs(l.E)), 1);
        expect(Math.abs(fd - canonical(levels, kT).energy) / scale).toBeLessThan(1e-6);
      }),
      RUNS,
    );
  });

  it('C = ∂⟨E⟩/∂T equals the energy fluctuations (⟨E²⟩ − ⟨E⟩²)/k_BT²', () => {
    fc.assert(
      fc.property(levelsArb, kTArb, (levels, kT) => {
        const h = 1e-5 * kT;
        const fd = (canonical(levels, kT + h).energy - canonical(levels, kT - h).energy) / (2 * h);
        expect(Math.abs(fd - canonical(levels, kT).heatCapacity)).toBeLessThan(1e-5);
      }),
      RUNS,
    );
  });

  it('S = −∂F/∂T, and F = U − TS', () => {
    fc.assert(
      fc.property(levelsArb, kTArb, (levels, kT) => {
        const c = canonical(levels, kT);
        const h = 1e-5 * kT;
        const fd = -(canonical(levels, kT + h).free - canonical(levels, kT - h).free) / (2 * h);
        expect(Math.abs(fd - c.entropy)).toBeLessThan(1e-5);
        expect(Math.abs(c.free - (c.energy - kT * c.entropy))).toBeLessThan(
          1e-9 * (1 + Math.abs(c.free)),
        );
      }),
      RUNS,
    );
  });

  it('two-level closed forms match the direct sum', () => {
    for (const t of [0.05, 0.2, 0.4167, 1, 3, 50]) {
      const c = canonical(
        [
          { E: 0, g: 1 },
          { E: 1, g: 1 },
        ],
        t,
      );
      const f = twoLevel(t);
      expect(rel(f.Z, c.Z)).toBeLessThan(1e-12);
      expect(Math.abs(f.energy - c.energy)).toBeLessThan(1e-12);
      expect(Math.abs(f.heatCapacity - c.heatCapacity)).toBeLessThan(1e-12);
      expect(Math.abs(f.entropy - c.entropy)).toBeLessThan(1e-12);
    }
  });

  it('the two-level heat capacity peaks (Schottky anomaly) at k_BT ≈ 0.417 ε, C ≈ 0.439 k_B', () => {
    let best = { t: 0, c: 0 };
    for (let t = 0.2; t < 1; t += 1e-4) {
      const c = twoLevel(t).heatCapacity;
      if (c > best.c) best = { t, c };
    }
    expect(best.t).toBeCloseTo(0.4168, 3);
    expect(best.c).toBeCloseTo(0.4392, 3);
  });

  it('the harmonic oscillator matches the sum over its ladder of levels', () => {
    const ladder = Array.from({ length: 400 }, (_, n) => ({ E: n, g: 1 }));
    for (const t of [0.1, 0.5, 1, 4]) {
      const c = canonical(ladder, t);
      const o = oscillator(t);
      expect(Math.abs(c.energy - o.energy)).toBeLessThan(1e-10);
      expect(Math.abs(c.heatCapacity - o.heatCapacity)).toBeLessThan(1e-10);
      expect(Math.abs(c.entropy - o.entropy)).toBeLessThan(1e-10);
    }
  });

  it('at low T only the ground level is occupied: S → k_B ln g₀', () => {
    const c = canonical(
      [
        { E: 0, g: 3 },
        { E: 1, g: 7 },
      ],
      0.01,
    );
    expect(c.entropy).toBeCloseTo(Math.log(3), 10);
    expect(c.populations[0]).toBeCloseTo(1, 12);
  });

  it('at high T every state is equally likely: S → k_B ln(total number of states)', () => {
    const c = canonical(
      [
        { E: 0, g: 3 },
        { E: 1, g: 7 },
      ],
      1e6,
    );
    expect(c.entropy).toBeCloseTo(Math.log(10), 5);
  });
});

describe('equipartition and freeze-out @concept:equipartition-and-freeze-out', () => {
  it('a hot oscillator holds k_BT (two quadratic terms); a cold one freezes out', () => {
    expect(oscillator(100).heatCapacity).toBeCloseTo(1, 4);
    expect(oscillator(100).energy + 0.5).toBeCloseTo(100, 2); // ⟨E⟩ ≈ kT − ħω/2 above the ground state
    expect(oscillator(0.05).heatCapacity).toBeLessThan(1e-6);
  });

  it('a hot rotor holds k_BT (two rotation axes); a cold one freezes out', () => {
    expect(rotor(50).heatCapacity).toBeCloseTo(1, 3);
    expect(rotor(0.05).heatCapacity).toBeLessThan(1e-12);
  });

  it('a diatomic gas steps 3/2 → 5/2 → 7/2 as rotation and vibration switch on', () => {
    const thetaRot = 10;
    const thetaVib = 3000;
    expect(diatomicHeatCapacity(1, thetaRot, thetaVib).total).toBeCloseTo(1.5, 3);
    expect(diatomicHeatCapacity(300, thetaRot, thetaVib).total).toBeCloseTo(2.5, 2);
    expect(diatomicHeatCapacity(1e6, thetaRot, thetaVib).total).toBeCloseTo(3.5, 2);
  });

  it('Einstein and Debye solids reach Dulong–Petit, C → 3Nk_B, when hot', () => {
    expect(einsteinSolid3d(50).heatCapacity).toBeCloseTo(3, 3);
    expect(debye(50).heatCapacity).toBeCloseTo(3, 3);
    expect(debye(50).energy).toBeCloseTo(3 * 50 - 9 / 8, 2); // U = 3NkT − (9/8)Nkθ_D (zero point excluded)
  });

  it('the Debye solid follows the T³ law when cold; the Einstein solid falls exponentially', () => {
    for (const t of [0.005, 0.01, 0.02]) {
      expect(rel(debye(t).heatCapacity, debyeT3(t))).toBeLessThan(1e-6);
    }
    // At T = θ/20 the exponential Einstein curve is far below Debye's power law.
    expect(einsteinSolid3d(0.05).heatCapacity).toBeLessThan(debye(0.05).heatCapacity / 1000);
  });

  it('Debye entropy is ∫C/T dT (third law: S(0) = 0)', () => {
    const t = 0.7;
    const n = 4000;
    let s = 0;
    for (let i = 0; i < n; i++) {
      const a = (t * (i + 0.5)) / n;
      s += (debye(a).heatCapacity / a) * (t / n);
    }
    expect(debye(t).entropy).toBeCloseTo(s, 4);
  });
});

describe('the two-state paramagnet @concept:paramagnet-and-negative-temperature', () => {
  it('Ω(N, N↑) counts the ways to choose which spins point up', () => {
    // N = 4: Ω = 1, 4, 6, 4, 1
    expect([0, 1, 2, 3, 4].map((k) => Math.round(Math.exp(paramagnetState(4, k).lnOmega)))).toEqual(
      [1, 4, 6, 4, 1],
    );
  });

  it('canonical averages from exact counting match tanh', () => {
    const N = 40;
    for (const x of [0.1, 0.7, 2]) {
      // Boltzmann-weight every macrostate N↑ by Ω e^{−U/kT}, U = −μB(2N↑ − N).
      const lw = Array.from({ length: N + 1 }, (_, k) => lnBinomial(N, k) + x * (2 * k - N));
      const max = Math.max(...lw);
      const w = lw.map((v) => Math.exp(v - max));
      const Z = w.reduce((a, b) => a + b, 0);
      const m = w.reduce((s, wk, k) => s + (wk * (2 * k - N)) / N, 0) / Z;
      expect(m).toBeCloseTo(paramagnet(x).magnetization, 12);
    }
  });

  it('Curie’s law: at high temperature M ≈ Nμ²B/k_BT', () => {
    for (const x of [1e-3, 1e-2]) expect(rel(paramagnet(x).magnetization, x)).toBeLessThan(x * x);
  });

  it('S(U) is symmetric and peaks at U = 0; the slope 1/T is negative above it', () => {
    const N = 100;
    const S = (k: number) => paramagnetState(N, k).lnOmega;
    for (let k = 0; k <= N; k++) expect(S(k)).toBeCloseTo(S(N - k), 10);
    expect(S(50)).toBeGreaterThan(S(49));
    // More spins against the field than along it (N↑ < N/2, U > 0): negative temperature.
    expect(paramagnetState(N, 30).temperature).toBeLessThan(0);
    expect(paramagnetState(N, 70).temperature).toBeGreaterThan(0);
    expect(paramagnetState(N, 50).temperature).toBe(Infinity);
  });

  it('the counting temperature approaches the Stirling form 2μB/(k_B ln(N↑/N↓)) for large N', () => {
    const N = 1e6;
    const exact = paramagnetState(N, 0.7 * N).temperature;
    expect(rel(exact, paramagnetTemperatureStirling(N, 0.7 * N))).toBeLessThan(1e-5);
  });

  it('a negative-temperature system is hotter than any positive one: heat flows out of it', () => {
    // Two paramagnets of equal N, one at N↑ = 0.3N (T < 0), one at 0.8N (T > 0). Moving a
    // unit of energy from the first to the second raises the total entropy.
    const N = 1000;
    const S = (k: number) => paramagnetState(N, k).lnOmega;
    const before = S(300) + S(800);
    const after = S(301) + S(799); // first loses 2μB of energy, second gains it
    expect(after).toBeGreaterThan(before);
  });

  it('per-spin canonical entropy runs from ln 2 (hot) to 0 (cold)', () => {
    expect(paramagnet(1e-6).entropy).toBeCloseTo(Math.LN2, 10);
    expect(paramagnet(40).entropy).toBeLessThan(1e-30);
  });
});

describe('the Ising model @concept:ising-model', () => {
  const dos2 = isingDensityOfStates(2);
  const dos4 = isingDensityOfStates(4);

  it('enumeration counts every state once', () => {
    expect(dos4.entries.reduce((s, e) => s + e.g, 0)).toBe(2 ** 16);
  });

  it('a 2×2 periodic lattice matches its hand-computed partition function', () => {
    // On a 2×2 torus each pair of neighbours is joined twice: E = −2J × (number of aligned
    // bonds − anti-aligned bonds) over 4 distinct bonds. All up or all down: E = −8J (2 states);
    // checkerboard: E = +8J (2 states); the other 12 states have E = 0.
    const byE = new Map<number, number>();
    for (const e of dos2.entries) byE.set(e.E, (byE.get(e.E) ?? 0) + e.g);
    expect(byE.get(-8)).toBe(2);
    expect(byE.get(8)).toBe(2);
    expect(byE.get(0)).toBe(12);
    const t = 3;
    const Z = 2 * Math.exp(8 / t) + 2 * Math.exp(-8 / t) + 12;
    const U = (2 * -8 * Math.exp(8 / t) + 2 * 8 * Math.exp(-8 / t)) / Z;
    expect(isingExact(dos2, t).energy).toBeCloseTo(U / 4, 12);
  });

  it('a field tilts the magnetization; zero field leaves ⟨M⟩ = 0 by symmetry', () => {
    expect(isingExact(dos4, 2, 0).magnetization).toBeCloseTo(0, 12);
    expect(isingExact(dos4, 2, 0.5).magnetization).toBeGreaterThan(0.5);
    expect(isingExact(dos4, 2, -0.5).magnetization).toBeLessThan(-0.5);
  });

  it('Onsager’s T_c = 2J/(k_B ln(1 + √2)) ≈ 2.269 J/k_B', () => {
    expect(ISING_TC).toBeCloseTo(2.269_185_314_213_022, 14);
    // At T_c, sinh(2J/k_BT_c) = 1.
    expect(Math.sinh(2 / ISING_TC)).toBeCloseTo(1, 14);
  });

  it('Yang’s spontaneous magnetization: 1 when cold, 0 from T_c up', () => {
    // Low-T expansion: one flipped spin costs 8J, so m ≈ 1 − 2e^{−8J/k_BT}.
    const t = 0.5;
    expect(1 - isingSpontaneousMagnetization(t)).toBeCloseTo(2 * Math.exp(-8 / t), 9);
    expect(isingSpontaneousMagnetization(ISING_TC)).toBe(0);
    expect(isingSpontaneousMagnetization(3)).toBe(0);
    // Near T_c it vanishes as (T_c − T)^{1/8}: β = 1/8.
    const m1 = isingSpontaneousMagnetization(ISING_TC * (1 - 1e-4));
    const m2 = isingSpontaneousMagnetization(ISING_TC * (1 - 1e-6));
    expect(Math.log(m1 / m2) / Math.log(100)).toBeCloseTo(1 / 8, 2);
  });

  it('Onsager’s energy: −2J per spin when cold, −√2 J at T_c, → 0 when hot', () => {
    expect(isingEnergyPerSpin(0.3)).toBeCloseTo(-2, 6);
    expect(isingEnergyPerSpin(ISING_TC)).toBeCloseTo(-Math.SQRT2, 10);
    expect(isingEnergyPerSpin(ISING_TC * (1 + 1e-9))).toBeCloseTo(-Math.SQRT2, 6);
    expect(Math.abs(isingEnergyPerSpin(1000))).toBeLessThan(3e-3);
    // High-T series: u ≈ −2 tanh(J/kT) per spin, with corrections of order (J/kT)².
    expect(isingEnergyPerSpin(50) / (-2 * Math.tanh(1 / 50))).toBeCloseTo(1, 2);
    expect(isingEnergyPerSpin(500) / (-2 * Math.tanh(1 / 500))).toBeCloseTo(1, 4);
  });

  it('the elliptic integral K agrees with known values', () => {
    expect(ellipticK(0)).toBeCloseTo(Math.PI / 2, 14);
    expect(ellipticK(Math.SQRT1_2)).toBeCloseTo(1.854_074_677_301_372, 13);
  });

  it('a 4×4 lattice orders when cold and disorders when hot', () => {
    expect(isingExact(dos4, 1).absMagnetization).toBeGreaterThan(0.99);
    expect(isingExact(dos4, 1).energy).toBeCloseTo(-2, 2);
    expect(isingExact(dos4, 20).absMagnetization).toBeLessThan(0.3);
  });
});

describe('Boltzmann distribution helpers @concept:boltzmann-distribution', () => {
  it('barometric slices sum to 1, fall by e^{−Δy/H} from one to the next, and are even without gravity', () => {
    const bins = barometricBins(70, 20, 7);
    expect(bins.reduce((a, b) => a + b)).toBeCloseTo(1, 12);
    for (let i = 1; i < 7; i++) expect(bins[i]! / bins[i - 1]!).toBeCloseTo(Math.exp(-10 / 20), 12);
    expect(barometricBins(70, Infinity, 7).every((b) => Math.abs(b - 1 / 7) < 1e-15)).toBe(true);
  });

  it('mean height: H for a tall column, L/2 without gravity, and the integral in between', () => {
    expect(barometricMeanHeight(1e6, 3)).toBeCloseTo(3, 9);
    expect(barometricMeanHeight(10, Infinity)).toBe(5);
    expect(barometricMeanHeight(10, 1e9)).toBeCloseTo(5, 6);
    // ∫ y e^{−y/H} dy / ∫ e^{−y/H} dy over [0, L] by the midpoint rule.
    const L = 7,
      H = 2.5,
      n = 20000;
    let num = 0,
      den = 0;
    for (let i = 0; i < n; i++) {
      const y = ((i + 0.5) * L) / n;
      num += y * Math.exp(-y / H);
      den += Math.exp(-y / H);
    }
    expect(barometricMeanHeight(L, H)).toBeCloseTo(num / den, 6);
  });

  it('boltzmannQuanta: normalized, mean Nx/(1 − x), and for one oscillator the bare Boltzmann factor', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 6 }), fc.double({ min: 0.05, max: 0.8 }), (N, x) => {
        const P = boltzmannQuanta(N, x, 400);
        const sum = P.reduce((a, b) => a + b);
        const mean = P.reduce((a, p, k) => a + k * p, 0);
        expect(sum).toBeCloseTo(1, 9);
        expect(mean).toBeCloseTo((N * x) / (1 - x), 7);
      }),
      RUNS,
    );
    const P = boltzmannQuanta(1, 0.3, 10);
    for (let k = 1; k <= 10; k++) expect(P[k]! / P[k - 1]!).toBeCloseTo(0.3, 12);
  });

  it('a small solid against a big one: exact counting approaches the Boltzmann distribution', () => {
    for (const NA of [1, 2, 4]) {
      const exact = sharedQuanta(NA, 20000, 30000).probability;
      const x = reservoirBoltzmannFactor(NA + 20000, 30000);
      const b = boltzmannQuanta(NA, x, 30);
      for (let k = 0; k <= 30; k++) expect(exact[k]!).toBeCloseTo(b[k]!, 4);
    }
  });
});
