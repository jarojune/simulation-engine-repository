/**
 * Particle Lab: conservation, reproducibility, and the kinetic-theory claims the Unit 1 pages
 * make. Each claim is tagged @claim:particle-lab/<id> and records its measured error; tags
 * @concept:… and @eq:… map tests to thermo-explore's "Verified" panels.
 *
 * Every seed goes through testSeed, so SIMENGR_SEEDS=random runs the same tests at other
 * seeds (P3-D7). A statistical claim is designed to fail by chance in at most 1 run in 1,000
 * (P3-D9); docs/phase-3-plan.md (step 5) has the seed sweeps behind each design.
 */

import {
  ARGON,
  DIM,
  type Rng,
  blockAverage,
  createRng,
  defaultParams,
  ksTest,
  variance,
} from '@simengr/kernel';
import { k_B, m_u } from '@simengr/kernel/constants';
import { speedCdf } from '@simengr/equations/models/maxwell-boltzmann';
import { ljBoyleTemperature } from '@simengr/equations/models/real-gas';
import { barometricBins, barometricMeanHeight } from '@simengr/equations/models/stat-mech';
import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import {
  NOBLE_GAS_MASS_U,
  PARTICLE_LAB_UNITS,
  type ParticleLabParams,
  type ParticleLabState,
  SNAPSHOT_HEADER,
  WALLS,
  decodeParticleSnapshot,
  particleLab,
  particleLabPressureTheory,
  particleSpeeds,
  pressureFromImpulse,
  smoothedImpulse,
  totalMomentum,
} from './particle-lab.js';

const U = PARTICLE_LAB_UNITS;

/**
 * Energy error allowed over a run at the engine's own timestep, where a seed sweep showed
 * thermo-explore's 2e-3 failing (see the two claims that use it).
 */
const ENERGY_TOLERANCE = 5e-3;

function run(s: ParticleLabState, p: ParticleLabParams, steps: number, rng: Rng) {
  const dt = particleLab.timestep(p);
  for (let i = 0; i < steps; i++) particleLab.step(s, p, dt, rng);
}

/** A fresh run of `p` from the seed `testSeed(n)`, with its generator. */
function start(p: ParticleLabParams, n: number) {
  const seed = testSeed(n);
  const rng = createRng(seed);
  return { seed, rng, s: particleLab.init(p, rng) };
}

/**
 * Measure pressure in independent replicas (different seeds). Replica means are truly
 * independent, so their spread gives an honest error bar. The pressure comes from the smoothed
 * wall impulse, whose difference from the raw impulse is bounded: over 40 000 steps its spread
 * between replicas is 0.4 %, against 1.0 % for the raw impulse, whose hits arrive in lumps.
 */
function measurePressure(p: ParticleLabParams, ns: readonly number[], steps = 40_000) {
  const seeds = ns.map((n) => testSeed(n));
  const replicas = seeds.map((seed) => {
    const rng = createRng(seed);
    const s = particleLab.init(p, rng);
    run(s, p, 5_000, rng);
    const a = particleLab.observe(s, p);
    let Tsum = 0;
    for (let k = 0; k < 100; k++) {
      run(s, p, steps / 100, rng);
      Tsum += particleLab.observe(s, p).T;
    }
    const b = particleLab.observe(s, p);
    return {
      P: pressureFromImpulse(b.impulseSmooth - a.impulseSmooth, b.t - a.t, b.perimeter),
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
  return { mean, stdErr, ideal, corrected, seeds };
}

const base = defaultParams(particleLab.params);

/** Relative energy error over `steps` steps of a fresh run, at the engine's timestep. */
function energyError(p: ParticleLabParams, n: number, steps: number) {
  const { seed, rng, s } = start(p, n);
  const o0 = particleLab.observe(s, p);
  run(s, p, steps, rng);
  const o = particleLab.observe(s, p);
  return { seed, error: Math.abs(o.E - o0.E) / Math.abs(o0.E), o0, o };
}

describe('Particle Lab: mechanics', () => {
  it('smoothed impulse differs from the raw wall impulse by at most the momentum in flight @claim:particle-lab/smoothed-impulse', () => {
    const p = { ...base, N: 120 };
    const { rng, s } = start(p, 4);
    for (let k = 0; k < 200; k++) {
      run(s, p, 50, rng);
      let bound = 0;
      for (let i = 0; i < s.n; i++) bound += 2 * (Math.abs(s.vx[i]!) + Math.abs(s.vy[i]!));
      const gap = smoothedImpulse(s) - s.impulse;
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThanOrEqual(bound);
    }
    // Bounded, while the impulse itself grows without bound: both give the same long-run pressure.
  });

  it('is reproducible from a seed', () => {
    const a = start(base, 5);
    const b = start(base, 5);
    run(a.s, base, 500, a.rng);
    run(b.s, base, 500, b.rng);
    expect(particleLab.observe(a.s, base)).toEqual(particleLab.observe(b.s, base));
    const c = start(base, 6);
    run(c.s, base, 500, c.rng);
    expect(particleLab.observe(c.s, base).E).not.toEqual(particleLab.observe(a.s, base).E);
  });

  it('conserves total energy (velocity Verlet, elastic walls) @claim:particle-lab/energy-conservation @concept:particles-in-a-box', (ctx) => {
    let worst = 0;
    const seeds: number[] = [];
    for (const T of [100, 300, 1200]) {
      const r = energyError({ ...base, T }, 11, 20_000);
      // Not a drift: the error fluctuates, with rare jumps in unusually hard collisions.
      expect(r.error).toBeLessThan(ENERGY_TOLERANCE);
      worst = Math.max(worst, r.error);
      seeds.push(r.seed);
    }
    claim(ctx, {
      measured: worst,
      tolerance: ENERGY_TOLERANCE,
      seeds,
      statistical: true,
      note: 'relative, over 20 000 steps',
    });
  });

  it('keeps every particle inside the box', () => {
    const p = { ...base, T: 1200, N: 400, L: U.toSI(30, DIM.length) };
    const { rng, s } = start(p, 3);
    run(s, p, 5_000, rng);
    for (let i = 0; i < s.n; i++) {
      expect(s.x[i]).toBeGreaterThanOrEqual(0);
      expect(s.x[i]).toBeLessThanOrEqual(s.L);
      expect(s.y[i]).toBeGreaterThanOrEqual(0);
      expect(s.y[i]).toBeLessThanOrEqual(s.L);
    }
  });

  it('reconfigures: heating sets T exactly, resizing keeps T, a new N needs a fresh start', () => {
    const { rng, s } = start(base, 1);
    run(s, base, 1000, rng);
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
    const { rng, s } = start(base, 2);
    const first = decodeParticleSnapshot(particleLab.snapshot!(s));
    expect(first.L).toBeCloseTo(s.L, 4);
    expect(first.n).toBe(s.n);
    expect(first.mass).toBeCloseTo(1, 6);
    expect(first.diameter).toBeCloseTo(1, 6);
    expect(first.walls).toBe(WALLS.reflecting);
    expect(first.particles.length).toBe(4 * s.n);
    expect(first.particles[2]).toBeCloseTo(s.vx[0]!, 4);
    expect(first.hits.length).toBe(0);
    // The first wall hit comes by step 400 in 99 % of seeds, and by step 500 in all of 1000.
    run(s, base, 1000, rng);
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

  it('scales the timestep with d√m, so light and large particles conserve energy too @claim:particle-lab/timestep-scaling', (ctx) => {
    const he = { ...base, m: NOBLE_GAS_MASS_U.He * m_u.value };
    expect(particleLab.timestep(he) / particleLab.timestep(base)).toBeCloseTo(
      Math.sqrt(NOBLE_GAS_MASS_U.He / (ARGON.mass / m_u.value)),
      9,
    );
    let worst = 0;
    const seeds: number[] = [];
    for (const p of [
      { ...he, T: 1200 },
      { ...base, d: 2 * ARGON.sigma, N: 300 },
      { ...base, d: 0.5 * ARGON.sigma, m: 132 * m_u.value },
    ]) {
      const r = energyError(p, 12, 10_000);
      expect(r.error).toBeLessThan(ENERGY_TOLERANCE);
      worst = Math.max(worst, r.error);
      seeds.push(r.seed);
    }
    claim(ctx, {
      measured: worst,
      tolerance: ENERGY_TOLERANCE,
      seeds,
      statistical: true,
      note: 'relative energy error over 10 000 steps',
    });
  });

  it('the energy error falls as dt², as velocity Verlet’s should @claim:particle-lab/energy-order', (ctx) => {
    // The dense preset at 300 K, run for 100 steps at dt (0.0025 τ each, so 0.25 τ), 200 at
    // dt/2 and 400 at dt/4, from the same start. The energy's r.m.s. fluctuation about its mean
    // is the integrator's error, so each halving of the step gives an estimate of its order,
    // log₂ of the ratio. A rare hard collision can throw one replica's estimate off, so the
    // claim takes the median of five replicas' ten estimates.
    const p = { ...base, N: 300, L: 1.53e-8 };
    const dt = particleLab.timestep(p);
    const fluctuation = (n: number, f: number) => {
      const { rng, s } = start(p, n);
      const E = new Float64Array(100 * f);
      for (let i = 0; i < E.length; i++) {
        particleLab.step(s, p, dt / f, rng);
        E[i] = particleLab.observe(s, p).E;
      }
      return Math.sqrt(variance(Array.from(E)));
    };
    const ns = [51, 52, 53, 54, 55];
    const orders = ns.flatMap((n) => {
      const [a, b, c] = [1, 2, 4].map((f) => fluctuation(n, f)) as [number, number, number];
      return [Math.log2(a / b), Math.log2(b / c)];
    });
    orders.sort((x, y) => x - y);
    const order = (orders[4]! + orders[5]!) / 2;
    const error = Math.abs(order - 2);
    expect(error).toBeLessThan(0.1);
    claim(ctx, {
      measured: error,
      tolerance: 0.1,
      seeds: ns.map((n) => testSeed(n)),
      statistical: true,
      note: 'measured order minus 2',
    });
  });

  it('changing the mass keeps the temperature and scales speeds as 1/√m', () => {
    const { rng, s } = start(base, 7);
    run(s, base, 500, rng);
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

  it('periodic boundaries conserve total momentum and energy, and wrap positions @claim:particle-lab/periodic-conservation', (ctx) => {
    const { seed, rng, s } = start(periodic, 81);
    const [px0, py0] = totalMomentum(s);
    const E0 = particleLab.observe(s, periodic).E;
    // momentum scale for the tolerance: one particle's typical momentum
    const scale = ARGON.mass * Math.sqrt(particleLab.observe(s, periodic).v2);
    run(s, periodic, 10_000, rng);
    const [px, py] = totalMomentum(s);
    const dp = Math.max(Math.abs(px - px0), Math.abs(py - py0)) / scale;
    expect(dp).toBeLessThan(1e-9);
    const dE = Math.abs(particleLab.observe(s, periodic).E - E0) / E0;
    expect(dE).toBeLessThan(1e-3);
    for (let i = 0; i < s.n; i++) {
      expect(s.x[i]).toBeGreaterThanOrEqual(0);
      expect(s.x[i]).toBeLessThanOrEqual(s.L);
    }
    expect(s.impulse).toBe(0);
    // Both conservation laws are the claim: record the larger of the two errors as a fraction
    // of its own tolerance.
    claim(ctx, {
      measured: Math.max(dp / 1e-9, dE / 1e-3),
      tolerance: 1,
      seeds: [seed],
      note: 'the larger of the momentum error over 1e-9 (in one particle’s typical momentum) and the relative energy error over 1e-3',
    });
  });

  it('reflecting walls change momentum but not energy', () => {
    const { rng, s } = start(base, 82);
    const [px0] = totalMomentum(s);
    run(s, base, 3_000, rng);
    expect(totalMomentum(s)[0]).not.toBeCloseTo(px0, 30);
  });

  it('thermal walls bring the gas to the wall temperature @claim:particle-lab/thermal-walls @concept:temperature-kinetic-energy', (ctx) => {
    const p = { ...base, walls: WALLS.thermal, T: 150, Tw: 450, L: U.toSI(40, DIM.length) };
    // Exchanging energy with the walls, T fluctuates by ~1/√N and slowly (its correlation time
    // is several thousand steps), and one run's average over 200 000 steps spreads by 1.6 %
    // between seeds (200 seeds). Four independent runs bring that to 0.8 %, so 4 % is about
    // 5 standard deviations; the block error bar is taken over the four runs together.
    const seeds: number[] = [];
    const Ts: number[] = [];
    for (const n of [83, 86, 87, 88]) {
      const { seed, rng, s } = start(p, n);
      seeds.push(seed);
      run(s, p, 30_000, rng);
      for (let k = 0; k < 400; k++) {
        run(s, p, 500, rng);
        Ts.push(particleLab.observe(s, p).T);
      }
    }
    const b = blockAverage(Ts, 10);
    const error = Math.abs(b.mean / 450 - 1);
    expect(error).toBeLessThan(0.04);
    expect(Math.abs(b.mean - 450)).toBeLessThan(4 * b.stdErr + 5);
    claim(ctx, { measured: error, tolerance: 0.04, seeds, statistical: true });
  });

  it('heat from thermal walls accounts for the energy change (first law) @claim:particle-lab/first-law @concept:temperature-kinetic-energy', (ctx) => {
    const p = { ...base, walls: WALLS.thermal, T: 200, Tw: 600, L: U.toSI(40, DIM.length) };
    const { seed, rng, s } = start(p, 84);
    const a = particleLab.observe(s, p);
    run(s, p, 15_000, rng);
    const b = particleLab.observe(s, p);
    expect(b.Q).toBeGreaterThan(0);
    // ΔE = Q, up to the integrator's small energy error. A rare hard collision jumps that error,
    // as in the energy claims: over 4000 seeds 12 runs passed 5e-3 of Q and the largest was
    // 8.6e-3, so the tolerance is 1e-2 (P3-D10, accepted by the owner on 2026-12-14).
    const error = Math.abs(b.E - a.E - b.Q) / b.Q;
    expect(error).toBeLessThan(1e-2);
    // cooling walls take heat out
    const cold = { ...p, T: 600, Tw: 200 };
    const c = start(cold, 85);
    run(c.s, cold, 15_000, c.rng);
    expect(particleLab.observe(c.s, cold).Q).toBeLessThan(0);
    claim(ctx, {
      measured: error,
      tolerance: 1e-2,
      seeds: [seed],
      statistical: true,
      note: 'relative to Q',
    });
  });
});

describe('Particle Lab: kinetic theory', () => {
  it('measured pressure matches PA = Nk_BT with the excluded-area correction @claim:particle-lab/ideal-gas-pressure @concept:ideal-gas-law @concept:pressure-from-collisions', (ctx) => {
    const m = measurePressure(base, [21, 22, 23, 24]);
    // agreement with the corrected theory: 4 standard errors + 0.5 % allowance for B₃ terms
    const error = Math.abs(m.mean - m.corrected);
    const tolerance = 4 * m.stdErr + 0.005 * m.corrected;
    expect(error).toBeLessThan(tolerance);
    // the measurement is precise enough to see that the ideal gas law alone is ~5 % low
    expect(m.stdErr / m.mean).toBeLessThan(0.005);
    expect(m.mean / m.ideal - 1).toBeGreaterThan(0.03);
    expect(m.mean / m.ideal - 1).toBeLessThan(0.08);
    claim(ctx, {
      measured: error / m.corrected,
      tolerance: tolerance / m.corrected,
      seeds: m.seeds,
      statistical: true,
      note: 'relative to the corrected theory; the tolerance is 4 standard errors + 0.5 %',
    });
  });

  it('pressure is proportional to temperature at fixed N and A @claim:particle-lab/pressure-temperature @concept:ideal-gas-law', (ctx) => {
    const cold = measurePressure({ ...base, T: 150 }, [31, 32]);
    const hot = measurePressure({ ...base, T: 600 }, [33, 34]);
    // T is 4× higher; the prediction is a little under 4 because B₂ falls as T rises
    const predicted = hot.corrected / cold.corrected;
    const error = Math.abs(hot.mean / cold.mean / predicted - 1);
    expect(error).toBeLessThan(0.02);
    claim(ctx, {
      measured: error,
      tolerance: 0.02,
      seeds: [...cold.seeds, ...hot.seeds],
      statistical: true,
    });
  });

  it('pressure is inversely proportional to area at fixed N and T @claim:particle-lab/pressure-area @concept:ideal-gas-law', (ctx) => {
    const small = measurePressure({ ...base, L: U.toSI(50, DIM.length) }, [41, 42]);
    const large = measurePressure({ ...base, L: U.toSI(75, DIM.length) }, [43, 44]);
    const predicted = small.corrected / large.corrected; // ≈ (75/50)² = 2.25, plus density correction
    const error = Math.abs(small.mean / large.mean / predicted - 1);
    expect(error).toBeLessThan(0.02);
    claim(ctx, {
      measured: error,
      tolerance: 0.02,
      seeds: [...small.seeds, ...large.seeds],
      statistical: true,
    });
  });

  it('kinetic energy is shared equally between x and y motion @claim:particle-lab/equipartition @concept:temperature-kinetic-energy', (ctx) => {
    // Walls preserve each particle's v_x², so only collisions decorrelate samples: use a box
    // dense enough for about one collision per particle per τ.
    const p = { ...base, N: 300, L: U.toSI(45, DIM.length) };
    const { seed, rng, s } = start(p, 51);
    run(s, p, 5_000, rng);
    // Per-snapshot imbalance (Σv_x² − Σv_y²) / Σv², block-averaged for an error bar. Ten
    // blocks give a noisy one, so the allowance is 4 of them (3 would fail 1 run in 500).
    const imbalance: number[] = [];
    for (let k = 0; k < 100; k++) {
      run(s, p, 600, rng);
      let sx = 0;
      let sy = 0;
      for (let i = 0; i < s.n; i++) {
        sx += s.vx[i]! ** 2;
        sy += s.vy[i]! ** 2;
      }
      imbalance.push((sx - sy) / (sx + sy));
    }
    const b = blockAverage(imbalance, 10);
    const tolerance = 4 * b.stdErr + 0.005;
    expect(Math.abs(b.mean)).toBeLessThan(tolerance);
    expect(b.stdErr).toBeLessThan(0.02);
    claim(ctx, {
      measured: b.mean,
      tolerance,
      seeds: [seed],
      statistical: true,
      note: 'the tolerance is 4 standard errors + 0.005',
    });
  });

  it.for(['equalSpeeds', 'hotLeft'] as const)(
    'collisions relax a non-equilibrium start (%s) to 2D Maxwell–Boltzmann @claim:particle-lab/maxwell-boltzmann @concept:maxwell-boltzmann',
    (action, ctx) => {
      const p = { ...base, N: 300, L: U.toSI(45, DIM.length) };
      const { seed, rng, s } = start(p, 61);
      run(s, p, 2_000, rng);
      particleLab.actions![action]!(s, p, rng);
      const cdf = (v: number) => speedCdf(v, particleLab.observe(s, p).T, ARGON.mass, 2);
      // The start must be far from equilibrium, or relaxing to it would prove nothing.
      if (action === 'equalSpeeds') {
        expect(ksTest(Array.from(particleSpeeds(s)), cdf).pValue).toBeLessThan(1e-6);
      } else {
        // A mixture of halves at 1.5 T and 0.5 T is too close in shape to one Maxwellian for
        // KS to reject from 300 speeds (median p 0.04 over 400 seeds), so check the halves
        // instead: the left is three times as hot as the right, give or take the halves' own
        // scatter: 2.98 ± 0.32 over 400 seeds, smallest 2.15, so 1.5 is 4.6 sd away.
        let left = 0;
        let right = 0;
        let nLeft = 0;
        for (let i = 0; i < s.n; i++) {
          const v2 = s.vx[i]! ** 2 + s.vy[i]! ** 2;
          if (s.x[i]! < s.L / 2) {
            left += v2;
            nLeft++;
          } else right += v2;
        }
        expect(left / nLeft / (right / (s.n - nLeft))).toBeGreaterThan(1.5);
      }
      run(s, p, 15_000, rng); // several collisions per particle
      // Compare with the distribution at the snapshots' mean temperature. The six snapshots
      // are correlated, and T comes from the same speeds, so p is a conservative check of
      // shape rather than a calibrated probability (median 0.70 over 400 seeds).
      const speeds: number[] = [];
      let T = 0;
      for (let k = 0; k < 6; k++) {
        run(s, p, 4_000, rng);
        speeds.push(...particleSpeeds(s));
        T += particleLab.observe(s, p).T / 6;
      }
      const pValue = ksTest(speeds, (v) => speedCdf(v, T, ARGON.mass, 2)).pValue;
      expect(pValue).toBeGreaterThan(1e-3);
      claim(ctx, {
        measured: -Math.log10(pValue),
        tolerance: 3,
        seeds: [seed],
        statistical: true,
        note: '−log₁₀ of the KS p-value',
      });
    },
  );

  it('lighter particles move faster at the same temperature, as Maxwell–Boltzmann predicts @claim:particle-lab/maxwell-boltzmann-mass @concept:maxwell-boltzmann', (ctx) => {
    const m = NOBLE_GAS_MASS_U.He * m_u.value;
    const p = { ...base, m, N: 300, L: U.toSI(45, DIM.length) };
    const { seed, rng, s } = start(p, 62);
    run(s, p, 15_000, rng);
    // At the snapshots' mean temperature, as in the claim above.
    const speeds: number[] = [];
    let T = 0;
    for (let k = 0; k < 6; k++) {
      run(s, p, 4_000, rng);
      speeds.push(...particleSpeeds(s));
      T += particleLab.observe(s, p).T / 6;
    }
    const pValue = ksTest(speeds, (v) => speedCdf(v, T, m, 2)).pValue;
    expect(pValue).toBeGreaterThan(1e-3);
    // and clearly not the argon distribution
    expect(ksTest(speeds, (v) => speedCdf(v, T, ARGON.mass, 2)).pValue).toBeLessThan(1e-6);
    claim(ctx, {
      measured: -Math.log10(pValue),
      tolerance: 3,
      seeds: [seed],
      statistical: true,
      note: '−log₁₀ of the KS p-value',
    });
  });
});

describe('Particle Lab: pressure, three ways', () => {
  /** Time-averaged pressures over one long run, from the observables (as the UI does). */
  function pressures(p: ParticleLabParams, n: number, steps = 40_000) {
    const { seed, rng, s } = start(p, n);
    run(s, p, 5_000, rng);
    const a = particleLab.observe(s, p);
    let T = 0;
    let mvx2 = 0;
    for (let k = 0; k < 100; k++) {
      run(s, p, steps / 100, rng);
      const o = particleLab.observe(s, p);
      T += o.T / 100;
      mvx2 += o.mvx2 / 100;
    }
    const b = particleLab.observe(s, p);
    const m: { P2?: number; P2wall?: number; P2vir?: number } = particleLab.measure!(a, b);
    return { ...m, T, mvx2, N: b.N, A: b.A, d: b.d, seed };
  }

  it('wall impulse and the virial theorem give the same pressure @claim:particle-lab/pressure-routes @concept:pressure-from-collisions', (ctx) => {
    // The raw wall impulse arrives in lumps, with an end effect that fades as 1/t: over 40 000
    // steps it scatters by 1 % about the virial pressure, over 160 000 by 0.2 %.
    const r = pressures(base, 91, 160_000);
    const smooth = Math.abs(r.P2! / r.P2vir! - 1);
    const raw = Math.abs(r.P2wall! / r.P2vir! - 1);
    expect(smooth).toBeLessThan(0.01);
    expect(raw).toBeLessThan(0.01);
    claim(ctx, {
      measured: Math.max(smooth, raw),
      tolerance: 0.01,
      seeds: [r.seed],
      statistical: true,
      note: 'relative, for the smoothed and the raw wall impulse',
    });
  });

  it('the kinetic part is N m⟨v_x²⟩ / A; collisions add the excluded-area excess @claim:particle-lab/kinetic-pressure @concept:pressure-from-collisions', (ctx) => {
    // Dense enough that the excess is obvious (the second-virial theory alone is then a few
    // per cent low, so it is not compared here).
    const r = pressures({ ...base, N: 300, L: U.toSI(45, DIM.length) }, 92);
    const kinetic = (r.N * r.mvx2) / r.A;
    const { ideal } = particleLabPressureTheory(r);
    // m⟨v_x²⟩ against k_BT is the x share of the kinetic energy: 100 snapshots of 300
    // particles scatter by 0.8 % about it, so the allowance is 3 %.
    const error = Math.abs(kinetic / ideal - 1);
    expect(error).toBeLessThan(0.03);
    expect(r.P2! / kinetic - 1).toBeGreaterThan(0.1);
    expect(Math.abs(r.P2! / r.P2vir! - 1)).toBeLessThan(0.01);
    claim(ctx, { measured: error, tolerance: 0.03, seeds: [r.seed], statistical: true });
  });

  it('pressure does not depend on particle mass at fixed N, T, A @claim:particle-lab/pressure-mass @concept:ideal-gas-law', (ctx) => {
    const he = pressures({ ...base, m: NOBLE_GAS_MASS_U.He * m_u.value }, 93);
    const xe = pressures({ ...base, m: NOBLE_GAS_MASS_U.Xe * m_u.value }, 94);
    const predicted =
      particleLabPressureTheory(he).corrected / particleLabPressureTheory(xe).corrected;
    const error = Math.abs(he.P2vir! / xe.P2vir! / predicted - 1);
    expect(error).toBeLessThan(0.01);
    claim(ctx, {
      measured: error,
      tolerance: 0.01,
      seeds: [he.seed, xe.seed],
      statistical: true,
    });
  });

  it('bigger particles raise the pressure as B₂ ∝ d² predicts @claim:particle-lab/second-virial @concept:ideal-gas-law', (ctx) => {
    // Dilute enough (B₂n ≈ 0.09) that the neglected third virial term is under 1 %.
    const p = { ...base, d: 2 * ARGON.sigma, N: 100, L: U.toSI(80, DIM.length) };
    const r = pressures(p, 95);
    const { ideal, corrected } = particleLabPressureTheory(r);
    expect(r.P2vir! / ideal - 1).toBeGreaterThan(0.06);
    const error = Math.abs(r.P2vir! / corrected - 1);
    expect(error).toBeLessThan(0.015);
    expect(Math.abs(r.P2! / r.P2vir! - 1)).toBeLessThan(0.02);
    claim(ctx, { measured: error, tolerance: 0.015, seeds: [r.seed], statistical: true });
  });

  it('without walls, the virial pressure still matches the theory @claim:particle-lab/virial-periodic', (ctx) => {
    const p = { ...base, walls: WALLS.periodic, N: 150, L: U.toSI(60, DIM.length) };
    const r = pressures(p, 96);
    expect(r.P2wall).toBeUndefined();
    expect(r.P2).toBe(r.P2vir);
    const error = Math.abs(r.P2vir! / particleLabPressureTheory(r).corrected - 1);
    expect(error).toBeLessThan(0.015);
    claim(ctx, { measured: error, tolerance: 0.015, seeds: [r.seed], statistical: true });
  });
});

/**
 * The barometric profile of a gas whose equation of state has a second virial term,
 * P = nk_BT(1 + B₂n), in the local density approximation: hydrostatic balance dP/dy = −nmg
 * gives ln n + 2B₂n = C − y/H with H = k_BT/mg, and C is fixed by the particle count. Returns
 * the mean height and the shares of `bins` equal slices, as the ideal formulas do.
 */
function barometricWithB2(N: number, L: number, H: number, B2: number, bins: number) {
  const M = 4000;
  const dy = L / M;
  const density = (C: number, y: number) => {
    // Newton on f(n) = ln n + 2B₂n − (C − y/H), from the ideal value.
    const rhs = C - y / H;
    let n = Math.exp(rhs);
    for (let k = 0; k < 60; k++) n -= (Math.log(n) + 2 * B2 * n - rhs) / (1 / n + 2 * B2);
    return n;
  };
  const profile = (C: number) => Array.from({ length: M }, (_, i) => density(C, (i + 0.5) * dy));
  // Bisect C (in ln of a density) until the cylinder of width L holds N particles.
  let lo = Math.log(N / (L * L)) - 10;
  let hi = Math.log(N / (L * L)) + 10;
  for (let k = 0; k < 200; k++) {
    const C = (lo + hi) / 2;
    if (profile(C).reduce((a, b) => a + b, 0) * dy * L > N) hi = C;
    else lo = C;
  }
  const n = profile((lo + hi) / 2);
  const total = n.reduce((a, b) => a + b, 0);
  const mean = n.reduce((a, v, i) => a + v * (i + 0.5) * dy, 0) / total;
  const shares = Array.from({ length: bins }, (_, b) => {
    let sum = 0;
    for (let i = (b * M) / bins; i < ((b + 1) * M) / bins; i++) sum += n[i]!;
    return sum / total;
  });
  return { mean, shares };
}

describe('gravity @concept:boltzmann-distribution @eq:barometric-formula', () => {
  const T = 300;
  /** g for which the box is two scale heights tall: m g L / k_B T = 2. */
  const gFor = (p: ParticleLabParams) => (2 * k_B.value * T) / (p.m * p.L);

  it('with thermal walls the density falls with height as the barometric formula says @claim:particle-lab/barometric', (ctx) => {
    const p: ParticleLabParams = { ...base, N: 100, T, Tw: T, walls: WALLS.thermal, g: 0 };
    p.g = gFor(p);
    const { seed, rng, s } = start(p, 3);
    run(s, p, 20_000, rng);
    const bins = new Array<number>(8).fill(0);
    let ySum = 0;
    let frames = 0;
    // 6400 frames: the mean height then scatters by about 0.004 L between seeds (0.0053 L at
    // 3200 frames, over 200 seeds, falling as one over the square root of the frames).
    for (let k = 0; k < 6400; k++) {
      run(s, p, 100, rng);
      ySum += particleLab.observe(s, p).yMean;
      frames++;
      for (let i = 0; i < s.n; i++) bins[Math.min(7, Math.floor((s.y[i]! / s.L) * 8))]!++;
    }
    const total = bins.reduce((a, b) => a + b);
    const H = p.L / 2;
    // The disks crowd near the floor (B₂n ≈ 0.07 there), which the ideal formula ignores: it
    // puts the mean at 0.343 L, while the profile with the second virial term puts it at
    // 0.352 L, where 200 seeds find it. Without gravity the mean would be 0.5 L.
    const ideal = barometricMeanHeight(p.L, H) / p.L;
    const theory = particleLabPressureTheory({ N: p.N, T, A: p.L * p.L });
    const B2 = ((theory.corrected / theory.ideal - 1) * p.L * p.L) / p.N;
    const real = barometricWithB2(p.N, p.L, H, B2, 8);
    const mean = ySum / frames / p.L;
    const error = Math.abs(mean - real.mean / p.L);
    expect(error).toBeLessThan(0.015);
    real.shares.forEach((f, i) => expect(Math.abs(bins[i]! / total - f)).toBeLessThan(0.02));
    // The two profiles are close, but the ideal one is the limit as the gas thins out.
    expect(Math.abs(real.mean / p.L - ideal)).toBeLessThan(0.015);
    barometricBins(p.L, H, 8).forEach((f, i) =>
      expect(Math.abs(real.shares[i]! - f)).toBeLessThan(0.015),
    );
    // Bottom slice over top slice: e^{2 · 7/8} ≈ 5.75 for the ideal profile, 5.2 with B₂.
    expect(bins[0]! / bins[7]!).toBeGreaterThan(4);
    expect(bins[0]! / bins[7]!).toBeLessThan(7);
    claim(ctx, {
      measured: error,
      tolerance: 0.015,
      seeds: [seed],
      statistical: true,
      note: 'mean height, as a fraction of the box',
    });
  });

  it('with reflecting walls the total energy, now including m g y, is conserved @claim:particle-lab/gravity-energy', (ctx) => {
    const p: ParticleLabParams = { ...base, N: 100, T, walls: WALLS.reflecting, g: 0 };
    p.g = gFor(p);
    const r = energyError(p, 5, 20_000);
    expect(r.error).toBeLessThan(2e-3);
    // The gas started spread evenly through the box: falling, it turned m g y into heat.
    expect(r.o.T).toBeGreaterThan(r.o0.T * 1.1);
    expect(r.o.g).toBeCloseTo(p.g, 3);
    claim(ctx, {
      measured: r.error,
      tolerance: 2e-3,
      seeds: [r.seed],
      statistical: true,
      note: 'relative, over 20 000 steps',
    });
  });

  it('acts only with walls, shows in the snapshot, and can be switched on mid-run', () => {
    const p: ParticleLabParams = { ...base, N: 40, walls: WALLS.periodic, g: 1e12 };
    const { rng, s } = start(p, 6);
    expect(particleLab.observe(s, p).g).toBe(0);
    expect(decodeParticleSnapshot(particleLab.snapshot!(s)).g).toBe(0);
    const q = { ...p, walls: WALLS.reflecting, g: 0 };
    expect(particleLab.reconfigure!(s, p, q, rng)).toBe(true);
    expect(particleLab.observe(s, q).g).toBe(0);
    const r = { ...q, g: 2e12 };
    expect(particleLab.reconfigure!(s, q, r, rng)).toBe(true);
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

  it('conserves energy with the attractive tail switched on @claim:particle-lab/lj-energy', (ctx) => {
    const p = { ...lj, walls: WALLS.periodic, N: 150, L: U.toSI(60, DIM.length), T: 120 };
    const { seed, rng, s } = start(p, 21);
    const o0 = particleLab.observe(s, p);
    run(s, p, 20_000, rng);
    // The energy can be near zero here, so compare the drift with the kinetic energy.
    const error = Math.abs(particleLab.observe(s, p).E - o0.E) / (o0.N * o0.Ek);
    expect(error).toBeLessThan(2e-3);
    claim(ctx, {
      measured: error,
      tolerance: 2e-3,
      seeds: [seed],
      statistical: true,
      note: 'relative to the kinetic energy, over 20 000 steps',
    });
  });

  it('switching it on mid-run changes the potential energy, not the velocities, and shows in the snapshot', () => {
    const p = { ...base, N: 150, L: U.toSI(30, DIM.length) };
    const { rng, s } = start(p, 22);
    run(s, p, 2_000, rng);
    const before = particleLab.observe(s, p);
    const q = { ...p, attraction: 1 };
    expect(particleLab.reconfigure!(s, p, q, rng)).toBe(true);
    const after = particleLab.observe(s, q);
    expect(after.Ek).toBe(before.Ek);
    expect(after.E).toBeLessThan(before.E);
    expect(after.attraction).toBe(1);
    expect(decodeParticleSnapshot(particleLab.snapshot!(s)).attraction).toBe(true);
  });

  it('pressure falls below the ideal gas below the Boyle temperature and rises above it, as B₂ predicts @claim:particle-lab/boyle-temperature @eq:compressibility-factor', (ctx) => {
    const TB = ljBoyleTemperature(2, 2.5) * ARGON.epsilonOverK; // ≈ 170 K for argon
    let worst = 0;
    const seeds: number[] = [];
    for (const T of [90, 400]) {
      const p = { ...lj, walls: WALLS.periodic, N: 150, L: U.toSI(60, DIM.length), T };
      const { seed, rng, s } = start(p, 7);
      seeds.push(seed);
      run(s, p, 5_000, rng);
      const a = particleLab.observe(s, p);
      // 160 000 steps: near 100 K the pressure wanders slowly (the gas gathers into loose
      // clusters and lets them go), so 40 000 steps scattered by 0.5 % about the B₂ theory,
      // with rare runs 2.5 % off; 160 000 scatter by 0.3 %, and no run of 100 passed 1.3 %.
      let Tm = 0;
      for (let k = 0; k < 400; k++) {
        run(s, p, 400, rng);
        Tm += particleLab.observe(s, p).T / 400;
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
      const error = Math.abs(P2vir / corrected - 1);
      expect(error).toBeLessThan(0.02);
      worst = Math.max(worst, error);
    }
    claim(ctx, {
      measured: worst,
      tolerance: 0.02,
      seeds,
      statistical: true,
      note: 'relative to the B₂ theory, at 90 K and 400 K',
    });
  });

  it('cold walls gather attracting disks into clusters, condensation-like clustering; without attraction it stays a gas @claim:particle-lab/condensation @concept:phase-transitions', (ctx) => {
    const cold = {
      ...base,
      walls: WALLS.thermal,
      Tw: 30,
      T: 30,
      N: 150,
      L: U.toSI(30, DIM.length),
    };
    const seeds: number[] = [];
    const result = [0, 1].map((attraction) => {
      const p = { ...cold, attraction };
      const { seed, rng, s } = start(p, 3);
      seeds.push(seed);
      run(s, p, 30_000, rng);
      // The gas's neighbour count in one snapshot scatters by 12 %: average ten, 1000 steps
      // apart.
      let nb = neighbours(s);
      for (let k = 1; k < 10; k++) {
        run(s, p, 1000, rng);
        nb += neighbours(s);
      }
      const o = particleLab.observe(s, p);
      const eps = ARGON.epsilonOverK * k_B.value;
      return { neighbours: nb / 10, potential: (o.E - o.N * o.Ek) / (o.N * eps) };
    });
    const ratio = result[1]!.neighbours / result[0]!.neighbours;
    expect(ratio).toBeGreaterThan(3);
    expect(result[1]!.potential).toBeLessThan(-0.5);
    expect(Math.abs(result[0]!.potential)).toBeLessThan(0.05);
    claim(ctx, {
      measured: 3 / ratio,
      tolerance: 1,
      seeds,
      statistical: true,
      note: '3 over the ratio of neighbours with and without attraction',
    });
  });
});

describe('Particle Lab: tracer displacement (curriculum 5.4)', () => {
  /**
   * Mean squared displacement about the centre of mass, SI. The random start leaves the gas
   * a small net momentum, which periodic boundaries conserve, so the whole gas drifts: in the
   * laboratory frame (the `msd` observable) that adds |V_cm|² t², a ballistic term. With equal
   * masses the centre of mass moves by the mean displacement, so subtract its square.
   */
  function msdAboutCentre(s: ParticleLabState): number {
    let mx = 0;
    let my = 0;
    let m2 = 0;
    for (let i = 0; i < s.n; i++) {
      mx += s.dx[i]!;
      my += s.dy[i]!;
      m2 += s.dx[i]! ** 2 + s.dy[i]! ** 2;
    }
    mx /= s.n;
    my /= s.n;
    return U.toSI(m2 / s.n - mx * mx - my * my, DIM.area);
  }

  it('mean squared displacement is ballistic at first and grows linearly later @claim:particle-lab/diffusion @concept:diffusion-and-brownian-motion', (ctx) => {
    const p = { ...base, walls: WALLS.periodic, N: 150, L: U.toSI(40, DIM.length) };
    // The slopes come from the displacement about the centre of mass (above). In the
    // laboratory frame the drift raised the late slope over the early one by 7 % on average
    // (600 seeds), which earlier versions of this test put down to the 2D long-time tail.
    // One run's slope ratio scatters by 0.21, so average over 12 independent runs: 0.058.
    const runs = 12;
    const seeds: number[] = [];
    const samples = Array.from({ length: 6 }, () => ({ t: 0, msd: 0 }));
    let ballistic = 0;
    for (let r = 0; r < runs; r++) {
      const { seed, rng, s } = start(p, 21 + r);
      seeds.push(seed);
      run(s, p, 2000, rng); // equilibrate
      particleLab.actions!.markOrigin!(s, p, rng);
      const o0 = particleLab.observe(s, p);
      expect(o0.msd).toBe(0);
      // Ballistic: ⟨r²⟩ = ⟨v²⟩ t² long before the first collision (laboratory frame).
      run(s, p, 3, rng);
      const o1 = particleLab.observe(s, p);
      ballistic = Math.max(ballistic, Math.abs(o1.msd / (o0.v2 * o1.tMsd ** 2) - 1));
      for (let k = 0; k < 6; k++) {
        run(s, p, 4000, rng);
        samples[k]!.t += particleLab.observe(s, p).tMsd / runs;
        samples[k]!.msd += msdAboutCentre(s) / runs;
      }
    }
    expect(ballistic).toBeLessThan(0.02);
    // Diffusive: after many collisions the slope settles, ⟨r²⟩(2t) ≈ 2⟨r²⟩(t) − const. The
    // claim holds over this window, 20 to 61 τ after the origin (44 to 131 ps). It is not strict
    // asymptotic linearity: in an infinite 2D fluid the velocity correlations decay only as
    // 1/t (Alder and Wainwright 1970), so no constant asymptotic D exists; this finite periodic
    // box cuts the tail off, with finite-size effects. Over this window the late slope is
    // 1.4 ± 0.9 % above the early one (600 seeds), well inside the scatter.
    const slope = (a: number, b: number) =>
      (samples[b]!.msd - samples[a]!.msd) / (samples[b]!.t - samples[a]!.t);
    const error = Math.abs(slope(3, 5) / slope(1, 3) - 1);
    expect(error).toBeLessThan(0.3);
    // Unwrapped: particles wander further than the box, which never happens in raw positions.
    expect(Math.sqrt(samples[5]!.msd)).toBeGreaterThan(0.5 * U.toSI(40, DIM.length));
    claim(ctx, {
      measured: error,
      tolerance: 0.3,
      seeds,
      statistical: true,
      note: 'late slope over early slope, minus 1, about the centre of mass, over 20 to 61 τ',
    });
  });

  it('inside walls the displacement saturates at the size of the box @claim:particle-lab/msd-walls @concept:diffusion-and-brownian-motion', (ctx) => {
    const p = { ...base, walls: WALLS.reflecting, N: 60, L: U.toSI(15, DIM.length) };
    const L = U.toSI(15, DIM.length);
    // Start and end positions independent and uniform over a square of side L give
    // ⟨r²⟩ = 2 × L²/6 = L²/3 (init's jittered lattice gives 0.331 L²). Four independent runs
    // are measured at 30 000 and 60 000 steps (about 76 and 150 τ, after the mean has
    // settled), and both averages must lie within 0.08 L² of L²/3: a frozen gas gives 0, and
    // a growing displacement fails one of the two. Over 400 seeds one run's value at 30 000
    // steps averaged 0.331 L² and spread by 0.034 L², a four-run average by 0.019 L², so
    // 0.08 L² is more than 4 of those: a normal tail puts the failure rate below 1 in 10,000.
    const ns = [5, 6, 7, 8];
    const seeds: number[] = [];
    const averages = [0, 0];
    for (const n of ns) {
      const { seed, rng, s } = start(p, n);
      seeds.push(seed);
      for (const k of [0, 1]) {
        run(s, p, 30_000, rng);
        averages[k]! += particleLab.observe(s, p).msd / (L * L) / ns.length;
      }
    }
    const error = Math.max(...averages.map((a) => Math.abs(a - 1 / 3)));
    expect(error).toBeLessThan(0.08);
    claim(ctx, {
      measured: error,
      tolerance: 0.08,
      seeds,
      statistical: true,
      note: 'msd over L² minus 1/3, the larger of the two late-time averages',
    });
  });
});
