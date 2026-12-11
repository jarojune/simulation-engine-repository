/**
 * The laws of thermodynamics as property-based tests (architecture §8.2).
 * fast-check generates random systems and processes; each law must hold for all of them.
 */

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  DIATOMIC,
  MONATOMIC,
  type Gas,
  type GasState,
  type Leg,
  adiabatic,
  braytonCycle,
  carnotCycle,
  coefficientsOfPerformance,
  dieselCycle,
  gammaOf,
  isobaric,
  isochoric,
  isothermal,
  molarCv,
  ottoCycle,
  reverseCycle,
  stateFromTVn,
  stirlingCycle,
  summarizeCycle,
} from './models/ideal-gas-process.js';
import {
  equilibrationEntropy,
  equilibriumTemperature,
  evolveNetwork,
  type Body,
  type Link,
} from './models/thermal-contact.js';
import { adaptiveSimpson } from '@simengr/kernel';
import {
  braytonEfficiency,
  carnotEfficiency,
  dieselEfficiency,
  firstLaw,
  heatPumpCop,
  ottoEfficiency,
  refrigeratorCop,
} from './equations/unit2-laws.js';
import { R } from '@simengr/kernel/constants';

const SEED = { seed: 20261209, numRuns: 200 };

// --- generators ------------------------------------------------------------------------

const gasArb = fc.constantFrom<Gas>(MONATOMIC, DIATOMIC);
const ratioArb = fc.double({ min: 0.3, max: 3, noNaN: true }).filter((r) => Math.abs(r - 1) > 1e-3);
const stateArb = fc
  .record({
    T: fc.double({ min: 100, max: 1500, noNaN: true }),
    V: fc.double({ min: 1e-3, max: 1, noNaN: true }),
    n: fc.double({ min: 0.1, max: 10, noNaN: true }),
  })
  .map(({ T, V, n }) => stateFromTVn(T, V, n));

type LegKind = 'isochoric' | 'isobaric' | 'isothermal' | 'adiabatic';
const legKindArb = fc.constantFrom<LegKind>('isochoric', 'isobaric', 'isothermal', 'adiabatic');

function applyLeg(gas: Gas, s: GasState, kind: LegKind, r: number): Leg {
  switch (kind) {
    case 'isochoric':
      return isochoric(gas, s, s.T * r);
    case 'isobaric':
      return isobaric(gas, s, s.V * r);
    case 'isothermal':
      return isothermal(gas, s, s.V * r);
    case 'adiabatic':
      return adiabatic(gas, s, s.V * r);
  }
}

/** A random closed cycle: random legs, then an isotherm and an isochore back to the start. */
const cycleArb = fc
  .record({
    gas: gasArb,
    start: stateArb,
    steps: fc.array(fc.tuple(legKindArb, ratioArb), { minLength: 1, maxLength: 6 }),
  })
  .map(({ gas, start, steps }) => {
    const legs: Leg[] = [];
    let s = start;
    for (const [kind, r] of steps) {
      const leg = applyLeg(gas, s, kind, r);
      legs.push(leg);
      s = leg.to;
    }
    const back = isothermal(gas, s, start.V);
    legs.push(back, isochoric(gas, back.to, start.T));
    return { gas, start, legs };
  });

const relClose = (a: number, b: number, scale: number, tol = 1e-9) =>
  Math.abs(a - b) <= tol * scale;

// --- zeroth law -------------------------------------------------------------------------

describe('zeroth law @concept:zeroth-law', () => {
  // Heat capacities span two decades: the explicit RK45 integrator copes with that stiffness.
  // (The Phase 2 Thermal Network engine will use an implicit integrator for stiffer networks.)
  const bodiesArb = fc.array(
    fc.record({
      C: fc.double({ min: 10, max: 1e3, noNaN: true }),
      T: fc.double({ min: 50, max: 2000, noNaN: true }),
    }),
    { minLength: 2, maxLength: 6 },
  );

  it('any connected network of bodies relaxes to one common temperature, fixed by energy conservation', () => {
    fc.assert(
      fc.property(bodiesArb, fc.double({ min: 0.5, max: 50, noNaN: true }), (bodies: Body[], G) => {
        // A chain topology guarantees connectivity. Its slowest mode decays at a rate of at least
        // λ₂(path)·G/C_max ≥ 4G/(N²·C_max), so this run time leaves deviations below e⁻⁴⁰.
        const links: Link[] = bodies.slice(1).map((_, i) => ({ a: i, b: i + 1, G }));
        const Cmax = Math.max(...bodies.map((b) => b.C));
        const T = evolveNetwork(bodies, links, (10 * Cmax * bodies.length ** 2) / G);
        const Tf = equilibriumTemperature(bodies);
        for (const Ti of T) expect(relClose(Ti, Tf, Tf, 1e-6)).toBe(true);
      }),
      { ...SEED, numRuns: 40 },
    );
  });

  it('thermal equilibrium is transitive: A~C and B~C at the same T means A and B exchange no heat', () => {
    fc.assert(
      fc.property(fc.double({ min: 50, max: 2000, noNaN: true }), (T) => {
        const bodies: Body[] = [
          { C: 10, T },
          { C: 20, T },
          { C: 5, T },
        ];
        const after = evolveNetwork(bodies, [{ a: 0, b: 1, G: 3 }], 100);
        expect(relClose(after[0]!, T, T, 1e-12) && relClose(after[1]!, T, T, 1e-12)).toBe(true);
      }),
      SEED,
    );
  });
});

// --- first law --------------------------------------------------------------------------

describe('first law @concept:first-law', () => {
  it('ΔU = Q + W on every leg of every process (registry equation applied to the model)', () => {
    fc.assert(
      fc.property(gasArb, stateArb, legKindArb, ratioArb, (gas, s, kind, r) => {
        const leg = applyLeg(gas, s, kind, r);
        const predicted = firstLaw.solveFor('dU', { Q: leg.Q, W: leg.W });
        const scale = Math.max(Math.abs(leg.Q), Math.abs(leg.W), Math.abs(leg.dU), 1e-9);
        expect(relClose(leg.dU, predicted, scale)).toBe(true);
      }),
      SEED,
    );
  });

  it('closed-form work equals −∫P dV along the path @concept:heat-and-work @eq:isothermal-work', () => {
    fc.assert(
      fc.property(
        gasArb,
        stateArb,
        fc.constantFrom<LegKind>('isobaric', 'isothermal', 'adiabatic'),
        ratioArb,
        (gas, s, kind, r) => {
          const leg = applyLeg(gas, s, kind, r);
          const W = -adaptiveSimpson(
            leg.pressureAt!,
            leg.from.V,
            leg.to.V,
            1e-10 * Math.abs(leg.W) + 1e-12,
          );
          expect(relClose(W, leg.W, Math.abs(leg.W), 1e-7)).toBe(true);
        },
      ),
      SEED,
    );
  });

  it('U is a state function, Q and W are not: around any cycle ΣΔU = 0 but ΣQ = −ΣW need not be 0', () => {
    fc.assert(
      fc.property(cycleArb, ({ legs }) => {
        const c = summarizeCycle(legs);
        const scale = Math.max(...legs.map((l) => Math.abs(l.dU) + Math.abs(l.Q)));
        expect(relClose(c.netDU, 0, scale)).toBe(true);
        expect(relClose(c.heatIn - c.heatOut, c.workOut, scale)).toBe(true);
      }),
      SEED,
    );
  });
});

// --- second law -------------------------------------------------------------------------

describe('second law @concept:entropy-and-irreversibility', () => {
  it('S is a state function: ΣΔS = 0 around any reversible cycle', () => {
    fc.assert(
      fc.property(cycleArb, ({ legs }) => {
        const scale = Math.max(...legs.map((l) => Math.abs(l.dS)));
        expect(relClose(summarizeCycle(legs).netDS, 0, scale)).toBe(true);
      }),
      SEED,
    );
  });

  it('heat flowing between bodies at different temperatures always increases total entropy', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            C: fc.double({ min: 1, max: 1e4, noNaN: true }),
            T: fc.double({ min: 50, max: 2000, noNaN: true }),
          }),
          { minLength: 2, maxLength: 8 },
        ),
        (bodies) => {
          const { total } = equilibrationEntropy(bodies);
          expect(total).toBeGreaterThanOrEqual(-1e-12 * bodies.reduce((s, b) => s + b.C, 0));
        },
      ),
      SEED,
    );
  });

  it('heat never flows unaided from cold to hot: the hotter of two bodies only cools', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 1, max: 1e3, noNaN: true }),
        fc.double({ min: 1, max: 1e3, noNaN: true }),
        fc.double({ min: 50, max: 1000, noNaN: true }),
        fc.double({ min: 1, max: 1000, noNaN: true }),
        (C1, C2, Tcold, dT) => {
          const bodies: Body[] = [
            { C: C1, T: Tcold + dT },
            { C: C2, T: Tcold },
          ];
          const links: Link[] = [{ a: 0, b: 1, G: 1 }];
          let prev = bodies[0]!.T;
          for (const t of [0.1, 0.5, 1, 5, 20]) {
            const [hot, cold] = evolveNetwork(bodies, links, t * Math.min(C1, C2));
            expect(hot!).toBeLessThanOrEqual(prev + 1e-9);
            expect(hot!).toBeGreaterThanOrEqual(cold! - 1e-9);
            prev = hot!;
          }
        },
      ),
      { ...SEED, numRuns: 60 },
    );
  });
});

// --- heat engines and refrigerators ------------------------------------------------------

describe('heat engines @concept:heat-engines', () => {
  it('no cycle beats the Carnot efficiency between its extreme temperatures', () => {
    fc.assert(
      fc.property(cycleArb, ({ legs }) => {
        const c = summarizeCycle(legs);
        if (!(c.workOut > 0)) return; // a refrigerator, not an engine
        const limit = carnotEfficiency.solveFor('eta', { Tc: c.Tmin, Th: c.Tmax });
        expect(c.efficiency).toBeLessThanOrEqual(limit + 1e-12);
      }),
      { ...SEED, numRuns: 500 },
    );
  });

  it('the Carnot cycle achieves exactly the Carnot efficiency', () => {
    fc.assert(
      fc.property(
        gasArb,
        fc.double({ min: 300, max: 1500, noNaN: true }),
        fc.double({ min: 0.1, max: 0.9, noNaN: true }),
        fc.double({ min: 1.1, max: 5, noNaN: true }),
        (gas, Th, frac, expansion) => {
          const Tc = Th * frac;
          const c = summarizeCycle(carnotCycle(gas, 1, Th, Tc, 1e-3, expansion * 1e-3));
          expect(c.efficiency).toBeCloseTo(carnotEfficiency.solveFor('eta', { Tc, Th }), 10);
        },
      ),
      SEED,
    );
  });

  it('the ideal Otto cycle has η = 1 − r^(1−γ), below Carnot', () => {
    fc.assert(
      fc.property(gasArb, fc.double({ min: 2, max: 20, noNaN: true }), (gas, r) => {
        const legs = ottoCycle(gas, 1, 300, 1e-3, r, 2500);
        const c = summarizeCycle(legs);
        expect(c.efficiency).toBeCloseTo(1 - Math.pow(r, 1 - gammaOf(gas)), 10);
        expect(c.efficiency).toBeLessThan(1 - c.Tmin / c.Tmax);
      }),
      SEED,
    );
  });

  it('the ideal Diesel cycle matches the registry closed form @eq:diesel-efficiency', () => {
    fc.assert(
      fc.property(
        gasArb,
        fc.double({ min: 8, max: 25, noNaN: true }),
        fc.double({ min: 1.1, max: 3, noNaN: true }),
        (gas, r, rc) => {
          const c = summarizeCycle(dieselCycle(gas, 1, 300, 1e-3, r, rc));
          const eta = dieselEfficiency.solveFor('eta', { r, rc, gamma: gammaOf(gas) });
          expect(c.efficiency).toBeCloseTo(eta, 10);
          expect(c.efficiency).toBeLessThan(1 - c.Tmin / c.Tmax);
          // For the same compression ratio, Otto beats Diesel (heat goes in at a lower T on average).
          expect(c.efficiency).toBeLessThan(
            ottoEfficiency.solveFor('eta', { r, gamma: gammaOf(gas) }),
          );
        },
      ),
      SEED,
    );
  });

  it('the ideal Brayton cycle matches the registry closed form @eq:brayton-efficiency', () => {
    fc.assert(
      fc.property(
        gasArb,
        fc.double({ min: 2, max: 30, noNaN: true }),
        fc.double({ min: 1.05, max: 3, noNaN: true }),
        (gas, rp, heat) => {
          const g = gammaOf(gas);
          const T2 = 300 * Math.pow(rp, (g - 1) / g);
          const legs = braytonCycle(gas, 1, 300, 1e-2, rp, T2 * heat);
          const c = summarizeCycle(legs);
          expect(legs[1]!.to.P / legs[0]!.from.P).toBeCloseTo(rp, 9);
          expect(c.efficiency).toBeCloseTo(braytonEfficiency.solveFor('eta', { rp, gamma: g }), 10);
        },
      ),
      SEED,
    );
  });

  it('the Otto closed form is the registry equation @eq:otto-efficiency', () => {
    for (const gas of [MONATOMIC, DIATOMIC]) {
      const c = summarizeCycle(ottoCycle(gas, 1, 300, 1e-3, 9, 2000));
      expect(c.efficiency).toBeCloseTo(
        ottoEfficiency.solveFor('eta', { r: 9, gamma: gammaOf(gas) }),
        12,
      );
    }
  });

  it('without a regenerator the Stirling cycle falls short of Carnot; with one it reaches it', () => {
    fc.assert(
      fc.property(
        gasArb,
        fc.double({ min: 400, max: 1500, noNaN: true }),
        fc.double({ min: 0.1, max: 0.9, noNaN: true }),
        fc.double({ min: 1.2, max: 10, noNaN: true }),
        (gas, Th, frac, r) => {
          const Tc = Th * frac;
          const legs = stirlingCycle(gas, 1, Th, Tc, 1e-3, r * 1e-3);
          const c = summarizeCycle(legs);
          const carnot = carnotEfficiency.solveFor('eta', { Tc, Th });
          const isoT = R.value * (Th - Tc) * Math.log(r);
          const regen = molarCv(gas) * (Th - Tc);
          expect(c.efficiency).toBeCloseTo(isoT / (R.value * Th * Math.log(r) + regen), 10);
          expect(c.efficiency).toBeLessThan(carnot);
          // A perfect regenerator stores the heat of the cooling isochore and returns it on the
          // heating one, so only the isothermal heat at Th is bought.
          expect(c.workOut / (c.heatIn - regen)).toBeCloseTo(carnot, 10);
        },
      ),
      SEED,
    );
  });

  it('a reversed Carnot cycle is a refrigerator at the Carnot COP @eq:refrigerator-cop @eq:heat-pump-cop', () => {
    fc.assert(
      fc.property(
        gasArb,
        fc.double({ min: 200, max: 600, noNaN: true }),
        fc.double({ min: 0.3, max: 0.95, noNaN: true }),
        fc.double({ min: 1.2, max: 5, noNaN: true }),
        (gas, Th, frac, expansion) => {
          const Tc = Th * frac;
          const engine = carnotCycle(gas, 1, Th, Tc, 1e-3, expansion * 1e-3);
          const fridge = summarizeCycle(reverseCycle(gas, engine));
          const cop = coefficientsOfPerformance(fridge);
          expect(fridge.workOut).toBeLessThan(0);
          expect(cop.cooling).toBeCloseTo(refrigeratorCop.solveFor('COP', { Tc, Th }), 9);
          expect(cop.heating).toBeCloseTo(heatPumpCop.solveFor('COP', { Tc, Th }), 9);
          expect(cop.heating - cop.cooling).toBeCloseTo(1, 9);
        },
      ),
      SEED,
    );
  });

  it('run backwards, any reversible engine is a heat pump with COP = 1/η: the work and heats just swap', () => {
    fc.assert(
      fc.property(cycleArb, ({ gas, legs }) => {
        const engine = summarizeCycle(legs);
        if (!(engine.workOut > 1e-6 * engine.heatIn)) return; // skip degenerate loops
        const pump = summarizeCycle(reverseCycle(gas, legs));
        const scale = engine.heatIn;
        expect(relClose(pump.workOut, -engine.workOut, scale)).toBe(true);
        expect(relClose(pump.heatIn, engine.heatOut, scale)).toBe(true);
        expect(relClose(pump.heatOut, engine.heatIn, scale)).toBe(true);
        expect(coefficientsOfPerformance(pump).heating * engine.efficiency).toBeCloseTo(1, 8);
      }),
      SEED,
    );
  });
});
