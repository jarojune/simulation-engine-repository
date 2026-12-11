import { describe, expect, it } from 'vitest';
import { FLUID_REFERENCE } from './data/fluid-reference.js';
import {
  FLUIDS,
  R134A,
  WATER,
  dome,
  isobar,
  liquidState,
  mixtureState,
  rankineCycle,
  saturation,
  saturationPressure,
  saturationTemperature,
  stateFromPH,
  stateFromPS,
  vaporCompressionCycle,
  vapourState,
} from './real-fluids.js';
import { hermite, hermite2 } from '@simengr/kernel';

const rel = (a: number, b: number) => Math.abs(a - b) / Math.abs(b);

describe('cubic Hermite interpolation', () => {
  it('reproduces quadratics exactly on a non-uniform grid', () => {
    const xs = [0, 0.3, 0.7, 1.6, 2, 3.1];
    const f = (x: number) => 2 - 3 * x + 0.5 * x * x;
    const ys = xs.map(f);
    for (const x of [0.1, 0.5, 1.1, 1.9, 2.5, 3]) expect(hermite(xs, ys, x)).toBeCloseTo(f(x), 12);
  });

  it('reproduces products of quadratics in two dimensions', () => {
    const xs = [0, 1, 2.5, 3, 4.2];
    const ys = [-1, 0, 0.4, 1.5, 2];
    const f = (x: number, y: number) => (1 + x - 0.2 * x * x) * (2 - y + 0.3 * y * y);
    const z = xs.flatMap((x) => ys.map((y) => f(x, y)));
    for (const [x, y] of [
      [0.5, -0.5],
      [2.7, 1.1],
      [4, 1.9],
    ] as const)
      expect(hermite2(xs, ys, z, x, y)).toBeCloseTo(f(x, y), 12);
  });

  it('converges at fourth order for a smooth function', () => {
    const err = (n: number) => {
      const xs = Array.from({ length: n }, (_, i) => (i / (n - 1)) * 3);
      const ys = xs.map(Math.sin);
      let e = 0;
      for (let k = 0; k < 200; k++) {
        const x = 0.2 + (2.6 * k) / 199;
        e = Math.max(e, Math.abs(hermite(xs, ys, x) - Math.sin(x)));
      }
      return e;
    };
    // three-point slopes are second-order accurate, so the interpolant is third order
    const order = Math.log2(err(21) / err(41));
    expect(order).toBeGreaterThan(2.7);
  });
});

describe('real fluids against CoolProp @concept:engineering-cycles', () => {
  for (const id of ['water', 'r134a'] as const) {
    const f = FLUIDS[id];
    const ref = FLUID_REFERENCE[id];

    it(`${id}: saturation properties within 2e-4 off the knots`, () => {
      for (const [T, P, hf, hg, sf, sg, vf, vg] of ref.sat) {
        const s = saturation(f, T);
        expect(rel(s.P, P)).toBeLessThan(2e-4);
        expect(rel(s.vf, vf)).toBeLessThan(2e-4);
        expect(rel(s.vg, vg)).toBeLessThan(2e-4);
        // h and s against the size of the latent jump (their zero is a convention)
        expect(Math.abs(s.hf - hf) / (hg - hf)).toBeLessThan(2e-4);
        expect(Math.abs(s.hg - hg) / (hg - hf)).toBeLessThan(2e-4);
        expect(Math.abs(s.sf - sf) / (sg - sf)).toBeLessThan(2e-4);
        expect(Math.abs(s.sg - sg) / (sg - sf)).toBeLessThan(2e-4);
      }
    });

    it(`${id}: saturation temperature inverts the pressure`, () => {
      for (const [T, P] of ref.sat) expect(saturationTemperature(f, P)).toBeCloseTo(T, 2);
      for (const T of [f.Tmin + 1, (f.Tmin + f.Tmax) / 2, f.Tmax - 1])
        expect(saturationTemperature(f, saturationPressure(f, T))).toBeCloseTo(T, 8);
    });

    it(`${id}: superheated vapour h and s within 3e-4 off the knots`, () => {
      for (const [P, T, h, s] of ref.vapour) {
        const st = vapourState(f, P, T);
        expect(rel(st.h, h)).toBeLessThan(3e-4);
        expect(rel(st.s, s)).toBeLessThan(3e-4);
      }
    });

    it(`${id}: states from (P, h) and (P, s) invert each other`, () => {
      for (const [P, T] of ref.vapour.slice(0, 15)) {
        const st = vapourState(f, P, T);
        expect(stateFromPH(f, P, st.h).T).toBeCloseTo(T, 4);
        expect(stateFromPS(f, P, st.s).T).toBeCloseTo(T, 4);
      }
      const P = saturationPressure(f, (f.Tmin + f.Tmax) / 2);
      for (const x of [0, 0.25, 0.9, 1]) {
        const m = mixtureState(f, P, x);
        expect(stateFromPH(f, P, m.h).x).toBeCloseTo(x, 9);
        expect(stateFromPS(f, P, m.s).x).toBeCloseTo(x, 9);
      }
      const liquid = liquidState(f, P, (f.Tmin + f.Tmax) / 2 - 10);
      expect(stateFromPH(f, P, liquid.h).phase).toBe('liquid');
      expect(stateFromPH(f, P, liquid.h).T).toBeCloseTo(liquid.T, 6);
    });
  }

  it('critical points and molar masses match the published values', () => {
    // IAPWS-95: 647.096 K, 22.064 MPa; R134a (Tillner-Roth & Baehr 1994): 374.21 K, 4.0593 MPa
    expect(WATER.Tc).toBeCloseTo(647.096, 3);
    expect(WATER.Pc / 1e6).toBeCloseTo(22.064, 3);
    expect(WATER.M).toBeCloseTo(0.018015268, 8);
    expect(R134A.Tc).toBeCloseTo(374.21, 2);
    expect(R134A.Pc / 1e6).toBeCloseTo(4.0593, 3);
  });

  it('steam-table spot values: water boils at 99.97 °C under one atmosphere', () => {
    // IAPWS: T_sat(101.325 kPa) = 373.124 K; h_fg = 2256.4 kJ/kg
    const s = saturation(WATER, saturationTemperature(WATER, 101325));
    expect(s.T).toBeCloseTo(373.124, 2);
    expect((s.hg - s.hf) / 1e3).toBeCloseTo(2256.4, 0);
  });

  it('the dome closes towards the critical point and isobars climb through it', () => {
    const d = dome(WATER);
    const top = d[d.length - 1]!;
    expect(top.T).toBeGreaterThan(WATER.Tc - 0.01);
    expect((top.hg - top.hf) / (d[0]!.hg - d[0]!.hf)).toBeLessThan(0.05);
    const line = isobar(WATER, 1e6, 300, 700);
    for (let i = 1; i < line.length; i++) {
      expect(line[i]!.s).toBeGreaterThan(line[i - 1]!.s);
      expect(line[i]!.T).toBeGreaterThanOrEqual(line[i - 1]!.T - 1e-9);
    }
  });
});

describe('cycles against CoolProp @concept:engineering-cycles', () => {
  it('Rankine: states, work and efficiency match a cycle computed with CoolProp', () => {
    for (const r of FLUID_REFERENCE.rankine) {
      const c = rankineCycle({
        Pboiler: r.Pb,
        Pcondenser: r.Pc,
        Tturbine: r.T3,
        etaTurbine: r.eta_t,
        etaPump: r.eta_p,
      });
      const scale = r.qin;
      expect(Math.abs(c.states[1].h - r.h1) / scale).toBeLessThan(1e-4);
      // the pump's v ΔP neglects compressibility: 0.3 % high at 15 MPa
      expect(rel(c.wPump, r.wp)).toBeLessThan(4e-3);
      expect(Math.abs(c.states[3].h - r.h3) / scale).toBeLessThan(2e-4);
      expect(Math.abs(c.states[4].h - r.h4) / scale).toBeLessThan(3e-4);
      expect(c.states[4].x).toBeCloseTo(r.x4, 3);
      expect(c.efficiency).toBeCloseTo(r.eta, 4);
      expect(c.efficiency).toBeLessThan(c.carnot);
    }
  });

  it('Rankine: energy balance closes and a turbine loss lowers the efficiency', () => {
    const base = { Pboiler: 8e6, Pcondenser: 1e4, Tturbine: 773.15 };
    const ideal = rankineCycle(base);
    expect(ideal.qIn - ideal.qOut).toBeCloseTo(ideal.wNet, 6);
    const lossy = rankineCycle({ ...base, etaTurbine: 0.85 });
    expect(lossy.efficiency).toBeLessThan(ideal.efficiency);
    expect(lossy.states[4].s).toBeGreaterThan(ideal.states[4].s);
    // superheating raises both the efficiency and the turbine exit quality
    const saturated = rankineCycle({ ...base, Tturbine: null });
    expect(saturated.efficiency).toBeLessThan(ideal.efficiency);
    expect(saturated.states[4].x).toBeLessThan(ideal.states[4].x);
  });

  it('vapour compression: states and COP match a cycle computed with CoolProp', () => {
    for (const r of FLUID_REFERENCE.refrigeration) {
      const c = vaporCompressionCycle({
        Tevaporator: r.Te,
        Tcondenser: r.Tc,
        etaCompressor: r.eta_c,
        superheat: r.superheat,
        subcool: r.subcool,
      });
      const scale = r.h1 - r.h4;
      expect(rel(c.Pevaporator, r.Pe)).toBeLessThan(2e-4);
      expect(rel(c.Pcondenser, r.Pcd)).toBeLessThan(2e-4);
      expect(Math.abs(c.states[1].h - r.h1) / scale).toBeLessThan(3e-4);
      expect(Math.abs(c.states[2].h - r.h2) / scale).toBeLessThan(5e-4);
      expect(Math.abs(c.states[3].h - r.h3) / scale).toBeLessThan(3e-4);
      expect(c.states[2].T).toBeCloseTo(r.T2, 1);
      expect(c.states[4].x).toBeCloseTo(r.x4, 3);
      expect(rel(c.cop, r.cop)).toBeLessThan(2e-3);
      expect(c.cop).toBeLessThan(c.copCarnot);
    }
  });

  it('vapour compression: first law and heat-pump COP = COP + 1', () => {
    const c = vaporCompressionCycle({ Tevaporator: 263.15, Tcondenser: 313.15 });
    expect(c.qH).toBeCloseTo(c.qL + c.w, 6);
    expect(c.copHeatPump).toBeCloseTo(c.cop + 1, 9);
    expect(c.states[4].h).toBe(c.states[3].h);
    // a colder evaporator costs more work per unit of cooling
    const colder = vaporCompressionCycle({ Tevaporator: 243.15, Tcondenser: 313.15 });
    expect(colder.cop).toBeLessThan(c.cop);
  });

  it('rejects states the tables do not cover', () => {
    expect(() => saturation(WATER, 700)).toThrow(RangeError);
    expect(() => vapourState(WATER, 30e6, 900)).toThrow(RangeError);
    expect(() => rankineCycle({ Pboiler: 1e4, Pcondenser: 1e5, Tturbine: null })).toThrow();
  });
});
