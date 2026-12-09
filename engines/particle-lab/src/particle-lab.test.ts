/**
 * Particle Lab v0: conservation, reproducibility, and the kinetic-theory claims the Unit 1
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
  PARTICLE_LAB_UNITS,
} from './particle-lab';
import { defaultParams } from './engine';
import { createRng } from '../numerics/rng';
import { blockAverage, ksTest, variance } from '../numerics/stats';
import { DIM } from '../units/dimension';
import { speedCdf } from '../models/maxwell-boltzmann';
import { ARGON } from '../units/unit-system';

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
      expect(Math.abs(particleLab.observe(s, p).E - E0) / E0).toBeLessThan(1e-3);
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

  it('snapshots carry box size, count, temperature and (x, y, speed) per particle', () => {
    const s = particleLab.init(base, createRng(2));
    const snap = particleLab.snapshot!(s);
    expect(snap.length).toBe(3 + 3 * s.n);
    expect(snap[0]).toBeCloseTo(s.L, 4);
    expect(snap[1]).toBe(s.n);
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

  it('collisions relax any speed distribution to 2D Maxwell–Boltzmann @concept:maxwell-boltzmann', () => {
    const p = { ...base, N: 300, L: U.toSI(45, DIM.length) };
    const s = particleLab.init(p, createRng(61));
    // Give every particle the same speed (random directions), keeping the temperature.
    const v0 = Math.sqrt(2 * U.fromSI(p.T, DIM.temperature));
    for (let i = 0; i < s.n; i++) {
      const a = Math.atan2(s.vy[i]!, s.vx[i]!);
      s.vx[i] = v0 * Math.cos(a);
      s.vy[i] = v0 * Math.sin(a);
    }
    const cdf = (v: number) => {
      const T = particleLab.observe(s, p).T;
      return speedCdf(v, T, ARGON.mass, 2);
    };
    expect(ksTest(Array.from(particleSpeeds(s)), cdf).pValue).toBeLessThan(1e-6);

    run(s, p, 15_000); // several collisions per particle
    const speeds: number[] = [];
    for (let k = 0; k < 6; k++) {
      run(s, p, 4_000);
      speeds.push(...particleSpeeds(s));
    }
    expect(ksTest(speeds, cdf).pValue).toBeGreaterThan(1e-3);
  });
});
