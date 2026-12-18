/**
 * Claims of the head-loss laws (phase 5, step 4), tagged `@claim:head-loss/<id>` (ADR 0017).
 *
 * Classes: independent routes (EPANET's forms against the textbook SI forms in the registry,
 * Swamee–Jain against Colebrook–White, a line-by-line port of EPANET's C against these
 * functions, analytic gradients against finite differences) and exact limits (f = 64/Re in
 * laminar flow; Dunlop's cubic meeting its neighbours in value and slope). Conservation and
 * statistical claims do not apply: these are deterministic pointwise laws with no ledger.
 * Convergence does not apply either: nothing is discretised (Colebrook–White's numerical
 * solve is the registry's, checked by its round-trip contract). Reference data: the
 * coefficients printed in the EPANET 2.2 User Manual (Table 3.1 and chapter 13).
 *
 * The grids are fixed, so no test draws a seed.
 */

import { describe, expect, it } from 'vitest';
import { claim } from '@simengr/verify/conformance';
import { requireEquation } from '../equations/registry.js';
import {
  EPANET_M3_PER_FT3,
  EPANET_M_PER_FT,
  EPANET_VISCOSITY,
  HAZEN_WILLIAMS_EXPONENT,
  chezyManningResistance,
  darcyWeisbachHeadLoss,
  darcyWeisbachHeadLossGradient,
  darcyWeisbachResistance,
  dunlopFrictionFactor,
  dunlopFrictionFactorSlope,
  frictionFactor,
  frictionFactorSlope,
  hazenWilliamsResistance,
  laminarFrictionFactor,
  laminarFrictionFactorSlope,
  minorLossResistance,
  pipeReynolds,
  powerLawHeadLoss,
  powerLawHeadLossGradient,
  swameeJainFrictionFactor,
  swameeJainFrictionFactorSlope,
} from './head-loss.js';

const relErr = (a: number, b: number) => Math.abs(a / b - 1);

/** Geometric grid of n points from lo to hi. */
const geom = (lo: number, hi: number, n: number) =>
  Array.from({ length: n }, (_, i) => lo * (hi / lo) ** (i / (n - 1)));

/** Pipes from 25 mm to 2 m, at mean velocities from 0.1 to 4 m/s. */
const DIAMETERS = [0.025, 0.05, 0.1, 0.3, 1, 2];
const VELOCITIES = [0.1, 0.5, 1, 2, 4];
const PIPES = DIAMETERS.flatMap((D) =>
  VELOCITIES.map((v) => ({ D, L: 500, Q: (v * Math.PI * D * D) / 4 })),
);

describe('EPANET’s forms against the textbook SI forms', () => {
  it('Hazen–Williams within 0.25 % of v = 0.849 C R^0.63 S^0.54, C from 60 to 150 @claim:head-loss/hazen-williams-si', (ctx) => {
    const eq = requireEquation('hazen-williams');
    let worst = 0;
    for (const { D, L, Q } of PIPES)
      for (const C of [60, 100, 130, 150]) {
        const h = powerLawHeadLoss(Q, hazenWilliamsResistance(L, D, C), HAZEN_WILLIAMS_EXPONENT);
        worst = Math.max(worst, relErr(h, eq.solveFor('h', { Q, C, D, L })));
      }
    claim(ctx, {
      measured: worst,
      tolerance: 2.5e-3,
      note: 'EPANET rounds the exponents to 1.852 and 4.871 (1/0.54 = 1.85185, 2.63/0.54 = 4.87037) and its coefficient to 4.727 ft-units',
    });
  });

  it('Darcy–Weisbach within 0.1 % of 8 f L Q²/(π² g_n D⁵) @claim:head-loss/darcy-weisbach-si', (ctx) => {
    const eq = requireEquation('darcy-weisbach');
    let worst = 0;
    for (const { D, L, Q } of PIPES)
      for (const f of [0.01, 0.02, 0.05]) {
        const h = f * darcyWeisbachResistance(L, D) * Q * Q;
        worst = Math.max(worst, relErr(h, eq.solveFor('h', { f, L, Q, D })));
      }
    claim(ctx, {
      measured: worst,
      tolerance: 1e-3,
      note: 'EPANET takes g = 32.2 ft/s² (9.8146 m/s²) where the registry takes g_n = 9.80665 m/s²',
    });
  });

  it('Chezy–Manning within 0.75 % of Q = (1/n) A R^(2/3) S^(1/2) @claim:head-loss/chezy-manning-si', (ctx) => {
    const eq = requireEquation('chezy-manning');
    let worst = 0;
    for (const { D, L, Q } of PIPES)
      for (const n of [0.009, 0.013, 0.02]) {
        const h = powerLawHeadLoss(Q, chezyManningResistance(L, D, n), 2);
        worst = Math.max(worst, relErr(h, eq.solveFor('h', { n, L, Q, D })));
      }
    claim(ctx, {
      measured: worst,
      tolerance: 7.5e-3,
      note: 'EPANET uses 1.49 for 1 m^(1/3) in feet (0.3048^(-1/3) = 1.4860) and the exponent 1.333 for 4/3',
    });
  });

  it('minor losses within 0.1 % of K v²/(2 g_n) @claim:head-loss/minor-loss-si', (ctx) => {
    const eq = requireEquation('minor-loss');
    let worst = 0;
    for (const { D, Q } of PIPES)
      for (const K of [0.1, 0.5, 10]) {
        const h = powerLawHeadLoss(Q, minorLossResistance(K, D), 2);
        worst = Math.max(worst, relErr(h, eq.solveFor('h', { K, Q, D })));
      }
    claim(ctx, {
      measured: worst,
      tolerance: 1e-3,
      note: 'EPANET’s 0.02517 is 8/(π² × 32.2 ft/s²), rounded',
    });
  });
});

describe('the friction factor', () => {
  const ROUGHNESS = [0, 1e-6, 1e-5, 1e-4, 1e-3, 1e-2];

  it('Swamee–Jain within 3.5 % of Colebrook–White for 4000 ≤ Re ≤ 10⁸, ε/D ≤ 0.01 @claim:head-loss/swamee-jain', (ctx) => {
    const cw = requireEquation('colebrook-white');
    const D = 0.1;
    let worst = 0;
    for (const re of geom(4000, 1e8, 41))
      for (const rel of ROUGHNESS) {
        // Colebrook–White solved for f numerically (the registry's fallback); a smooth wall
        // is the limit ε → 0, taken at ε/D = 10⁻¹².
        const fCW = cw.solveFor('f', { eps: Math.max(rel, 1e-12) * D, D, Re: re });
        worst = Math.max(worst, relErr(frictionFactor(re, rel), fCW));
      }
    claim(ctx, {
      measured: worst,
      tolerance: 0.035,
      note: 'largest near Re = 4000 with ε/D = 0.01; under 2.2 % for Re ≥ 10⁴',
    });
  });

  it('is 64/Re up to Re = 2000, and Hagen–Poiseuille’s head loss is linear in Q @claim:head-loss/laminar', (ctx) => {
    let worst = 0;
    for (const re of geom(1e-3, 2000, 50))
      worst = Math.max(worst, relErr(frictionFactor(re, 0.01), 64 / re));
    // The laminar branch of the head loss, h = 16π ν D r Q, against f(Re) r Q|Q| with f = 64/Re.
    const D = 0.05;
    const r = darcyWeisbachResistance(100, D);
    for (const Q of geom(1e-9, 1e-4, 30)) {
      const re = pipeReynolds(Q, D, EPANET_VISCOSITY);
      if (re > 2000) continue;
      const h = darcyWeisbachHeadLoss(Q, r, D, 1e-4, EPANET_VISCOSITY);
      worst = Math.max(worst, relErr(h, (64 / re) * r * Q * Q));
      worst = Math.max(worst, relErr(-h, darcyWeisbachHeadLoss(-Q, r, D, 1e-4, EPANET_VISCOSITY)));
    }
    claim(ctx, { measured: worst, tolerance: 1e-13 });
  });

  it('Dunlop’s cubic meets 64/Re and Swamee–Jain in value and slope @claim:head-loss/smooth-joins', (ctx) => {
    let worst = 0;
    for (const rel of [...ROUGHNESS, 0.05]) {
      worst = Math.max(
        worst,
        relErr(dunlopFrictionFactor(2000, rel), laminarFrictionFactor(2000)),
        relErr(dunlopFrictionFactorSlope(2000, rel), laminarFrictionFactorSlope(2000)),
        relErr(dunlopFrictionFactor(4000, rel), swameeJainFrictionFactor(4000, rel)),
        relErr(dunlopFrictionFactorSlope(4000, rel), swameeJainFrictionFactorSlope(4000, rel)),
      );
    }
    claim(ctx, { measured: worst, tolerance: 1e-12 });
  });

  it('agrees with a line-by-line port of EPANET 2.2’s frictionFactor @claim:head-loss/epanet-port', (ctx) => {
    let worst = 0;
    for (const re of geom(2000.001, 1e8, 80))
      for (const rel of [...ROUGHNESS, 0.05]) {
        // EPANET works with w = q/s = Re π/4, in US units; the relation is unit-free.
        const q = (re * Math.PI) / 4;
        const s = 1;
        const port = epanetFrictionFactor(q, rel, s);
        // The slope is compared on its natural scale f/q: near the bottom of Dunlop's cubic
        // for rough pipes it passes through zero, where a relative error means nothing.
        worst = Math.max(
          worst,
          relErr(frictionFactor(re, rel), port.f),
          Math.abs(frictionFactorSlope(re, rel) * (re / q) - port.dfdq) / (port.f / q),
        );
      }
    claim(ctx, { measured: worst, tolerance: 1e-12 });
  });
});

describe('gradients', () => {
  /** Five-point central difference: error O(δ⁴). */
  const fd = (h: (q: number) => number, q: number, d: number) =>
    (h(q - 2 * d) - 8 * h(q - d) + 8 * h(q + d) - h(q + 2 * d)) / (12 * d);

  it('dh/dQ of every law matches a five-point finite difference, in every regime @claim:head-loss/gradients', (ctx) => {
    const D = 0.1;
    const L = 200;
    const rDW = darcyWeisbachResistance(L, D);
    const rHW = hazenWilliamsResistance(L, D, 120);
    const rCM = chezyManningResistance(L, D, 0.013);
    const nu = EPANET_VISCOSITY;
    const eps = 2.6e-4;
    // Flows for Re of about 100 (laminar), 3000 (transition), 10⁴ to 10⁷ (turbulent).
    const reToQ = (re: number) => (re * Math.PI * nu * D) / 4;
    let worst = 0;
    for (const re of [100, 1500, 2500, 3000, 3500, 1e4, 1e5, 1e6, 1e7])
      for (const sign of [1, -1]) {
        const Q = sign * reToQ(re);
        const d = 1e-4 * Math.abs(Q);
        const dw = (q: number) => darcyWeisbachHeadLoss(q, rDW, D, eps, nu);
        worst = Math.max(
          worst,
          relErr(darcyWeisbachHeadLossGradient(Q, rDW, D, eps, nu), fd(dw, Q, d)),
          relErr(
            powerLawHeadLossGradient(Q, rHW, HAZEN_WILLIAMS_EXPONENT),
            fd((q) => powerLawHeadLoss(q, rHW, HAZEN_WILLIAMS_EXPONENT), Q, d),
          ),
          relErr(
            powerLawHeadLossGradient(Q, rCM, 2),
            fd((q) => powerLawHeadLoss(q, rCM, 2), Q, d),
          ),
        );
      }
    claim(ctx, { measured: worst, tolerance: 1e-7 });
  });
});

describe('the EPANET 2.2 User Manual', () => {
  // EPA/600/R-20/133 (2020), Table 3.1 (head loss in ft, flow in cfs) and §13.2, step 4.
  // The functions are converted back to EPANET's units: r_US = r_SI × (ft³)^B / ft for a pipe
  // of 1 ft by 1 ft with unit roughness coefficient. Each tolerance is half a unit of the last
  // printed digit, relative to the printed value.
  const FT = EPANET_M_PER_FT;
  const CFS = EPANET_M3_PER_FT3;
  const toUS = (rSI: number, exponent: number) => (rSI * CFS ** exponent) / FT;
  const printed = (value: number, digits: number) => (0.5 * 10 ** -digits) / value;

  it('reproduces the printed coefficients of Hazen–Williams, Darcy–Weisbach and minor losses, and the d exponents @claim:head-loss/epanet-manual', (ctx) => {
    const rows: [number, number, number][] = [
      // [computed, printed, decimals printed]
      [toUS(hazenWilliamsResistance(FT, FT, 1), HAZEN_WILLIAMS_EXPONENT), 4.727, 3],
      [toUS(darcyWeisbachResistance(FT, FT), 2), 0.0252, 4],
      [toUS(minorLossResistance(1, FT), 2), 0.02517, 5],
      // d exponents: −4.871, −5 and −5.33, from a doubling of the diameter.
      [
        -Math.log2(hazenWilliamsResistance(1, 0.6, 100) / hazenWilliamsResistance(1, 0.3, 100)),
        4.871,
        3,
      ],
      [-Math.log2(darcyWeisbachResistance(1, 0.6) / darcyWeisbachResistance(1, 0.3)), 5, 0],
      [
        -Math.log2(chezyManningResistance(1, 0.6, 0.01) / chezyManningResistance(1, 0.3, 0.01)),
        5.33,
        2,
      ],
    ];
    let worst = 0;
    for (const [computed, value, digits] of rows)
      worst = Math.max(worst, relErr(computed, value) / printed(value, digits));
    // Measured in units of each row's own tolerance, so the claim's tolerance is 1.
    claim(ctx, {
      measured: worst,
      tolerance: 1,
      note: 'Chezy–Manning’s coefficient is left out: the manual prints 4.66, the value of 1.486 m^(1/3) in feet, while EPANET’s code uses 1.49, which gives 4.634; these functions follow the code',
    });
  });

  it('Dunlop’s constants match the manual’s 0.00514215 and −0.86859 to the printed digits', () => {
    // §13.2: FB = FA (2 − 0.00514215 / (Y2 Y3)), Y3 = −0.86859 ln(ε/(3.7 d) + 5.74/4000^0.9).
    expect(Math.abs((2 * 0.9 * 2 * 5.74) / 4000 ** 0.9 / Math.LN10 - 0.00514215)).toBeLessThan(
      5e-9,
    );
    expect(Math.abs(2 / Math.LN10 - 0.86859)).toBeLessThan(5e-6);
  });

  it('documents the one coefficient the code and the manual disagree on (Chezy–Manning)', () => {
    const a = toUS(chezyManningResistance(FT, FT, 1), 2);
    expect(a).toBeCloseTo((4 / (1.49 * Math.PI)) ** 2 * 4 ** 1.333, 12);
    expect(relErr(a, 4.66)).toBeGreaterThan(5e-3);
    expect(relErr((4 / (1.486 * Math.PI)) ** 2 * 4 ** (4 / 3), 4.66)).toBeLessThan(1.1e-3);
  });
});

describe('units and symmetry', () => {
  it('converts as EPANET does: 1 ft = 0.3048 m, 1 ft³ = 0.028317 m³, ν = 1.1e-5 ft²/s', () => {
    expect(EPANET_M_PER_FT).toBe(0.3048);
    expect(EPANET_M3_PER_FT3).toBe(0.028317);
    expect(EPANET_VISCOSITY).toBeCloseTo(1.0219e-6, 9);
  });

  it('every head loss is odd in Q and zero at Q = 0', () => {
    const D = 0.2;
    const r = darcyWeisbachResistance(50, D);
    for (const Q of [1e-7, 1e-3, 0.1]) {
      expect(darcyWeisbachHeadLoss(-Q, r, D, 1e-4, 1e-6)).toBe(
        -darcyWeisbachHeadLoss(Q, r, D, 1e-4, 1e-6),
      );
      expect(powerLawHeadLoss(-Q, 3, 1.852)).toBe(-powerLawHeadLoss(Q, 3, 1.852));
    }
    expect(darcyWeisbachHeadLoss(0, r, D, 1e-4, 1e-6)).toBe(0);
    expect(powerLawHeadLoss(0, 3, 1.852)).toBe(0);
    expect(powerLawHeadLossGradient(0, 3, 1.852)).toBe(0);
  });

  it('the resistances scale with length and the right powers of diameter', () => {
    expect(hazenWilliamsResistance(2, 0.3, 100) / hazenWilliamsResistance(1, 0.3, 100)).toBeCloseTo(
      2,
      12,
    );
    expect(hazenWilliamsResistance(1, 0.6, 100) / hazenWilliamsResistance(1, 0.3, 100)).toBeCloseTo(
      2 ** -4.871,
      12,
    );
    expect(darcyWeisbachResistance(1, 0.6) / darcyWeisbachResistance(1, 0.3)).toBeCloseTo(
      2 ** -5,
      12,
    );
    expect(chezyManningResistance(1, 0.6, 0.01) / chezyManningResistance(1, 0.3, 0.01)).toBeCloseTo(
      2 ** -5.333,
      12,
    );
    expect(minorLossResistance(1, 0.6) / minorLossResistance(1, 0.3)).toBeCloseTo(2 ** -4, 12);
  });
});

/**
 * OWA-EPANET 2.2's `frictionFactor` (src/hydcoeffs.c), ported line by line with its literal
 * constants: q = |flow|, e = ε/D, s = ν D.
 */
function epanetFrictionFactor(q: number, e: number, s: number): { f: number; dfdq: number } {
  const A1 = 3141.5926535897934;
  const A2 = 1570.7963267948967;
  const A8 = 4.618413198590667;
  const A9 = -0.8685889638065036;
  const AB = 0.0032889547634539907;
  const AC = -0.005142149657990939;
  const w = q / s;
  if (w >= A1) {
    const y1 = A8 / Math.pow(w, 0.9);
    const y2 = e / 3.7 + y1;
    const y3 = A9 * Math.log(y2);
    const f = 1.0 / (y3 * y3);
    return { f, dfdq: (1.8 * f * y1 * A9) / y2 / y3 / q };
  }
  const y2 = e / 3.7 + AB;
  const y3 = A9 * Math.log(y2);
  const fa = 1.0 / (y3 * y3);
  const fb = (2.0 + AC / (y2 * y3)) * fa;
  const r = w / A2;
  const x1 = 7.0 * fa - fb;
  const x2 = 0.128 - 17.0 * fa + 2.5 * fb;
  const x3 = -0.128 + 13.0 * fa - (fb + fb);
  const x4 = 0.032 - 3.0 * fa + 0.5 * fb;
  return {
    f: x1 + r * (x2 + r * (x3 + r * x4)),
    dfdq: (x2 + r * (2.0 * x3 + r * 3.0 * x4)) / s / A2,
  };
}
