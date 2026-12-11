/**
 * Process Explorer and Cycle Builder model (curriculum 2.3, 2.4, 2.7): paths, reversal and the
 * diagram samples the views draw.
 */

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  DIATOMIC,
  MONATOMIC,
  type Gas,
  type LegKind,
  type LegStep,
  braytonCycle,
  buildPath,
  carnotCycle,
  dieselCycle,
  entropyRelative,
  molarCp,
  molarCv,
  ottoCycle,
  reverseLeg,
  sampleLeg,
  stateFromTVn,
  stirlingCycle,
  summarizeCycle,
} from './ideal-gas-process.js';
import {
  idealGasEntropyChange,
  idealGasInternalEnergy,
  mayerRelation,
} from '../equations/unit2-laws.js';
import { R } from '@simengr/kernel/constants';

const SEED = { seed: 20261209, numRuns: 150 };
const gasArb = fc.constantFrom<Gas>(MONATOMIC, DIATOMIC);
const kindArb = fc.constantFrom<LegKind>('isochoric', 'isobaric', 'isothermal', 'adiabatic');
const startArb = fc
  .record({
    T: fc.double({ min: 150, max: 1200, noNaN: true }),
    V: fc.double({ min: 1e-3, max: 0.1, noNaN: true }),
    n: fc.double({ min: 0.2, max: 5, noNaN: true }),
  })
  .map(({ T, V, n }) => stateFromTVn(T, V, n));
const stepsArb = fc.array(
  fc.tuple(
    kindArb,
    fc.double({ min: 0.4, max: 2.5, noNaN: true }).filter((r) => Math.abs(r - 1) > 1e-3),
  ),
  { minLength: 1, maxLength: 5 },
);

function toSteps(start: { T: number; V: number }, raw: readonly [LegKind, number][]): LegStep[] {
  // Targets as ratios of the starting T or V keep every path physical.
  return raw.map(([kind, r]) => ({ kind, to: kind === 'isochoric' ? start.T * r : start.V * r }));
}

const close = (a: number, b: number, scale: number, tol = 1e-9) =>
  Math.abs(a - b) <= tol * Math.max(scale, 1e-12);

/** −∮P dV and ∮T dS by the trapezoid rule over the sampled diagram points. */
function diagramAreas(gas: Gas, legs: ReturnType<typeof buildPath>, samples = 2000) {
  const ref = legs[0]!.from;
  let pv = 0,
    ts = 0;
  for (const leg of legs) {
    const pts = sampleLeg(gas, leg, ref, samples);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!,
        b = pts[i]!;
      pv += 0.5 * (a.P + b.P) * (b.V - a.V);
      ts += 0.5 * (a.T + b.T) * (b.S - a.S);
    }
  }
  return { workOut: pv, heatNet: ts };
}

describe('process paths @concept:first-law', () => {
  it('buildPath chains legs: each leg starts where the last ended', () => {
    fc.assert(
      fc.property(gasArb, startArb, stepsArb, (gas, start, raw) => {
        const legs = buildPath(gas, start, toSteps(start, raw));
        expect(legs[0]!.from).toBe(start);
        for (let i = 1; i < legs.length; i++) expect(legs[i]!.from).toBe(legs[i - 1]!.to);
      }),
      SEED,
    );
  });

  it('two paths between the same states: ΔU and ΔS agree, Q and W do not', () => {
    fc.assert(
      fc.property(
        gasArb,
        startArb,
        fc.double({ min: 1.2, max: 3, noNaN: true }),
        fc.double({ min: 1.2, max: 3, noNaN: true }),
        (gas, a, vr, tr) => {
          // Path 1: expand at constant P, then heat at constant V. Path 2: the other way round.
          const V2 = a.V * vr;
          const p1 = buildPath(gas, a, [
            { kind: 'isobaric', to: V2 },
            { kind: 'isochoric', to: a.T * tr * vr },
          ]);
          const p2 = buildPath(gas, a, [
            { kind: 'isochoric', to: a.T * tr },
            { kind: 'isobaric', to: V2 },
          ]);
          const s1 = summarizeCycle(p1);
          const s2 = summarizeCycle(p2);
          const end1 = p1[1]!.to,
            end2 = p2[1]!.to;
          expect(close(end1.T, end2.T, end1.T)).toBe(true);
          expect(close(end1.P, end2.P, end1.P)).toBe(true);
          expect(close(s1.netDU, s2.netDU, Math.abs(s1.netDU))).toBe(true);
          expect(close(s1.netDS, s2.netDS, Math.abs(s1.netDS))).toBe(true);
          // Expanding first does it at the lower pressure, so less work is done by the gas...
          expect(s2.workOut).toBeGreaterThan(s1.workOut);
          // ...and the first law says the heat differs by exactly the same amount.
          const Q1 = p1.reduce((q, l) => q + l.Q, 0);
          const Q2 = p2.reduce((q, l) => q + l.Q, 0);
          expect(close(Q2 - Q1, s2.workOut - s1.workOut, Math.abs(Q1) + Math.abs(Q2))).toBe(true);
        },
      ),
      SEED,
    );
  });

  it('a reversed leg undoes the original: every Q, W, ΔU, ΔS changes sign', () => {
    fc.assert(
      fc.property(
        gasArb,
        startArb,
        kindArb,
        fc.double({ min: 0.4, max: 2.5, noNaN: true }),
        (gas, s, k, r) => {
          const [leg] = buildPath(gas, s, toSteps(s, [[k, r]]));
          const back = reverseLeg(gas, leg!);
          const scale = Math.abs(leg!.Q) + Math.abs(leg!.W) + 1e-9;
          expect(close(back.to.T, s.T, s.T)).toBe(true);
          expect(close(back.to.V, s.V, s.V)).toBe(true);
          expect(close(back.Q, -leg!.Q, scale)).toBe(true);
          expect(close(back.W, -leg!.W, scale)).toBe(true);
          expect(close(back.dU, -leg!.dU, scale)).toBe(true);
          expect(close(back.dS, -leg!.dS, Math.abs(leg!.dS) + 1e-12)).toBe(true);
        },
      ),
      SEED,
    );
  });

  it('U = (f/2) nRT, so every leg has ΔU = (f/2) nR ΔT @eq:ideal-gas-internal-energy', () => {
    fc.assert(
      fc.property(
        gasArb,
        startArb,
        kindArb,
        fc.double({ min: 0.4, max: 2.5, noNaN: true }),
        (gas, s, k, r) => {
          const [leg] = buildPath(gas, s, toSteps(s, [[k, r]]));
          const U = (T: number) => idealGasInternalEnergy.solveFor('U', { f: gas.f, n: s.n, T });
          expect(close(leg!.dU, U(leg!.to.T) - U(leg!.from.T), U(s.T))).toBe(true);
        },
      ),
      SEED,
    );
  });
});

describe('heat capacities @concept:processes-and-heat-capacities', () => {
  it('heat at constant volume is nC_VΔT; at constant pressure nC_PΔT, with C_P − C_V = R @eq:mayer-relation', () => {
    fc.assert(
      fc.property(gasArb, startArb, fc.double({ min: 1.1, max: 2.5, noNaN: true }), (gas, s, r) => {
        const [v] = buildPath(gas, s, [{ kind: 'isochoric', to: s.T * r }]);
        const [p] = buildPath(gas, s, [{ kind: 'isobaric', to: s.V * r }]);
        const dT = s.T * (r - 1);
        expect(close(v!.Q, s.n * molarCv(gas) * dT, v!.Q)).toBe(true);
        expect(close(p!.Q, s.n * molarCp(gas) * dT, p!.Q)).toBe(true);
        // The extra heat at constant pressure pays for the work the expanding gas does.
        expect(close(p!.Q - v!.Q, -p!.W, p!.Q)).toBe(true);
        expect(mayerRelation.solveFor('Cp', { Cv: molarCv(gas) })).toBeCloseTo(molarCp(gas), 10);
      }),
      SEED,
    );
  });

  it('isothermal heat is all turned into work; adiabatic work all comes out of U', () => {
    fc.assert(
      fc.property(gasArb, startArb, fc.double({ min: 0.4, max: 2.5, noNaN: true }), (gas, s, r) => {
        const [iso] = buildPath(gas, s, [{ kind: 'isothermal', to: s.V * r }]);
        const [adi] = buildPath(gas, s, [{ kind: 'adiabatic', to: s.V * r }]);
        expect(iso!.dU).toBe(0);
        expect(close(iso!.Q, -iso!.W, Math.abs(iso!.W))).toBe(true);
        expect(adi!.Q).toBe(0);
        expect(close(adi!.W, adi!.dU, Math.abs(adi!.dU))).toBe(true);
      }),
      SEED,
    );
  });
});

describe('entropy along paths @concept:entropy-and-irreversibility', () => {
  it('each leg’s ΔS is the registry ΔS = nC_V ln(T₂/T₁) + nR ln(V₂/V₁) @eq:ideal-gas-entropy-change', () => {
    fc.assert(
      fc.property(
        gasArb,
        startArb,
        kindArb,
        fc.double({ min: 0.4, max: 2.5, noNaN: true }),
        (gas, s, k, r) => {
          const [leg] = buildPath(gas, s, toSteps(s, [[k, r]]));
          const dS = idealGasEntropyChange.solveFor('dS', {
            n: s.n,
            Cv: molarCv(gas),
            T1: leg!.from.T,
            T2: leg!.to.T,
            V1: leg!.from.V,
            V2: leg!.to.V,
          });
          expect(close(leg!.dS, dS, Math.abs(dS) + s.n * R.value)).toBe(true);
        },
      ),
      SEED,
    );
  });

  it('an adiabat samples to one exact entropy (a vertical T–S line, no rounding wiggle)', () => {
    fc.assert(
      fc.property(
        gasArb,
        startArb,
        fc.double({ min: 0.2, max: 5, noNaN: true }),
        (gas, start, r) => {
          const [leg] = buildPath(gas, start, [{ kind: 'adiabatic', to: start.V * r }]);
          const pts = sampleLeg(gas, leg!, start, 32);
          expect(new Set(pts.map((p) => p.S)).size).toBe(1);
          expect(pts[0]!.S).toBe(0);
        },
      ),
      SEED,
    );
  });

  it('diagram samples start and end on the leg’s states and track S relative to the start', () => {
    fc.assert(
      fc.property(gasArb, startArb, stepsArb, (gas, start, raw) => {
        const legs = buildPath(gas, start, toSteps(start, raw));
        let S = 0;
        for (const leg of legs) {
          const pts = sampleLeg(gas, leg, start, 16);
          const a = pts[0]!,
            b = pts[pts.length - 1]!;
          expect(close(a.V, leg.from.V, leg.from.V)).toBe(true);
          expect(close(b.P, leg.to.P, leg.to.P, 1e-8)).toBe(true);
          expect(close(b.T, leg.to.T, leg.to.T, 1e-8)).toBe(true);
          S += leg.dS;
          expect(close(b.S, S, start.n * R.value, 1e-8)).toBe(true);
          expect(close(b.S, entropyRelative(gas, leg.to, start), start.n * R.value, 1e-8)).toBe(
            true,
          );
        }
      }),
      SEED,
    );
  });
});

describe('cycle diagrams @concept:heat-engines', () => {
  const named = (gas: Gas) =>
    [
      ['Carnot', carnotCycle(gas, 1, 600, 300, 1e-3, 3e-3)],
      ['Otto', ottoCycle(gas, 1, 300, 1e-3, 8, 1800)],
      ['Diesel', dieselCycle(gas, 1, 300, 1e-3, 18, 2)],
      ['Brayton', braytonCycle(gas, 1, 300, 2e-2, 8, 1300)],
      ['Stirling', stirlingCycle(gas, 1, 700, 300, 1e-3, 4e-3)],
    ] as const;

  it('every named cycle closes: it ends in the state it started from', () => {
    for (const gas of [MONATOMIC, DIATOMIC]) {
      for (const [, legs] of named(gas)) {
        const a = legs[0].from,
          z = legs[legs.length - 1]!.to;
        expect(close(z.T, a.T, a.T)).toBe(true);
        expect(close(z.V, a.V, a.V)).toBe(true);
      }
    }
  });

  it('the area inside the loop is the net work, on the P–V and the T–S diagram alike', () => {
    for (const gas of [MONATOMIC, DIATOMIC]) {
      for (const [name, legs] of named(gas)) {
        const c = summarizeCycle(legs);
        const { workOut, heatNet } = diagramAreas(gas, legs);
        expect(Math.abs(workOut - c.workOut) / c.workOut, `${name} P–V`).toBeLessThan(1e-5);
        expect(Math.abs(heatNet - c.workOut) / c.workOut, `${name} T–S`).toBeLessThan(1e-5);
      }
    }
  });
});
