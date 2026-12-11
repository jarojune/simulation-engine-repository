import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { b_Wien, k_B, sigma_SB } from '@simengr/kernel/constants';
import { adaptiveSimpson } from '@simengr/kernel';
import { createRng } from '@simengr/kernel';
import {
  bandFraction,
  bandFractionBetween,
  biotNumber,
  blackbodyColor,
  blackbodyExitance,
  coolingTime,
  einsteinD,
  heatKernel,
  langevinMsd,
  linearProfile,
  newtonCooling,
  ornsteinFurthMsd,
  parallelPlatesFlux,
  parallelResistance,
  peakWavelength,
  planckExitance,
  radiativeCoefficient,
  randomWalkD,
  randomWalkMsd,
  seriesResistance,
  seriesWall,
  slabCenterTemperature,
  slabEigenvalues,
  slabMeanTemperature,
  slabResistance,
  slabSolution,
  smallBodyExchange,
  stokesDrag,
} from './heat-transfer.js';
import * as heatTransfer from './heat-transfer.js';

const rel = (a: number, b: number) => Math.abs(a - b) / Math.abs(b);

describe('conduction', () => {
  it('series and parallel resistances combine like electrical ones @concept:conduction', () => {
    expect(seriesResistance([1, 2, 3])).toBe(6);
    expect(parallelResistance([2, 2])).toBeCloseTo(1, 15);
    expect(slabResistance(0.2, 0.8, 2)).toBeCloseTo(0.125, 15);
  });

  it('a layered wall drops temperature in proportion to each resistance @concept:conduction', () => {
    // 10 cm brick (k = 0.8) + 5 cm insulation (k = 0.04): the insulation dominates.
    const w = seriesWall(
      [
        { L: 0.1, k: 0.8 },
        { L: 0.05, k: 0.04 },
      ],
      293.15,
      273.15,
    );
    expect(w.R).toBeCloseTo(0.125 + 1.25, 12);
    expect(w.Qdot).toBeCloseTo(20 / 1.375, 12);
    expect(w.temps[1]! - w.temps[2]!).toBeCloseTo((20 * 1.25) / 1.375, 10);
    expect(w.temps).toHaveLength(3);
  });

  it('the steady profile in a uniform slab is linear @concept:conduction', () => {
    expect(linearProfile(0, 1, 400, 300)).toBe(400);
    expect(linearProfile(0.25, 1, 400, 300)).toBeCloseTo(375, 12);
    expect(linearProfile(1, 1, 400, 300)).toBeCloseTo(300, 12);
  });

  it('the heat kernel conserves heat and spreads with variance 2αt per axis @concept:conduction', () => {
    const alpha = 1e-5;
    const t = 30;
    const one = adaptiveSimpson((x) => heatKernel(Math.abs(x), t, alpha, 1), -0.2, 0.2, 1e-13);
    expect(one).toBeCloseTo(1, 9);
    const varX = adaptiveSimpson((x) => x * x * heatKernel(Math.abs(x), t, alpha, 1), -0.2, 0.2);
    expect(rel(varX, 2 * alpha * t)).toBeLessThan(1e-8);
    // 2D: ∫ 2πr K dr = 1.
    const two = adaptiveSimpson((r) => 2 * Math.PI * r * heatKernel(r, t, alpha, 2), 0, 0.2);
    expect(two).toBeCloseTo(1, 9);
  });

  it('slab eigenvalues solve ζ tan ζ = Bi and match tables @concept:convection-and-lumped-cooling', () => {
    // mpmath bisection on ζ sin ζ − Bi cos ζ.
    const z1 = slabEigenvalues(1, 3);
    expect(z1[0]).toBeCloseTo(0.860_333_589_019_379_8, 13);
    expect(z1[1]).toBeCloseTo(3.425_618_459_481_728, 13);
    expect(z1[2]).toBeCloseTo(6.437_298_179_171_947, 13);
    expect(slabEigenvalues(0.1, 1)[0]).toBeCloseTo(0.311_052_848_200_297_7, 13);
    expect(slabEigenvalues(10, 1)[0]).toBeCloseTo(1.428_870_011_214_077, 13);
    for (const Bi of [0.01, 0.5, 3, 50])
      for (const z of slabEigenvalues(Bi, 10)) expect(z * Math.tan(z)).toBeCloseTo(Bi, 8);
  });

  it('the slab mean temperature matches the exact series (mpmath) @concept:convection-and-lumped-cooling', () => {
    expect(slabMeanTemperature(0.1, 0.5)).toBeCloseTo(0.952_573_985_238_223_3, 12);
    expect(slabMeanTemperature(1, 0.5)).toBeCloseTo(0.681_104_565_446_720_5, 12);
    expect(slabMeanTemperature(1, 0.2)).toBeCloseTo(0.851_595_457_687_297_2, 12);
    expect(slabMeanTemperature(10, 0.5)).toBeCloseTo(0.315_016_267_147_900_2, 12);
    expect(slabMeanTemperature(10, 0.2)).toBeCloseTo(0.583_262_032_570_176_5, 12);
    // At Fo = 0 nothing has cooled yet.
    expect(slabMeanTemperature(1, 0, 400)).toBeCloseTo(1, 3);
    expect(slabCenterTemperature(1, 0.5)).toBeGreaterThan(slabMeanTemperature(1, 0.5));
    // Surface temperature: Newton's law at the face, −k ∂T/∂x = h T_s, so the mean falls as
    // dθ̄/dFo = −Bi θ_s.
    const sol = slabSolution(1);
    const dFo = 1e-5;
    const rate = (sol.mean(0.5 + dFo) - sol.mean(0.5 - dFo)) / (2 * dFo);
    expect(rate).toBeCloseTo(-1 * sol.surface(0.5), 6);
  });

  it('the lumped model is right for small Biot numbers and wrong for large ones @concept:convection-and-lumped-cooling', () => {
    for (const Fo of [0.2, 1, 5]) {
      const lumped = Math.exp(-0.01 * Fo);
      // ζ₁² ≈ Bi − Bi²/3, so the lumped error stays a small fraction of a per cent of θ_i.
      expect(Math.abs(slabMeanTemperature(0.01, Fo) - lumped)).toBeLessThan(2e-4);
    }
    // At Bi = 10 the surface resistance no longer dominates: lumped cooling is far too fast.
    expect(Math.exp(-10 * 0.5)).toBeLessThan(slabMeanTemperature(10, 0.5) / 40);
  });
});

describe('lumped cooling', () => {
  it('Newton cooling decays exponentially and inverts exactly @concept:convection-and-lumped-cooling', () => {
    expect(newtonCooling(300, 363.15, 293.15, 600)).toBeCloseTo(335.607_146_179_884_3, 10);
    fc.assert(
      fc.property(
        fc.double({ min: 280, max: 400, noNaN: true }),
        fc.double({ min: 0.01, max: 3, noNaN: true }),
        (T0, s) => {
          const Tinf = 290;
          fc.pre(Math.abs(T0 - Tinf) > 1);
          const tau = 100;
          const T = newtonCooling(s * tau, T0, Tinf, tau);
          return rel(coolingTime(T, T0, Tinf, tau), s * tau) < 1e-9;
        },
      ),
    );
    expect(biotNumber(10, 0.01, 0.6)).toBeCloseTo(1 / 6, 15);
  });
});

describe('radiation', () => {
  it('Planck spectral exitance matches mpmath @concept:radiation', () => {
    expect(rel(planckExitance(500e-9, 5772), 82_430_806_291_218.42)).toBeLessThan(1e-12);
    expect(rel(planckExitance(3e-6, 1000), 12_830_152_347.214_134)).toBeLessThan(1e-12);
  });

  it('the numerical integral of the Planck spectrum equals σT⁴ @concept:radiation', () => {
    for (const T of [300, 1000, 5772]) {
      const lp = peakWavelength(T);
      // Integrate in ln λ to cover the long tails evenly.
      const total = adaptiveSimpson(
        (u) => {
          const l = lp * Math.exp(u);
          return planckExitance(l, T) * l;
        },
        -4,
        8,
        1e-12 * blackbodyExitance(T),
      );
      // The cut tails hold 15/π⁴ ∫ below/above: ≈ 1e-12 of the total.
      expect(rel(total, sigma_SB.value * T ** 4)).toBeLessThan(1e-8);
    }
  });

  it('the spectrum peaks at Wien’s λ_max = b/T @concept:radiation', () => {
    for (const T of [500, 3000, 5772]) {
      const lp = peakWavelength(T);
      expect(lp * T).toBeCloseTo(b_Wien.value, 15);
      const f = (l: number) => planckExitance(l, T);
      expect(f(lp)).toBeGreaterThan(f(lp * 1.001));
      expect(f(lp)).toBeGreaterThan(f(lp * 0.999));
    }
  });

  it('band fractions match mpmath and sum to 1 @concept:radiation', () => {
    expect(bandFraction(2_897.771_955e-6)).toBeCloseTo(0.250_054_546_780_692, 12);
    expect(bandFraction(1e-3)).toBeCloseTo(3.207_697_840_448_897e-4, 14);
    expect(bandFraction(5e-3)).toBeCloseTo(0.633_725_871_915_910_2, 12);
    expect(bandFraction(1e-2)).toBeCloseTo(0.914_156_970_928_015_6, 12);
    expect(bandFractionBetween(380e-9, 750e-9, 5772)).toBeCloseTo(0.437_747_310_359_473_95, 12);
    // Continuity at the switch between the two methods (x = 4).
    const lt = (6.626_070_15e-34 * 299_792_458) / (4 * k_B.value);
    // dF/d ln(λT) ≈ 0.74 there, so a 2e-12 step in λT moves F by about 1.5e-12.
    expect(bandFraction(lt * (1 - 1e-12))).toBeCloseTo(bandFraction(lt * (1 + 1e-12)), 11);
    // Far into the infrared, 1 − F → 15/π⁴ · x³/3 (Rayleigh–Jeans), x = hc/(λk_BT).
    const x = lt * 4;
    expect(rel(1 - bandFraction(1), ((15 / Math.PI ** 4) * x ** 3) / 3)).toBeLessThan(0.006);
  });

  it('gray-body exchange matches mpmath @concept:radiation', () => {
    expect(rel(smallBodyExchange(0.9, 1, 310, 293), 95.185_359_087_445_09)).toBeLessThan(1e-12);
    expect(rel(parallelPlatesFlux(600, 300, 0.8, 0.5), 3_062.002_186_359_592)).toBeLessThan(1e-12);
    // Two black plates exchange σ(T₁⁴ − T₂⁴).
    expect(parallelPlatesFlux(600, 300, 1, 1)).toBeCloseTo(
      sigma_SB.value * (600 ** 4 - 300 ** 4),
      9,
    );
    // h_r (T − T_sur) is the same exchange written like convection.
    expect(radiativeCoefficient(0.9, 310, 293) * 17).toBeCloseTo(
      smallBodyExchange(0.9, 1, 310, 293),
      10,
    );
  });

  it('black-body colour lies on the Planckian locus and runs red → white → blue @concept:radiation', () => {
    // CIE 1931 chromaticities of the Planckian locus (CIE 15:2004 tables); the
    // colour-matching fit is good to a few thousandths.
    const d65 = blackbodyColor(6500);
    expect(Math.abs(d65.x - 0.313_52)).toBeLessThan(0.003);
    expect(Math.abs(d65.y - 0.323_63)).toBeLessThan(0.003);
    const a = blackbodyColor(2856);
    expect(Math.abs(a.x - 0.447_57)).toBeLessThan(0.003);
    expect(Math.abs(a.y - 0.407_45)).toBeLessThan(0.003);
    const hot = blackbodyColor(1500).rgb;
    expect(hot[0]).toBe(1);
    expect(hot[2]).toBeLessThan(hot[1]);
    const blue = blackbodyColor(20000).rgb;
    expect(blue[2]).toBe(1);
    expect(blackbodyColor(6500).hex).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('diffusion', () => {
  it('Stokes–Einstein and the Einstein relation match mpmath @concept:diffusion-and-brownian-motion', () => {
    const D = einsteinD(298.15, stokesDrag(0.89e-3, 0.5e-6));
    expect(rel(D, 4.907_462_190_889_036e-13)).toBeLessThan(1e-12);
    expect(rel(einsteinD(300, 1e-8), 4.141_947e-13)).toBeLessThan(1e-12);
    expect(randomWalkD(2, 1, 2)).toBe(1);
  });

  it('a lattice walk has ⟨r²⟩ = nℓ², linear in time @concept:diffusion-and-brownian-motion', () => {
    for (const d of [1, 2, 3] as const) {
      const walkers = 4000;
      const msd = randomWalkMsd(createRng(7 + d), { walkers, steps: 200, d, step: 0.5 });
      // ⟨r²⟩ after n steps has standard deviation ℓ²n√(2(d+2)/(3d)... ) / √walkers: allow 6%.
      for (const n of [50, 100, 200]) expect(rel(msd[n]!, n * 0.25)).toBeLessThan(0.06);
      // Slope from a least-squares fit gives 2dD = ℓ²/τ.
      let sxy = 0;
      let sxx = 0;
      for (let n = 0; n <= 200; n++) {
        sxy += n * msd[n]!;
        sxx += n * n;
      }
      expect(rel(sxy / sxx / (2 * d), randomWalkD(0.5, 1, d))).toBeLessThan(0.05);
    }
  });

  it('Langevin particles follow Ornstein–Fürth and diffuse with D = k_BT/ζ @concept:diffusion-and-brownian-motion', () => {
    const mass = 1;
    const zeta = 2;
    const kT = 1.5;
    const tauP = mass / zeta;
    const D = kT / zeta;
    const res = langevinMsd(createRng(11), {
      particles: 3000,
      steps: 4000,
      dt: 0.01,
      d: 2,
      mass,
      zeta,
      kT,
      every: 100,
    });
    // Equipartition: ⟨v²⟩ = d k_BT/m.
    expect(rel(res.v2, (2 * kT) / mass)).toBeLessThan(0.05);
    for (let i = 1; i < res.t.length; i += 8) {
      expect(rel(res.msd[i]!, ornsteinFurthMsd(res.t[i]!, D, tauP, 2))).toBeLessThan(0.08);
    }
    // Long-time slope: 2dD.
    const n = res.t.length - 1;
    const half = Math.floor(n / 2);
    const slope = (res.msd[n]! - res.msd[half]!) / (res.t[n]! - res.t[half]!);
    expect(rel(slope / 4, D)).toBeLessThan(0.12);
  });

  it('Ornstein–Fürth is ballistic at short times and diffusive at long times @concept:diffusion-and-brownian-motion', () => {
    const D = 0.75;
    const tauP = 0.5;
    // Short times: ⟨r²⟩ ≈ d (k_BT/m) t² with k_BT/m = D/τ_p.
    const t = 1e-4;
    expect(rel(ornsteinFurthMsd(t, D, tauP, 3), (3 * D * t * t) / tauP)).toBeLessThan(1e-3);
    // Long times: ⟨r²⟩ → 2dD(t − τ_p).
    expect(rel(ornsteinFurthMsd(100, D, tauP, 3), 6 * D * (100 - tauP))).toBeLessThan(1e-12);
  });
});

describe('entropy production @concept:entropy-production', () => {
  it('heat flowing downhill produces entropy at Q̇(1/T_c − 1/T_h) ≥ 0', () => {
    expect(heatTransfer.entropyProductionRate(100, 400, 300)).toBeCloseTo(
      100 * (1 / 300 - 1 / 400),
      12,
    );
    expect(heatTransfer.entropyProductionRate(100, 300, 300)).toBe(0);
    // heat forced uphill would destroy entropy: the sign says it cannot happen alone
    expect(heatTransfer.entropyProductionRate(-100, 400, 300)).toBeLessThan(0);
  });

  it('integrating k(∇T/T)² over a slab gives the same total as the reservoirs see', () => {
    const k = 50;
    const A = 0.2;
    const L = 0.1;
    const Th = 500;
    const Tc = 300;
    const grad = (Th - Tc) / L;
    const local = adaptiveSimpson(
      (x) => heatTransfer.entropyProductionDensity(k, grad, Th - grad * x) * A,
      0,
      L,
      1e-12,
    );
    const total = heatTransfer.slabEntropyProduction(k, A, L, Th, Tc);
    const Qdot = (k * A * (Th - Tc)) / L;
    expect(local).toBeCloseTo(total, 9);
    expect(total).toBeCloseTo(heatTransfer.entropyProductionRate(Qdot, Th, Tc), 9);
  });
});
