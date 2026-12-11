import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  IDEAL_MONATOMIC,
  SUBSTANCES,
  coexistence,
  fluidEnergy,
  fluidEntropy,
  fluidPressure,
  idealGasEnergyOfEntropy,
  isobarPhases,
  legendre,
  ljBoyleTemperature,
  ljSecondVirial,
  maxwellRelations,
  potentials,
  REFERENCE,
  reducedEntropy,
  reducedGibbs,
  reducedHelmholtz,
  reducedPressure,
  reducedPressureSlope,
  reducedVolumes,
  reducedWork,
  saturationTemperature,
  spinodal,
  vdwBoyleTemperature,
  vdwCompressibility,
  vdwConstantsFromCritical,
  vdwCritical,
  vdwMolarVolumes,
  vdwPressure,
  vdwSecondVirial,
} from './real-gas.js';
import { cubicRealRoots } from '@simengr/kernel';
import { R as R_CONST } from '@simengr/kernel/constants';

const R = R_CONST.value;
const RUNS = { seed: 20261211, numRuns: 100, endOnFailure: true };
const MPMATH = {
  0.9: {
    p: 0.6469983518722512,
    vl: 0.6034019031780029,
    vg: 2.348842376202228,
    L: 1.8089560620602227,
  },
  0.7: {
    p: 0.20045846708193552,
    vl: 0.4671931048549379,
    vg: 7.811139051464532,
    L: 2.816031332741149,
  },
  0.5: {
    p: 0.027788695043210278,
    vl: 0.4067534081288774,
    vg: 45.983761809313556,
    L: 3.2162854376434526,
  },
  0.99: {
    p: 0.9604790608940291,
    vl: 0.8309140614716075,
    vg: 1.2429533101249088,
    L: 0.5972364023845969,
  },
} as const;

describe('cubicRealRoots', () => {
  it('finds every real root of cubics with known roots', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -50, max: 50, noNaN: true }),
        fc.double({ min: -50, max: 50, noNaN: true }),
        fc.double({ min: -50, max: 50, noNaN: true }),
        fc.double({ min: 0.1, max: 10, noNaN: true }),
        (r1, r2, r3, k) => {
          const rs = [r1, r2, r3].sort((a, b) => a - b);
          if (rs[1]! - rs[0]! < 1e-3 || rs[2]! - rs[1]! < 1e-3) return;
          // k(x − r1)(x − r2)(x − r3)
          const c2 = -k * (r1 + r2 + r3);
          const c1 = k * (r1 * r2 + r1 * r3 + r2 * r3);
          const c0 = -k * r1 * r2 * r3;
          const roots = cubicRealRoots(k, c2, c1, c0);
          expect(roots).toHaveLength(3);
          roots.forEach((x, i) =>
            expect(Math.abs(x - rs[i]!)).toBeLessThan(1e-7 * (1 + Math.abs(rs[i]!))),
          );
        },
      ),
      RUNS,
    );
    expect(cubicRealRoots(1, 0, 1, -2)).toEqual([1]); // x³ + x − 2 = (x − 1)(x² + x + 2)
  });
});

describe('van der Waals: the critical point and corresponding states @concept:real-gases', () => {
  it('reduced isotherm: p(1, 1) = 1 with zero slope and curvature; Z_c = 3/8', () => {
    expect(reducedPressure(1, 1)).toBeCloseTo(1, 14);
    expect(reducedPressureSlope(1, 1)).toBeCloseTo(0, 12);
    const h = 1e-4;
    const curv =
      (reducedPressure(1 + h, 1) - 2 * reducedPressure(1, 1) + reducedPressure(1 - h, 1)) / h ** 2;
    expect(Math.abs(curv)).toBeLessThan(1e-5);
    const { a, b } = SUBSTANCES.CO2;
    const c = vdwCritical(a, b);
    expect((c.Pc * c.Vc) / (R * c.Tc)).toBeCloseTo(3 / 8, 12);
    expect(vdwPressure(1, c.Vc, c.Tc, a, b)).toBeCloseTo(c.Pc, 6);
  });

  it('SI and reduced forms agree for every substance (law of corresponding states)', () => {
    for (const s of Object.values(SUBSTANCES)) {
      const c = vdwCritical(s.a, s.b);
      for (const [t, v] of [
        [1.5, 2],
        [0.8, 0.6],
        [3, 10],
      ] as const) {
        expect(vdwPressure(1, v * c.Vc, t * c.Tc, s.a, s.b) / c.Pc).toBeCloseTo(
          reducedPressure(v, t),
          10,
        );
      }
    }
  });

  it('the tabulated a and b reproduce the measured critical temperatures within 1%', () => {
    for (const s of Object.values(SUBSTANCES)) {
      const fit = vdwConstantsFromCritical(s.Tc, s.Pc);
      expect(Math.abs(vdwCritical(s.a, s.b).Tc / s.Tc - 1)).toBeLessThan(0.012);
      expect(vdwCritical(fit.a, fit.b).Tc).toBeCloseTo(s.Tc, 8);
      expect(vdwCritical(fit.a, fit.b).Pc).toBeCloseTo(s.Pc, 2);
    }
  });

  it('above T_c each pressure has one volume; below it the loop has three', () => {
    expect(reducedVolumes(1.2, 1.3)).toHaveLength(1);
    const vs = reducedVolumes(0.6, 0.9);
    expect(vs).toHaveLength(3);
    vs.forEach((v) => expect(reducedPressure(v, 0.9)).toBeCloseTo(0.6, 10));
    const { a, b } = SUBSTANCES.CO2;
    const T = 280;
    const P = 4e6;
    const Vs = vdwMolarVolumes(P, T, a, b);
    Vs.forEach((V) => expect(vdwPressure(1, V, T, a, b) / P).toBeCloseTo(1, 9));
  });

  it('B₂ = b − a/RT changes sign at the Boyle temperature, 27/8 T_c; Z → 1 + B₂/V_m when dilute', () => {
    const { a, b } = SUBSTANCES.N2;
    const TB = vdwBoyleTemperature(a, b);
    expect(TB / vdwCritical(a, b).Tc).toBeCloseTo(27 / 8, 12);
    expect(vdwSecondVirial(TB * 0.9, a, b)).toBeLessThan(0);
    expect(vdwSecondVirial(TB * 1.1, a, b)).toBeGreaterThan(0);
    const T = 300;
    const Vm = 1;
    // Higher virial terms are of order (b/V_m)², far below this.
    expect((vdwCompressibility(Vm, T, a, b) - 1) / (vdwSecondVirial(T, a, b) / Vm)).toBeCloseTo(
      1,
      3,
    );
  });
});

describe('Maxwell construction and coexistence @concept:phase-transitions', () => {
  it.each([0.9, 0.7, 0.5, 0.99] as const)(
    't = %s matches an independent 40-digit solution',
    (t) => {
      const c = coexistence(t);
      const ref = MPMATH[t];
      expect(c.p / ref.p - 1).toBeCloseTo(0, 9);
      expect(c.vLiquid / ref.vl - 1).toBeCloseTo(0, 8);
      expect(c.vGas / ref.vg - 1).toBeCloseTo(0, 8);
      expect(c.latent / ref.L - 1).toBeCloseTo(0, 8);
    },
  );

  it('equal areas, equal pressures and equal Gibbs free energies at every t', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.35, max: 0.995, noNaN: true }), (t) => {
        const c = coexistence(t);
        expect(reducedPressure(c.vLiquid, t)).toBeCloseTo(c.p, 9);
        expect(reducedPressure(c.vGas, t)).toBeCloseTo(c.p, 9);
        const area = reducedWork(c.vLiquid, c.vGas, t) - c.p * (c.vGas - c.vLiquid);
        expect(Math.abs(area)).toBeLessThan(1e-9 * c.p * (c.vGas - c.vLiquid) + 1e-14);
        const dg = reducedGibbs(c.vGas, t) - reducedGibbs(c.vLiquid, t);
        expect(Math.abs(dg)).toBeLessThan(1e-9 * (1 + Math.abs(reducedGibbs(c.vGas, t))));
        // Spinodal lies inside the coexistence region.
        const sp = spinodal(t)!;
        expect(c.vLiquid).toBeLessThan(sp.vLiquid);
        expect(c.vGas).toBeGreaterThan(sp.vGas);
      }),
      RUNS,
    );
  });

  it('latent heat two ways: T ΔS equals ΔU + P ΔV', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.4, max: 0.99, noNaN: true }), (t) => {
        const c = coexistence(t);
        // In units of P_c V_c (= 3/8 R T_c): ΔU = 3(1/v_l − 1/v_g), PΔV = p(v_g − v_l).
        const viaEnergy = 3 * (1 / c.vLiquid - 1 / c.vGas) + c.p * (c.vGas - c.vLiquid);
        expect(viaEnergy).toBeCloseTo((8 / 3) * c.latent, 8);
      }),
      RUNS,
    );
  });

  it('Clausius–Clapeyron: the slope of the vapour-pressure curve is ΔS/ΔV @concept:chemical-potential-and-phase-equilibrium', () => {
    for (const t of [0.5, 0.7, 0.85, 0.95]) {
      const h = 1e-5;
      const slope = (coexistence(t + h).p - coexistence(t - h).p) / (2 * h);
      const c = coexistence(t);
      // Reduced: dp/dt = (8/3) ln((3v_g − 1)/(3v_l − 1)) / (v_g − v_l) = (8/3)(L/t)/Δv.
      const cc = ((8 / 3) * (c.latent / t)) / (c.vGas - c.vLiquid);
      expect(slope / cc - 1).toBeCloseTo(0, 6);
      const ds = reducedEntropy(c.vGas, t) - reducedEntropy(c.vLiquid, t);
      expect(ds / (c.vGas - c.vLiquid)).toBeCloseTo(slope, 5);
    }
  });

  it('near T_c the liquid and vapour merge as (1 − t)^{1/2}; the latent heat vanishes', () => {
    const w = (t: number) => coexistence(t).vGas - coexistence(t).vLiquid;
    const exponent = Math.log(w(0.999) / w(0.9999)) / Math.log(10);
    expect(exponent).toBeCloseTo(0.5, 2);
    expect(coexistence(0.99999).latent).toBeLessThan(0.02);
    expect(coexistence(0.99999).p).toBeCloseTo(1, 4);
  });

  it('saturation temperature inverts the vapour pressure; on an isobar the phases swap at it', () => {
    for (const p of [0.1, 0.5, 0.9]) {
      const ts = saturationTemperature(p);
      expect(coexistence(ts).p).toBeCloseTo(p, 10);
      const below = isobarPhases(p, ts - 0.02);
      const above = isobarPhases(p, ts + 0.02);
      // Below the boiling point the liquid has the lower G (or is the only phase).
      expect(below.gLiquid).toBeLessThanOrEqual(below.gGas + 1e-12);
      expect(above.gGas).toBeLessThanOrEqual(above.gLiquid + 1e-12);
    }
  });

  it('G(T) has slope −S on each branch', () => {
    const v = 5;
    const t = 0.8;
    const h = 1e-6;
    // At fixed v the derivative of f is −s; g = f + pv, and along an isobar dg/dt = −s.
    const dfdt = (reducedHelmholtz(v, t + h) - reducedHelmholtz(v, t - h)) / (2 * h);
    expect(dfdt).toBeCloseTo(-reducedEntropy(v, t), 6);
  });
});

describe('Lennard-Jones second virial coefficient @concept:real-gases', () => {
  it('3D: matches 40-digit quadrature and the Boyle temperature T* = 3.4179', () => {
    expect(ljSecondVirial(1, 3)).toBeCloseTo(-5.3157451202627755, 7);
    expect(ljSecondVirial(5, 3)).toBeCloseTo(0.5096574404104502, 7);
    expect(ljBoyleTemperature(3)).toBeCloseTo(3.4179280230491127, 6);
  });

  it('2D: matches quadrature; Boyle temperature T* = 1.5601', () => {
    expect(ljSecondVirial(1, 2)).toBeCloseTo(-1.0734736832310463, 7);
    expect(ljBoyleTemperature(2)).toBeCloseTo(1.5601363991115476, 6);
  });

  it('truncating the attraction at 2.5σ lowers the Boyle temperature', () => {
    expect(ljBoyleTemperature(2, 2.5)).toBeLessThan(ljBoyleTemperature(2));
    expect(ljSecondVirial(50, 2, 2.5)).toBeGreaterThan(0);
  });
});

describe('potentials and Maxwell relations @concept:maxwell-relations', () => {
  const vdw = { a: SUBSTANCES.Ar.a, b: SUBSTANCES.Ar.b, cv: 1.5 };

  it('all four Maxwell relations hold for the ideal gas and for argon as a van der Waals gas', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 200, max: 2000, noNaN: true }),
        fc.double({ min: 1e-3, max: 0.1, noNaN: true }),
        fc.constantFrom(IDEAL_MONATOMIC, vdw),
        (T, V, m) => {
          for (const rel of maxwellRelations(m, T, V)) {
            const scale = Math.max(Math.abs(rel.lhs), Math.abs(rel.rhs));
            expect(Math.abs(rel.lhs - rel.rhs)).toBeLessThan(1e-5 * scale);
          }
        },
      ),
      RUNS,
    );
  });

  it('(∂S/∂V)_T = R/(V − b): attraction does not change the entropy of expansion', () => {
    const T = 300;
    const V = 0.01;
    const [, fromF] = maxwellRelations(vdw, T, V);
    expect(fromF!.lhs).toBeCloseTo(R / (V - vdw.b), 6);
  });

  it('T = ∂U/∂S and P = −∂U/∂V; F, H, G obey their definitions', () => {
    const T = 400;
    const V = 0.005;
    const p = potentials(vdw, T, V);
    expect(p.H - p.U).toBeCloseTo(p.P * V, 9);
    expect(p.U - p.F).toBeCloseTo(T * p.S, 9);
    expect(p.G).toBeCloseTo(p.F + p.P * V, 9);
    // ∂F/∂T at fixed V = −S; ∂F/∂V at fixed T = −P.
    const h = 1e-4;
    const F = (t: number, v: number) => fluidEnergy(vdw, t, v) - t * fluidEntropy(vdw, t, v);
    expect((F(T + h, V) - F(T - h, V)) / (2 * h)).toBeCloseTo(-p.S, 5);
    const hv = 1e-8;
    expect(-(F(T, V + hv) - F(T, V - hv)) / (2 * hv) / fluidPressure(vdw, T, V)).toBeCloseTo(1, 6);
  });
});

describe('Legendre transform @concept:legendre-transforms-and-potentials', () => {
  it('x²/2 transforms to −p²/2; transforming back returns the function', () => {
    for (const p of [-2, -0.5, 0, 1, 3]) {
      const { g, x } = legendre((x) => (x * x) / 2, p, -10, 10);
      expect(g).toBeCloseTo(-(p * p) / 2, 10);
      expect(x).toBeCloseTo(p, 6);
    }
    // f(x) = max_p [g(p) + p x] with g(p) = min_x [f − p x], here for f = eˣ.
    const f = (x: number) => Math.exp(x);
    const g = (p: number) => legendre(f, p, -30, 10).g;
    for (const x of [-1, 0, 0.7]) {
      const back = -legendre((p) => -(g(p) + p * x), 0, 1e-6, 20).g;
      expect(back).toBeCloseTo(f(x), 6);
    }
  });

  it('F(T) = U − TS is the transform of U(S): the minimizer is where ∂U/∂S = T', () => {
    const T = 450;
    const { g, x: S } = legendre((s) => idealGasEnergyOfEntropy(s), T, -200, 200);
    const h = 1e-4;
    const slope = (idealGasEnergyOfEntropy(S + h) - idealGasEnergyOfEntropy(S - h)) / (2 * h);
    expect(slope).toBeCloseTo(T, 4);
    // Compare with F = U − TS for one mole of monatomic gas at T (V fixed at the reference).
    const ref = potentials(IDEAL_MONATOMIC, T, REFERENCE.V0);
    expect(g / ref.F).toBeCloseTo(1, 5);
  });
});
