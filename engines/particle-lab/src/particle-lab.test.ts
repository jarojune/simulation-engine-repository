/**
 * Particle Lab v1: conservation, reproducibility, and the kinetic-theory claims the Unit 1
 * pages make. Statistical tests use fixed seeds, so they are deterministic.
 * Tags (@concept:…) map tests to the concept pages' "Verified" panels.
 */

import { describe, expect, it } from 'vitest';
import {
  type ParticleLabParams,
  type ParticleLabState,
  particleLab,
  particleSpeeds,
  particleLabPressureTheory,
  smoothedImpulse,
  pressureFromImpulse,
  totalMomentum,
  decodeParticleSnapshot,
  NOBLE_GAS_MASS_U,
  PARTICLE_LAB_UNITS,
  SNAPSHOT_HEADER,
  WALLS,
} from './particle-lab.js';
import { defaultParams } from '@simengr/kernel';
import { createRng } from '@simengr/kernel';
import { blockAverage, ksTest, variance } from '@simengr/kernel';
import { DIM } from '@simengr/kernel';
import { speedCdf } from '@simengr/equations/models/maxwell-boltzmann';
import { ARGON } from '@simengr/kernel';
import { k_B, m_u } from '@simengr/kernel/constants';
import { barometricBins, barometricMeanHeight } from '@simengr/equations/models/stat-mech';
import { ljBoyleTemperature } from '@simengr/equations/models/real-gas';

const U = PARTICLE_LAB_UNITS;

function run(s: ParticleLabState, p: ParticleLabParams, steps: number, seed = 0) {
  const rng = createRng(seed);
  const dt = particleLab.timestep(p);
  for (let i = 0; i < steps; i++) particleLab.step(s, p, dt, rng);
}

/**
 * Measure pressure in independent replicas (different seeds). Replica means are truly
 * independent, so their spread gives an honest error bar. (Block averaging within one run
 * overstates the error here: wall hits are anti-correlated over a box-crossing time.)
 */
function measurePressure(p: ParticleLabParams, seeds: readonly number[], steps = 40_000) {
  const replicas = seeds.map((seed) => {
    const s = particleLab.init(p, createRng(seed));
    run(s, p, 5_000);
    const a = particleLab.observe(s, p);
    let Tsum = 0;
    for (let k = 0; k < 100; k++) {
      run(s, p, steps / 100);
      Tsum += particleLab.observe(s, p).T;
    }
    const b = particleLab.observe(s, p);
    return {
      P: pressureFromImpulse(b.impulse - a.impulse, b.t - a.t, b.perimeter),
      T: Tsum / 100,
      N: b.N,
      A: b.A,
    };
  });
  const Ps = replicas.map((r) => r.P);
  const mean = Ps.reduce((x, y) => x + y, 0) / Ps.length;
  const stdErr = Ps.length > 1 ? Math.sqrt(variance(Ps) / Ps.length) : NaN;
  const T = replicas.reduce((x, r) => x + r.T, 0) / replicas.length;
  const { N, A } = replicas[0]!;
  const { ideal, corrected } = particleLabPressureTheory({ N, T, A });
  return { mean, stdErr, ideal, corrected };
}

const base = defaultParams(particleLab.params);

describe('Particle Lab: mechanics', () => {
  it('smoothed impulse differs from the raw wall impulse by at most the momentum in flight', () => {
    const p = { ...base, N: 120 };
    const rng = createRng(4);
    const s = particleLab.init(p, rng);
    const dt = particleLab.timestep(p);
    for (let k = 0; k < 200; k++) {
      for (let i = 0; i < 50; i++) particleLab.step(s, p, dt, rng);
      let bound = 0;
      for (let i = 0; i < s.n; i++) bound += 2 * (Math.abs(s.vx[i]!) + Math.abs(s.vy[i]!));
      const gap = smoothedImpulse(s) - s.impulse;
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThanOrEqual(bound);
    }
    // Bounded, while the impulse itself grows without bound: both give the same long-run pressure.
  });

  it('is reproducible from a seed', () => {
    const a = particleLab.init(base, createRng(5));
    const b = particleLab.init(base, createRng(5));
    run(a, base, 500);
    run(b, base, 500);
    expect(particleLab.observe(a, base)).toEqual(particleLab.observe(b, base));
    const c = particleLab.init(base, createRng(6));
    run(c, base, 500);
    expect(particleLab.observe(c, base).E).not.toEqual(particleLab.observe(a, base).E);
  });

  it('conserves total energy (velocity Verlet, elastic walls) @concept:particles-in-a-box', () => {
    for (const T of [100, 300, 1200]) {
      const p = { ...base, T };
      const s = particleLab.init(p, createRng(11));
      const E0 = particleLab.observe(s, p).E;
      run(s, p, 20_000);
      // Not a drift: the error fluctuates, with rare jumps of ~1e-3 in unusually hard collisions.
      expect(Math.abs(particleLab.observe(s, p).E - E0) / E0).toBeLessThan(2e-3);
    }
  });

  it('keeps every particle inside the box', () => {
    const p = { ...base, T: 1200, N: 400, L: U.toSI(30, DIM.length) };
    const s = particleLab.init(p, createRng(3));
    run(s, p, 5_000);
    for (let i = 0; i < s.n; i++) {
      expect(s.x[i]).toBeGreaterThanOrEqual(0);
      expect(s.x[i]).toBeLessThanOrEqual(s.L);
      expect(s.y[i]).toBeGreaterThanOrEqual(0);
      expect(s.y[i]).toBeLessThanOrEqual(s.L);
    }
  });

  it('reconfigures: heating sets T exactly, resizing keeps T, a new N needs a fresh start', () => {
    const rng = createRng(1);
    const s = particleLab.init(base, rng);
    run(s, base, 1000);
    const hot = { ...base, T: 600 };
    expect(particleLab.reconfigure!(s, base, hot, rng)).toBe(true);
    expect(particleLab.observe(s, hot).T).toBeCloseTo(600, 9);
    const big = { ...hot, L: base.L * 1.1 };
    expect(particleLab.reconfigure!(s, hot, big, rng)).toBe(true);
    expect(particleLab.observe(s, big).T).toBeCloseTo(600, 9);
    expect(particleLab.observe(s, big).A).toBeCloseTo(big.L * big.L, 30);
    expect(particleLab.reconfigure!(s, big, { ...big, N: 100 }, rng)).toBe(false);
  });

  it('snapshots carry the header, (x, y, vx, vy) per particle and recent wall hits', () => {
    const rng = createRng(2);
    const s = particleLab.init(base, rng);
    const first = decodeParticleSnapshot(particleLab.snapshot!(s));
    expect(first.L).toBeCloseTo(s.L, 4);
    expect(first.n).toBe(s.n);
    expect(first.mass).toBeCloseTo(1, 6);
    expect(first.diameter).toBeCloseTo(1, 6);
    expect(first.walls).toBe(WALLS.reflecting);
    expect(first.particles.length).toBe(4 * s.n);
    expect(first.particles[2]).toBeCloseTo(s.vx[0]!, 4);
    expect(first.hits.length).toBe(0);
    run(s, base, 400);
    const buf = particleLab.snapshot!(s);
    const later = decodeParticleSnapshot(buf);
    expect(later.hits.length).toBeGreaterThan(0);
    expect(buf.length).toBe(SNAPSHOT_HEADER + 4 * s.n + later.hits.length);
    for (let k = 0; k < later.hits.length; k += 3) {
      const onWall = [later.hits[k]!, later.hits[k + 1]!].some(
        (c) => Math.abs(c) < 1e-6 || Math.abs(c - s.L) < 1e-3,
      );
      expect(onWall).toBe(true);
      expect(later.hits[k + 2]).toBeGreaterThan(0);
    }
    // reading consumes the hits
    expect(decodeParticleSnapshot(particleLab.snapshot!(s)).hits.length).toBe(0);
  });

  it('scales the timestep with d√m, so light and large particles stay stable', () => {
    const he = { ...base, m: NOBLE_GAS_MASS_U.He * m_u.value };
    expect(particleLab.timestep(he) / particleLab.timestep(base)).toBeCloseTo(
      Math.sqrt(NOBLE_GAS_MASS_U.He / (ARGON.mass / m_u.value)),
      9,
    );
    for (const p of [
      { ...he, T: 1200 },
      { ...base, d: 2 * ARGON.sigma, N: 300 },
      { ...base, d: 0.5 * ARGON.sigma, m: 132 * m_u.value },
    ]) {
      const s = particleLab.init(p, createRng(12));
      const E0 = particleLab.observe(s, p).E;
      run(s, p, 10_000);
      expect(Math.abs(particleLab.observe(s, p).E - E0) / E0).toBeLessThan(2e-3);
    }
  });

  it('changing the mass keeps the temperature and scales speeds as 1/√m', () => {
    const rng = createRng(7);
    const s = particleLab.init(base, rng);
    run(s, base, 500);
    const v2 = particleLab.observe(s, base).v2;
    const xe = { ...base, m: NOBLE_GAS_MASS_U.Xe * m_u.value };
    expect(particleLab.reconfigure!(s, base, xe, rng)).toBe(true);
    const o = particleLab.observe(s, xe);
    expect(o.T).toBeCloseTo(particleLab.observe(s, base).T, 9);
    expect(o.m).toBeCloseTo(xe.m, 35);
    expect(o.v2 / v2).toBeCloseTo(base.m / xe.m, 9);
    // a new diameter needs a fresh start (disks could overlap)
    expect(particleLab.reconfigure!(s, xe, { ...xe, d: 1.5 * ARGON.sigma }, rng)).toBe(false);
  });
});

describe('Particle Lab: boundaries', () => {
  const periodic = { ...base, walls: WALLS.periodic, N: 300, L: U.toSI(45, DIM.length) };

  it('periodic boundaries conserve total momentum and energy, and wrap positions', () => {
    const s = particleLab.init(periodic, createRng(81));
    const [px0, py0] = totalMomentum(s);
    const E0 = particleLab.observe(s, periodic).E;
    // momentum scale for the tolerance: one particle's typical momentum
    const scale = ARGON.mass * Math.sqrt(particleLab.observe(s, periodic).v2);
    run(s, periodic, 10_000);
    const [px, py] = totalMomentum(s);
    expect(Math.abs(px - px0)).toBeLessThan(1e-9 * scale);
    expect(Math.abs(py - py0)).toBeLessThan(1e-9 * scale);
    expect(Math.abs(particleLab.observe(s, periodic).E - E0) / E0).toBeLessThan(1e-3);
    for (let i = 0; i < s.n; i++) {
      expect(s.x[i]).toBeGreaterThanOrEqual(0);
      expect(s.x[i]).toBeLessThanOrEqual(s.L);
    }
    expect(s.impulse).toBe(0);
  });

  it('reflecting walls change momentum but not energy', () => {
    const s = particleLab.init(base, createRng(82));
    const [px0] = totalMomentum(s);
    run(s, base, 3_000);
    expect(totalMomentum(s)[0]).not.toBeCloseTo(px0, 30);
  });

  it('thermal walls bring the gas to the wall temperature @concept:temperature-kinetic-energy', () => {
    const p = { ...base, walls: WALLS.thermal, T: 150, Tw: 450, L: U.toSI(40, DIM.length) };
    const s = particleLab.init(p, createRng(83));
    run(s, p, 30_000);
    // Exchanging energy with the walls, T fluctuates by ~1/√N and slowly (a box-crossing
    // time): average over a long run. Measured spread of this average: about 1 %.
    const Ts: number[] = [];
    for (let k = 0; k < 200; k++) {
      run(s, p, 500, k);
      Ts.push(particleLab.observe(s, p).T);
    }
    const b = blockAverage(Ts, 10);
    expect(Math.abs(b.mean / 450 - 1)).toBeLessThan(0.04);
    expect(Math.abs(b.mean - 450)).toBeLessThan(4 * b.stdErr + 5);
  });

  it('heat from thermal walls accounts for the energy change (first law) @concept:temperature-kinetic-energy', () => {
    const p = { ...base, walls: WALLS.thermal, T: 200, Tw: 600, L: U.toSI(40, DIM.length) };
    const s = particleLab.init(p, createRng(84));
    const a = particleLab.observe(s, p);
    run(s, p, 15_000);
    const b = particleLab.observe(s, p);
    expect(b.Q).toBeGreaterThan(0);
    // ΔE = Q, up to the integrator's small energy error
    expect(Math.abs(b.E - a.E - b.Q) / b.Q).toBeLessThan(5e-3);
    // cooling walls take heat out
    const cold = { ...p, T: 600, Tw: 200 };
    const c = particleLab.init(cold, createRng(85));
    run(c, cold, 15_000);
    expect(particleLab.observe(c, cold).Q).toBeLessThan(0);
  });
});

describe('Particle Lab: kinetic theory', () => {
  it('measured pressure matches PA = Nk_BT with the excluded-area correction @concept:ideal-gas-law @concept:pressure-from-collisions', () => {
    const m = measurePressure(base, [21, 22, 23, 24]);
    // agreement with the corrected theory: 4 standard errors + 0.5 % allowance for B₃ terms
    expect(Math.abs(m.mean - m.corrected)).toBeLessThan(4 * m.stdErr + 0.005 * m.corrected);
    // the measurement is precise enough to see that the ideal gas law alone is ~5 % low
    expect(m.stdErr / m.mean).toBeLessThan(0.005);
    expect(m.mean / m.ideal - 1).toBeGreaterThan(0.03);
    expect(m.mean / m.ideal - 1).toBeLessThan(0.08);
  });

  it('pressure is proportional to temperature at fixed N and A @concept:ideal-gas-law', () => {
    const cold = measurePressure({ ...base, T: 150 }, [31, 32]);
    const hot = measurePressure({ ...base, T: 600 }, [33, 34]);
    // T is 4× higher; the prediction is a little under 4 because B₂ falls as T rises
    const predicted = hot.corrected / cold.corrected;
    expect(hot.mean / cold.mean / predicted).toBeCloseTo(1, 1);
    expect(Math.abs(hot.mean / cold.mean / predicted - 1)).toBeLessThan(0.02);
  });

  it('pressure is inversely proportional to area at fixed N and T @concept:ideal-gas-law', () => {
    const small = measurePressure({ ...base, L: U.toSI(50, DIM.length) }, [41, 42]);
    const large = measurePressure({ ...base, L: U.toSI(75, DIM.length) }, [43, 44]);
    const predicted = small.corrected / large.corrected; // ≈ (75/50)² = 2.25, plus density correction
    expect(Math.abs(small.mean / large.mean / predicted - 1)).toBeLessThan(0.02);
  });

  it('kinetic energy is shared equally between x and y motion @concept:temperature-kinetic-energy', () => {
    // Walls preserve each particle's v_x², so only collisions decorrelate samples: use a box
    // dense enough for about one collision per particle per τ.
    const p = { ...base, N: 300, L: U.toSI(45, DIM.length) };
    const s = particleLab.init(p, createRng(51));
    run(s, p, 5_000);
    // Per-snapshot imbalance (Σv_x² − Σv_y²) / Σv², block-averaged for an honest error bar.
    const imbalance: number[] = [];
    for (let k = 0; k < 100; k++) {
      run(s, p, 600);
      let sx = 0;
      let sy = 0;
      for (let i = 0; i < s.n; i++) {
        sx += s.vx[i]! ** 2;
        sy += s.vy[i]! ** 2;
      }
      imbalance.push((sx - sy) / (sx + sy));
    }
    const b = blockAverage(imbalance, 10);
    expect(Math.abs(b.mean)).toBeLessThan(3 * b.stdErr + 0.005);
    expect(b.stdErr).toBeLessThan(0.02);
  });

  for (const action of ['equalSpeeds', 'hotLeft'] as const) {
    it(`collisions relax a non-equilibrium start (${action}) to 2D Maxwell–Boltzmann @concept:maxwell-boltzmann`, () => {
      const p = { ...base, N: 300, L: U.toSI(45, DIM.length) };
      const rng = createRng(61);
      const s = particleLab.init(p, rng);
      run(s, p, 2_000);
      particleLab.actions![action]!(s, p, rng);
      const cdf = (v: number) => speedCdf(v, particleLab.observe(s, p).T, ARGON.mass, 2);
      if (action === 'equalSpeeds') {
        expect(ksTest(Array.from(particleSpeeds(s)), cdf).pValue).toBeLessThan(1e-6);
      }
      run(s, p, 15_000); // several collisions per particle
      const speeds: number[] = [];
      for (let k = 0; k < 6; k++) {
        run(s, p, 4_000);
        speeds.push(...particleSpeeds(s));
      }
      expect(ksTest(speeds, cdf).pValue).toBeGreaterThan(1e-3);
    });
  }

  it('lighter particles move faster at the same temperature, as Maxwell–Boltzmann predicts @concept:maxwell-boltzmann', () => {
    const m = NOBLE_GAS_MASS_U.He * m_u.value;
    const p = { ...base, m, N: 300, L: U.toSI(45, DIM.length) };
    const s = particleLab.init(p, createRng(62));
    run(s, p, 15_000);
    const speeds: number[] = [];
    for (let k = 0; k < 6; k++) {
      run(s, p, 4_000);
      speeds.push(...particleSpeeds(s));
    }
    const T = particleLab.observe(s, p).T;
    expect(ksTest(speeds, (v) => speedCdf(v, T, m, 2)).pValue).toBeGreaterThan(1e-3);
    // and clearly not the argon distribution
    expect(ksTest(speeds, (v) => speedCdf(v, T, ARGON.mass, 2)).pValue).toBeLessThan(1e-6);
  });
});

describe('Particle Lab: pressure, three ways', () => {
  /** Time-averaged pressures over one long run, from the observables (as the UI does). */
  function pressures(p: ParticleLabParams, seed: number, steps = 40_000) {
    const s = particleLab.init(p, createRng(seed));
    run(s, p, 5_000);
    const a = particleLab.observe(s, p);
    let T = 0;
    let mvx2 = 0;
    for (let k = 0; k < 100; k++) {
      run(s, p, steps / 100, seed + k);
      const o = particleLab.observe(s, p);
      T += o.T / 100;
      mvx2 += o.mvx2 / 100;
    }
    const b = particleLab.observe(s, p);
    const m: { P2?: number; P2wall?: number; P2vir?: number } = particleLab.measure!(a, b);
    return { ...m, T, mvx2, N: b.N, A: b.A, d: b.d };
  }

  it('wall impulse and the virial theorem give the same pressure @concept:pressure-from-collisions', () => {
    const r = pressures(base, 91);
    expect(Math.abs(r.P2! / r.P2vir! - 1)).toBeLessThan(0.01);
    expect(Math.abs(r.P2wall! / r.P2vir! - 1)).toBeLessThan(0.01);
  });

  it('the kinetic part is N m⟨v_x²⟩ / A; collisions add the excluded-area excess @concept:pressure-from-collisions', () => {
    // Dense enough that the excess is obvious (the second-virial theory alone is then a few
    // per cent low, so it is not compared here).
    const r = pressures({ ...base, N: 300, L: U.toSI(45, DIM.length) }, 92);
    const kinetic = (r.N * r.mvx2) / r.A;
    const { ideal } = particleLabPressureTheory(r);
    expect(Math.abs(kinetic / ideal - 1)).toBeLessThan(0.01);
    expect(r.P2! / kinetic - 1).toBeGreaterThan(0.1);
    expect(Math.abs(r.P2! / r.P2vir! - 1)).toBeLessThan(0.01);
  });

  it('pressure does not depend on particle mass at fixed N, T, A @concept:ideal-gas-law', () => {
    const he = pressures({ ...base, m: NOBLE_GAS_MASS_U.He * m_u.value }, 93);
    const xe = pressures({ ...base, m: NOBLE_GAS_MASS_U.Xe * m_u.value }, 94);
    const predicted =
      particleLabPressureTheory(he).corrected / particleLabPressureTheory(xe).corrected;
    expect(Math.abs(he.P2vir! / xe.P2vir! / predicted - 1)).toBeLessThan(0.01);
  });

  it('bigger particles raise the pressure as B₂ ∝ d² predicts @concept:ideal-gas-law', () => {
    // Dilute enough (B₂n ≈ 0.09) that the neglected third virial term is under 1 %.
    const p = { ...base, d: 2 * ARGON.sigma, N: 100, L: U.toSI(80, DIM.length) };
    const r = pressures(p, 95);
    const { ideal, corrected } = particleLabPressureTheory(r);
    expect(r.P2vir! / ideal - 1).toBeGreaterThan(0.06);
    expect(Math.abs(r.P2vir! / corrected - 1)).toBeLessThan(0.015);
    expect(Math.abs(r.P2! / r.P2vir! - 1)).toBeLessThan(0.02);
  });

  it('without walls, the virial pressure still matches the theory', () => {
    const p = { ...base, walls: WALLS.periodic, N: 150, L: U.toSI(60, DIM.length) };
    const r = pressures(p, 96);
    expect(r.P2wall).toBeUndefined();
    expect(r.P2).toBe(r.P2vir);
    expect(Math.abs(r.P2vir! / particleLabPressureTheory(r).corrected - 1)).toBeLessThan(0.015);
  });
});

describe('gravity @concept:boltzmann-distribution @eq:barometric-formula', () => {
  const T = 300;
  /** g for which the box is two scale heights tall: m g L / k_B T = 2. */
  const gFor = (p: ParticleLabParams) => (2 * k_B.value * T) / (p.m * p.L);

  it('with thermal walls the density falls with height as the barometric formula says', () => {
    const p: ParticleLabParams = { ...base, N: 100, T, Tw: T, walls: WALLS.thermal, g: 0 };
    p.g = gFor(p);
    const s = particleLab.init(p, createRng(3));
    run(s, p, 20_000, 3);
    const rng = createRng(4);
    const dt = particleLab.timestep(p);
    const bins = new Array<number>(8).fill(0);
    let ySum = 0;
    let frames = 0;
    for (let k = 0; k < 800; k++) {
      for (let i = 0; i < 100; i++) particleLab.step(s, p, dt, rng);
      ySum += particleLab.observe(s, p).yMean;
      frames++;
      for (let i = 0; i < s.n; i++) bins[Math.min(7, Math.floor((s.y[i]! / s.L) * 8))]!++;
    }
    const total = bins.reduce((a, b) => a + b);
    const H = p.L / 2;
    // Without gravity the mean would be 0.5 L; the prediction is 0.343 L.
    expect(Math.abs(ySum / frames / p.L - barometricMeanHeight(p.L, H) / p.L)).toBeLessThan(0.015);
    barometricBins(p.L, H, 8).forEach((f, i) =>
      expect(Math.abs(bins[i]! / total - f)).toBeLessThan(0.02),
    );
    // Bottom slice over top slice: e^{2 · 7/8} ≈ 5.75 for the exact profile.
    expect(bins[0]! / bins[7]!).toBeGreaterThan(4.5);
    expect(bins[0]! / bins[7]!).toBeLessThan(7);
  });

  it('with reflecting walls the total energy, now including m g y, is conserved', () => {
    const p: ParticleLabParams = { ...base, N: 100, T, walls: WALLS.reflecting, g: 0 };
    p.g = gFor(p);
    const s = particleLab.init(p, createRng(5));
    const E0 = particleLab.observe(s, p).E;
    const T0 = particleLab.observe(s, p).T;
    run(s, p, 20_000, 5);
    const o = particleLab.observe(s, p);
    expect(Math.abs(o.E - E0) / Math.abs(E0)).toBeLessThan(2e-3);
    // The gas started spread evenly through the box: falling, it turned m g y into heat.
    expect(o.T).toBeGreaterThan(T0 * 1.1);
    expect(o.g).toBeCloseTo(p.g, 3);
  });

  it('acts only with walls, shows in the snapshot, and can be switched on mid-run', () => {
    const p: ParticleLabParams = { ...base, N: 40, walls: WALLS.periodic, g: 1e12 };
    const s = particleLab.init(p, createRng(6));
    expect(particleLab.observe(s, p).g).toBe(0);
    expect(decodeParticleSnapshot(particleLab.snapshot!(s)).g).toBe(0);
    const q = { ...p, walls: WALLS.reflecting, g: 0 };
    expect(particleLab.reconfigure!(s, p, q, createRng(7))).toBe(true);
    expect(particleLab.observe(s, q).g).toBe(0);
    const r = { ...q, g: 2e12 };
    expect(particleLab.reconfigure!(s, q, r, createRng(8))).toBe(true);
    expect(particleLab.observe(s, r).g).toBeCloseTo(2e12, -6);
    expect(decodeParticleSnapshot(particleLab.snapshot!(s)).g).toBeGreaterThan(0);
    expect(SNAPSHOT_HEADER).toBe(10);
  });
});

describe('Lennard-Jones attraction @concept:real-gases', () => {
  const lj = { ...base, attraction: 1 };
  /** Neighbours within 1.5 σ, per particle. */
  function neighbours(s: ParticleLabState): number {
    let c = 0;
    for (let i = 0; i < s.n; i++)
      for (let j = i + 1; j < s.n; j++)
        if (Math.hypot(s.x[i]! - s.x[j]!, s.y[i]! - s.y[j]!) < 1.5) c += 2;
    return c / s.n;
  }

  it('is off by default, so the Unit 1 gas is unchanged', () => {
    expect(base.attraction).toBe(0);
  });

  it('conserves energy with the attractive tail switched on', () => {
    const p = { ...lj, walls: WALLS.periodic, N: 150, L: U.toSI(60, DIM.length), T: 120 };
    const s = particleLab.init(p, createRng(21));
    const o0 = particleLab.observe(s, p);
    run(s, p, 20_000);
    // The energy can be near zero here, so compare the drift with the kinetic energy.
    expect(Math.abs(particleLab.observe(s, p).E - o0.E) / (o0.N * o0.Ek)).toBeLessThan(2e-3);
  });

  it('switching it on mid-run changes the potential energy, not the velocities, and shows in the snapshot', () => {
    const p = { ...base, N: 150, L: U.toSI(30, DIM.length) };
    const s = particleLab.init(p, createRng(22));
    run(s, p, 2_000);
    const before = particleLab.observe(s, p);
    const q = { ...p, attraction: 1 };
    expect(particleLab.reconfigure!(s, p, q, createRng(23))).toBe(true);
    const after = particleLab.observe(s, q);
    expect(after.Ek).toBe(before.Ek);
    expect(after.E).toBeLessThan(before.E);
    expect(after.attraction).toBe(1);
    expect(decodeParticleSnapshot(particleLab.snapshot!(s)).attraction).toBe(true);
  });

  it('pressure falls below the ideal gas below the Boyle temperature and rises above it, as B₂ predicts @eq:compressibility-factor', () => {
    const TB = ljBoyleTemperature(2, 2.5) * ARGON.epsilonOverK; // ≈ 170 K for argon
    for (const T of [90, 400]) {
      const p = { ...lj, walls: WALLS.periodic, N: 150, L: U.toSI(60, DIM.length), T };
      const s = particleLab.init(p, createRng(7));
      run(s, p, 5_000);
      const a = particleLab.observe(s, p);
      let Tm = 0;
      for (let k = 0; k < 100; k++) {
        run(s, p, 400, k);
        Tm += particleLab.observe(s, p).T / 100;
      }
      const b = particleLab.observe(s, p);
      const { P2vir } = particleLab.measure!(a, b) as { P2vir: number };
      const { ideal, corrected } = particleLabPressureTheory({
        N: b.N,
        T: Tm,
        A: b.A,
        attraction: true,
      });
      const Z = P2vir / ideal;
      if (Tm < TB) expect(Z).toBeLessThan(0.98);
      else expect(Z).toBeGreaterThan(1.02);
      expect(Math.abs(P2vir / corrected - 1)).toBeLessThan(0.02);
    }
  });

  it('cold walls condense the gas into clusters; without attraction it stays a gas @concept:phase-transitions', () => {
    const cold = {
      ...base,
      walls: WALLS.thermal,
      Tw: 30,
      T: 30,
      N: 150,
      L: U.toSI(30, DIM.length),
    };
    const result = [0, 1].map((attraction) => {
      const p = { ...cold, attraction };
      const s = particleLab.init(p, createRng(3));
      run(s, p, 30_000);
      const o = particleLab.observe(s, p);
      const eps = ARGON.epsilonOverK * k_B.value;
      return { neighbours: neighbours(s), potential: (o.E - o.N * o.Ek) / (o.N * eps) };
    });
    expect(result[1]!.neighbours).toBeGreaterThan(3 * result[0]!.neighbours);
    expect(result[1]!.potential).toBeLessThan(-0.5);
    expect(Math.abs(result[0]!.potential)).toBeLessThan(0.05);
  });
});

describe('Particle Lab: tracer displacement (curriculum 5.4)', () => {
  const base = defaultParams(particleLab.params);

  it('mean squared displacement is ballistic at first and grows linearly later @concept:diffusion-and-brownian-motion', () => {
    const p = { ...base, walls: WALLS.periodic, N: 150, L: U.toSI(40, DIM.length) };
    const s = particleLab.init(p, createRng(21));
    run(s, p, 2000, 1); // equilibrate
    particleLab.actions!.markOrigin!(s, p, createRng(0));
    const o0 = particleLab.observe(s, p);
    expect(o0.msd).toBe(0);
    // Ballistic: ⟨r²⟩ = ⟨v²⟩ t² long before the first collision.
    run(s, p, 3, 2);
    const o1 = particleLab.observe(s, p);
    expect(Math.abs(o1.msd / (o0.v2 * o1.tMsd ** 2) - 1)).toBeLessThan(0.02);
    // Diffusive: after many collisions the slope settles, ⟨r²⟩(2t) ≈ 2⟨r²⟩(t) − const.
    const samples: { t: number; msd: number }[] = [];
    for (let k = 0; k < 6; k++) {
      run(s, p, 4000, 3 + k);
      const o = particleLab.observe(s, p);
      samples.push({ t: o.tMsd, msd: o.msd });
    }
    const slope = (a: number, b: number) =>
      (samples[b]!.msd - samples[a]!.msd) / (samples[b]!.t - samples[a]!.t);
    const early = slope(1, 3);
    const late = slope(3, 5);
    expect(Math.abs(late / early - 1)).toBeLessThan(0.3);
    // Unwrapped: particles wander further than the box, which never happens in raw positions.
    expect(Math.sqrt(samples[5]!.msd)).toBeGreaterThan(0.5 * U.toSI(40, DIM.length));
  });

  it('inside walls the displacement saturates at the size of the box @concept:diffusion-and-brownian-motion', () => {
    const p = { ...base, walls: WALLS.reflecting, N: 60, L: U.toSI(15, DIM.length) };
    const s = particleLab.init(p, createRng(5));
    run(s, p, 30_000, 1);
    const L = U.toSI(15, DIM.length);
    // Uniform start and end positions in a square of side L: ⟨r²⟩ = 2 × L²/6 = L²/3.
    expect(particleLab.observe(s, p).msd).toBeLessThan(0.6 * L * L);
  });
});
