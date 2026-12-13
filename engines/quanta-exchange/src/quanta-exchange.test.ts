import { describe, expect, it } from 'vitest';
import { createRng } from '@simengr/kernel';
import { defaultParams } from '@simengr/kernel';
import {
  CONTACT,
  QUANTA_MODES,
  type QuantaExchangeParams,
  decodeQuantaSnapshot,
  einsteinTemperature,
  quantaExchange as qx,
} from './quanta-exchange.js';
import {
  lnMultiplicity,
  multiplicity,
  sharedQuanta,
} from '@simengr/equations/models/einstein-solid';
import { boltzmannQuanta, reservoirBoltzmannFactor } from '@simengr/equations/models/stat-mech';
import { chiSquaredTest } from '@simengr/kernel';
import { boltzmannEntropy } from '@simengr/equations';
import { k_B as K_B } from '@simengr/kernel/constants';

const k_B = K_B.value;

function params(over: Partial<QuantaExchangeParams> = {}): QuantaExchangeParams {
  return { ...defaultParams(qx.params), ...over } as QuantaExchangeParams;
}

function start(over: Partial<QuantaExchangeParams> = {}, seed = 1) {
  const p = params(over);
  const rng = createRng(seed);
  return { p, rng, s: qx.init(p, rng) };
}

describe('Quanta Exchange: counting microstates @concept:entropy-as-counting', () => {
  it('in the long run every microstate is equally likely: the q_A histogram matches exact counting', () => {
    // N_A = 3, N_B = 4, q = 6: P(q_A) = Ω_A Ω_B / Ω_total, from C(q + N − 1, q).
    const { p, rng, s } = start({ NA: 3, NB: 4, q: 6, startA: 1 });
    const exact = sharedQuanta(3, 4, 6).probability;
    const counts = new Array(7).fill(0);
    qx.step(s, p, 2000, rng);
    const samples = 200_000;
    for (let i = 0; i < samples; i++) {
      qx.step(s, p, 5, rng);
      counts[qx.observe(s, p).qA]++;
    }
    for (let k = 0; k <= 6; k++) {
      const f = counts[k] / samples;
      // Samples are correlated over a few steps; 5σ of the uncorrelated error, doubled.
      const sigma = Math.sqrt((exact[k]! * (1 - exact[k]!)) / samples);
      expect(Math.abs(f - exact[k]!)).toBeLessThan(10 * sigma + 1e-4);
    }
    // And the multiplicity check is exact: Σ Ω_A Ω_B = Ω of the combined solid.
    let total = 0n;
    for (let k = 0; k <= 6; k++) total += multiplicity(3, k) * multiplicity(4, 6 - k);
    expect(total).toBe(multiplicity(7, 6));
  });

  it('exchanges conserve energy: the quanta on the oscillators always add up to q', () => {
    const { p, rng, s } = start({ NA: 30, NB: 50, q: 120 });
    for (let i = 0; i < 50; i++) {
      qx.step(s, p, 997, rng);
      let a = 0,
        all = 0;
      s.n.forEach((v, j) => {
        expect(v).toBeGreaterThanOrEqual(0);
        all += v;
        if (j < 30) a += v;
      });
      expect(all).toBe(120);
      expect(a).toBe(s.qA);
    }
  });

  it('separated solids keep their own energy', () => {
    const { p, rng, s } = start({ NA: 20, NB: 20, q: 50, startA: 0.8, contact: CONTACT.isolated });
    qx.step(s, p, 100_000, rng);
    expect(qx.observe(s, p).qA).toBe(40);
  });

  it('S = k_B ln Ω for the whole, with ln Ω adding over the parts @eq:boltzmann-entropy', () => {
    const { p, rng, s } = start({ NA: 10, NB: 15, q: 30 });
    qx.step(s, p, 1000, rng);
    const o = qx.observe(s, p);
    expect(o.lnOmegaA).toBeCloseTo(Math.log(Number(multiplicity(10, o.qA))), 9);
    expect(o.lnOmega).toBeCloseTo(o.lnOmegaA + o.lnOmegaB, 12);
    expect(o.S).toBeCloseTo(boltzmannEntropy.solveFor('S', { Omega: Math.exp(o.lnOmega) }), 30);
    expect(o.S / k_B).toBeCloseTo(o.lnOmega, 9);
  });
});

describe('Quanta Exchange: the second law, from counting @concept:entropy-and-irreversibility', () => {
  it('from all-in-A, ln Ω climbs to within fluctuations of its maximum and stays there', () => {
    const { p, rng, s } = start({ NA: 200, NB: 200, q: 400, startA: 1 });
    const o0 = qx.observe(s, p);
    expect(o0.lnOmegaDeficit).toBeGreaterThan(100);
    // Entropy rises (in blocks: single steps can go either way).
    let last = o0.lnOmega;
    for (let b = 0; b < 10; b++) {
      qx.step(s, p, 2000, rng);
      const o = qx.observe(s, p);
      if (o.lnOmegaDeficit > 20) expect(o.lnOmega).toBeGreaterThan(last);
      last = o.lnOmega;
    }
    // Then it fluctuates around the most probable split: deficits of order 1, never back near 100.
    let worst = 0;
    for (let b = 0; b < 200; b++) {
      qx.step(s, p, 500, rng);
      worst = Math.max(worst, qx.observe(s, p).lnOmegaDeficit);
    }
    expect(worst).toBeLessThan(15);
  });

  it('the most probable split is the one with equal temperatures', () => {
    // k_B T/ε = 1/ln(1 + N/q) is exact only for large solids: a few per cent for hundreds of
    // oscillators, a few tenths of a per cent for thousands.
    for (const [NA, NB, q, tol] of [
      [100, 300, 400, 0.03],
      [50, 50, 300, 0.03],
      [300, 60, 100, 0.03],
      [2000, 3000, 6000, 0.003],
    ] as const) {
      const k = sharedQuanta(NA, NB, q).mostProbable;
      const TA = einsteinTemperature(NA, k, 1e-21);
      const TB = einsteinTemperature(NB, q - k, 1e-21);
      expect(Math.abs(TA - TB) / TA).toBeLessThan(tol);
    }
  });

  it('relative fluctuations shrink like 1/√N: big systems sit at the peak', () => {
    const widths: number[] = [];
    for (const N of [10, 1000]) {
      const d = sharedQuanta(N, N, 2 * N);
      const mean = d.probability.reduce((s, p, k) => s + p * k, 0);
      const varq = d.probability.reduce((s, p, k) => s + p * (k - mean) ** 2, 0);
      widths.push(Math.sqrt(varq) / mean);
    }
    expect(widths[0]! / widths[1]!).toBeCloseTo(10, 0);
  });

  it('Ehrenfest urn: from all on the left, the mean decays as (N/2)(1 − 2/N)^t', () => {
    const N = 50,
      runs = 400,
      T = 120;
    const mean = new Array(T + 1).fill(0);
    for (let r = 0; r < runs; r++) {
      const { p, rng, s } = start({ mode: QUANTA_MODES.urn, balls: N, startL: 1 }, r + 1);
      mean[0] += s.NL / runs;
      for (let t = 1; t <= T; t++) {
        qx.step(s, p, 1, rng);
        mean[t] += s.NL / runs;
      }
    }
    for (const t of [10, 40, 120]) {
      const predicted = N / 2 + (N / 2) * Math.pow(1 - 2 / N, t);
      // Standard error of a mean of 400 runs: about √(N/4)/20 ≈ 0.18.
      expect(Math.abs(mean[t] - predicted)).toBeLessThan(0.9);
    }
  });

  it('Ehrenfest urn: the long-run N_L distribution is binomial, C(N, N_L)/2^N', () => {
    const N = 10;
    const { p, rng, s } = start({ mode: QUANTA_MODES.urn, balls: N, startL: 1 });
    qx.step(s, p, 1000, rng);
    const counts = new Array(N + 1).fill(0);
    const samples = 100_000;
    for (let i = 0; i < samples; i++) {
      qx.step(s, p, 3, rng);
      counts[s.NL]++;
    }
    const obs = qx.observe(s, p);
    expect(obs.lnOmega).toBeCloseTo(Math.log(Number(multiplicity(2, 0))) + lnBinom(N, s.NL), 9);
    for (let k = 0; k <= N; k++) {
      const exact = Math.exp(lnBinom(N, k)) / 2 ** N;
      expect(Math.abs(counts[k] / samples - exact)).toBeLessThan(0.01);
    }
  });
});

function lnBinom(n: number, k: number) {
  // C(n, k) = Ω(k + 1, n − k) for an Einstein solid: a cheap independent route.
  return lnMultiplicity(k + 1, n - k);
}

describe('Quanta Exchange engine plumbing', () => {
  it('gather puts everything back in A (or the left urn); contact and ε change live', () => {
    const { p, rng, s } = start({ NA: 20, NB: 20, q: 40, startA: 0.5 });
    qx.step(s, p, 1000, rng);
    qx.actions!.gather!(s, p, rng);
    expect(qx.observe(s, p).qA).toBe(40);
    const next = { ...p, contact: CONTACT.isolated, eps: p.eps * 2 };
    expect(qx.reconfigure!(s, p, next, rng)).toBe(true);
    expect(qx.observe(s, next).TA).toBeCloseTo(2 * einsteinTemperature(20, 40, p.eps), 6);
    expect(qx.reconfigure!(s, next, { ...next, q: 41 }, rng)).toBe(false);
    const snap = decodeQuantaSnapshot(qx.snapshot!(s));
    expect(snap.NA).toBe(20);
    expect(snap.n.length).toBe(40);
    expect(Array.from(snap.n).reduce((a, b) => a + b, 0)).toBe(40);
  });

  it('reproduces a run exactly from the same seed', () => {
    const a = start({}, 7),
      b = start({}, 7);
    qx.step(a.s, a.p, 5000, a.rng);
    qx.step(b.s, b.p, 5000, b.rng);
    expect(Array.from(a.s.n)).toEqual(Array.from(b.s.n));
  });
});

describe('a small solid in contact with a reservoir @concept:boltzmann-distribution @eq:boltzmann-probability', () => {
  // One snapshot of q_A per M hop attempts: by then the small solid has had about one chance
  // to give and one to receive, so successive samples are close to independent.
  it.each([1, 3])('N_A = %i: the histogram of q_A passes χ² against g(q) e^{−qε/kT}', (NA) => {
    const p = params({ NA, NB: 1000, q: 1000, startA: 0 });
    const rng = createRng(11);
    const s = qx.init(p, rng);
    const M = p.NA + p.NB;
    qx.step(s, p, 20 * M, rng);
    const counts = new Array<number>(p.q + 1).fill(0);
    for (let k = 0; k < 20000; k++) {
      qx.step(s, p, M, rng);
      counts[s.qA]!++;
    }
    const x = reservoirBoltzmannFactor(M, p.q);
    expect(chiSquaredTest(counts, boltzmannQuanta(NA, x, p.q)).pValue).toBeGreaterThan(1e-3);
    expect(chiSquaredTest(counts, sharedQuanta(NA, p.NB, p.q).probability).pValue).toBeGreaterThan(
      1e-3,
    );
    // A reservoir 10% colder would be rejected out of hand.
    expect(chiSquaredTest(counts, boltzmannQuanta(NA, 0.9 * x, p.q)).pValue).toBeLessThan(1e-10);
  });
});
