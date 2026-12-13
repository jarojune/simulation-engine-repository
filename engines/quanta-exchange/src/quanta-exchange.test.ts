import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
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
  const rng = createRng(testSeed(seed));
  return { p, rng, s: qx.init(p, rng) };
}

describe('Quanta Exchange: counting microstates @concept:entropy-as-counting', () => {
  it('in the long run every microstate is equally likely: the q_A histogram matches exact counting @claim:quanta-exchange/equal-likelihood', (ctx) => {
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
    let worst = 0;
    for (let k = 0; k <= 6; k++) {
      const f = counts[k] / samples;
      // Samples are correlated over a few steps; 5σ of the uncorrelated error, doubled.
      const sigma = Math.sqrt((exact[k]! * (1 - exact[k]!)) / samples);
      expect(Math.abs(f - exact[k]!)).toBeLessThan(10 * sigma + 1e-4);
      worst = Math.max(worst, Math.abs(f - exact[k]!) / (10 * sigma + 1e-4));
    }
    claim(ctx, {
      measured: worst,
      tolerance: 1,
      statistical: true,
      note: 'largest error in P(q_A) as a fraction of its tolerance, 10σ + 1e-4',
    });
    // And the multiplicity check is exact: Σ Ω_A Ω_B = Ω of the combined solid.
    let total = 0n;
    for (let k = 0; k <= 6; k++) total += multiplicity(3, k) * multiplicity(4, 6 - k);
    expect(total).toBe(multiplicity(7, 6));
  });

  it('exchanges conserve energy: the quanta on the oscillators always add up to q @claim:quanta-exchange/quanta-conservation', () => {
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

  it('separated solids keep their own energy @claim:quanta-exchange/separated-solids', () => {
    const { p, rng, s } = start({ NA: 20, NB: 20, q: 50, startA: 0.8, contact: CONTACT.isolated });
    qx.step(s, p, 100_000, rng);
    expect(qx.observe(s, p).qA).toBe(40);
  });

  it('S = k_B ln Ω for the whole, with ln Ω adding over the parts @claim:quanta-exchange/boltzmann-entropy @eq:boltzmann-entropy', (ctx) => {
    const { p, rng, s } = start({ NA: 10, NB: 15, q: 30 });
    qx.step(s, p, 1000, rng);
    const o = qx.observe(s, p);
    expect(o.lnOmegaA).toBeCloseTo(Math.log(Number(multiplicity(10, o.qA))), 9);
    expect(o.lnOmega).toBeCloseTo(o.lnOmegaA + o.lnOmegaB, 12);
    expect(o.S).toBeCloseTo(boltzmannEntropy.solveFor('S', { Omega: Math.exp(o.lnOmega) }), 30);
    expect(o.S / k_B).toBeCloseTo(o.lnOmega, 9);
    // toBeCloseTo(x, 9) allows a difference below 5e-10.
    claim(ctx, {
      measured: Math.max(
        Math.abs(o.lnOmegaA - Math.log(Number(multiplicity(10, o.qA)))),
        Math.abs(o.S / k_B - o.lnOmega),
      ),
      tolerance: 5e-10,
      note: 'in ln Ω',
    });
  });
});

describe('Quanta Exchange: the second law, from counting @concept:entropy-and-irreversibility', () => {
  it('from all-in-A, ln Ω climbs to within fluctuations of its maximum and stays there @claim:quanta-exchange/second-law', (ctx) => {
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
    claim(ctx, {
      measured: worst,
      tolerance: 15,
      statistical: true,
      note: 'largest ln Ω deficit over 200 checks after equilibrating',
    });
  });

  it('the most probable split is the one with equal temperatures @claim:quanta-exchange/equal-temperatures', (ctx) => {
    // k_B T/ε = 1/ln(1 + N/q) is exact only for large solids: a few per cent for hundreds of
    // oscillators, a few tenths of a per cent for thousands.
    let worst = 0;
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
      worst = Math.max(worst, Math.abs(TA - TB) / TA / tol);
    }
    claim(ctx, {
      measured: worst,
      tolerance: 1,
      note: 'largest |T_A − T_B|/T_A as a fraction of its tolerance (3 %, or 0.3 % for thousands)',
    });
  });

  it('relative fluctuations shrink like 1/√N: big systems sit at the peak @claim:quanta-exchange/fluctuation-scaling', (ctx) => {
    const widths: number[] = [];
    for (const N of [10, 1000]) {
      const d = sharedQuanta(N, N, 2 * N);
      const mean = d.probability.reduce((s, p, k) => s + p * k, 0);
      const varq = d.probability.reduce((s, p, k) => s + p * (k - mean) ** 2, 0);
      widths.push(Math.sqrt(varq) / mean);
    }
    expect(widths[0]! / widths[1]!).toBeCloseTo(10, 0);
    // toBeCloseTo(x, 0) allows a difference below 0.5.
    claim(ctx, {
      measured: widths[0]! / widths[1]! - 10,
      tolerance: 0.5,
      note: 'width ratio, N = 10 against 1000',
    });
  });

  it('Ehrenfest urn: from all on the left, the mean decays as (N/2)(1 − 2/N)^t @claim:quanta-exchange/ehrenfest-mean', (ctx) => {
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
    let worst = 0;
    for (const t of [10, 40, 120]) {
      const predicted = N / 2 + (N / 2) * Math.pow(1 - 2 / N, t);
      // Standard error of a mean of 400 runs: about √(N/4)/20 ≈ 0.18.
      expect(Math.abs(mean[t] - predicted)).toBeLessThan(0.9);
      worst = Math.max(worst, Math.abs(mean[t] - predicted));
    }
    claim(ctx, {
      measured: worst,
      tolerance: 0.9,
      statistical: true,
      note: 'balls, mean of 400 runs',
    });
  });

  it('Ehrenfest urn: the long-run N_L distribution is binomial, C(N, N_L)/2^N @claim:quanta-exchange/ehrenfest-binomial', (ctx) => {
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
    let worst = 0;
    for (let k = 0; k <= N; k++) {
      const exact = Math.exp(lnBinom(N, k)) / 2 ** N;
      expect(Math.abs(counts[k] / samples - exact)).toBeLessThan(0.01);
      worst = Math.max(worst, Math.abs(counts[k] / samples - exact));
    }
    claim(ctx, { measured: worst, tolerance: 0.01, statistical: true, note: 'in P(N_L)' });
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
  // χ² needs independent samples. Successive values of q_A are correlated over about 5.7 M hop
  // attempts (M = N_A + N_B, integrated autocorrelation time), so one sample per 30 M, where the
  // correlation is 0.01. 2000 of them carry as much information as 20 000 one per M did, since
  // those were worth about 1750 independent samples (docs/phase-3-plan.md, step 5).
  it.for([1, 3])(
    'N_A = %i: the histogram of q_A passes χ² against g(q) e^{−qε/kT} @claim:quanta-exchange/reservoir-boltzmann',
    (NA, ctx) => {
      const p = params({ NA, NB: 1000, q: 1000, startA: 0 });
      const seed = testSeed(11);
      const rng = createRng(seed);
      const s = qx.init(p, rng);
      const M = p.NA + p.NB;
      qx.step(s, p, 20 * M, rng);
      const samples = 2000;
      const counts = new Array<number>(p.q + 1).fill(0);
      for (let k = 0; k < samples; k++) {
        qx.step(s, p, 30 * M, rng);
        counts[s.qA]!++;
      }
      const x = reservoirBoltzmannFactor(M, p.q);
      const exact = sharedQuanta(NA, p.NB, p.q).probability;
      const pBoltzmann = chiSquaredTest(counts, boltzmannQuanta(NA, x, p.q)).pValue;
      const pExact = chiSquaredTest(counts, exact).pValue;
      expect(pBoltzmann).toBeGreaterThan(1e-3);
      expect(pExact).toBeGreaterThan(1e-3);
      // And the test has the power to see a reservoir 10% colder: a typical histogram of this
      // many samples, the expected counts, rejects it out of hand.
      const typical = exact.map((P) => samples * P);
      expect(chiSquaredTest(typical, boltzmannQuanta(NA, 0.9 * x, p.q)).pValue).toBeLessThan(1e-6);
      claim(ctx, {
        measured: -Math.log10(Math.min(pBoltzmann, pExact)),
        tolerance: 3,
        seeds: [seed],
        statistical: { failureRate: 2e-3 },
        note: '−log₁₀ p of χ², the smaller of two tests at α = 0.001: against Boltzmann and against exact counting',
      });
    },
  );
});
