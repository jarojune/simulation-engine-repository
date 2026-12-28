/**
 * Process Explorer model (curriculum 2.2–2.7): reversible processes of an ideal gas.
 *
 * Every leg reports Q, W (on the gas), ΔU and ΔS computed from *independent* closed forms,
 * so the first law ΔU = Q + W is a genuine check rather than true by construction.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { exact } from '@simengr/kernel';
import { R } from '@simengr/kernel/constants';

export interface GasState {
  /** Pa */ readonly P: number;
  /** m³ */ readonly V: number;
  /** K */ readonly T: number;
  /** mol */ readonly n: number;
}

export interface Gas {
  /** Quadratic degrees of freedom per particle: 3 monatomic, 5 diatomic (3D). */
  readonly f: number;
}

export const MONATOMIC: Gas = { f: 3 };
export const DIATOMIC: Gas = { f: 5 };

export const molarCv = (gas: Gas) => (gas.f / 2) * R.value;
export const molarCp = (gas: Gas) => molarCv(gas) + R.value;
export const gammaOf = (gas: Gas) => (gas.f + 2) / gas.f;

export type LegKind = 'isochoric' | 'isobaric' | 'isothermal' | 'adiabatic';

export interface Leg {
  readonly kind: LegKind;
  readonly from: GasState;
  readonly to: GasState;
  /** Heat into the gas, J. */
  readonly Q: number;
  /** Work done ON the gas, J (decisions D7). */
  readonly W: number;
  /** Change in internal energy, J. */
  readonly dU: number;
  /** Change in entropy of the gas, J/K. */
  readonly dS: number;
  /** Pressure as a function of volume along the leg (undefined for isochoric legs). */
  readonly pressureAt?: (V: number) => number;
}

export function stateFromPVn(P: number, V: number, n: number): GasState {
  return { P, V, n, T: (P * V) / (n * R.value) };
}

export function stateFromTVn(T: number, V: number, n: number): GasState {
  return { P: (n * R.value * T) / V, V, n, T };
}

function entropyChange(gas: Gas, a: GasState, b: GasState): number {
  return a.n * molarCv(gas) * exact.log(b.T / a.T) + a.n * R.value * exact.log(b.V / a.V);
}

/** Constant volume, to temperature T2. */
export function isochoric(gas: Gas, s: GasState, T2: number): Leg {
  const to = stateFromTVn(T2, s.V, s.n);
  const dU = s.n * molarCv(gas) * (T2 - s.T);
  return {
    kind: 'isochoric',
    from: s,
    to,
    Q: s.n * molarCv(gas) * (T2 - s.T),
    W: 0,
    dU,
    dS: entropyChange(gas, s, to),
  };
}

/** Constant pressure, to volume V2. */
export function isobaric(gas: Gas, s: GasState, V2: number): Leg {
  const to = stateFromPVn(s.P, V2, s.n);
  return {
    kind: 'isobaric',
    from: s,
    to,
    Q: s.n * molarCp(gas) * (to.T - s.T),
    W: -s.P * (V2 - s.V),
    dU: s.n * molarCv(gas) * (to.T - s.T),
    dS: entropyChange(gas, s, to),
    pressureAt: () => s.P,
  };
}

/** Constant temperature, to volume V2. */
export function isothermal(_gas: Gas, s: GasState, V2: number): Leg {
  const to = stateFromTVn(s.T, V2, s.n);
  const W = -s.n * R.value * s.T * exact.log(V2 / s.V);
  return {
    kind: 'isothermal',
    from: s,
    to,
    Q: s.n * R.value * s.T * exact.log(V2 / s.V),
    W,
    dU: 0,
    dS: s.n * R.value * exact.log(V2 / s.V),
    pressureAt: (V) => (s.n * R.value * s.T) / V,
  };
}

/** No heat exchanged (reversible), to volume V2. */
export function adiabatic(gas: Gas, s: GasState, V2: number): Leg {
  const g = gammaOf(gas);
  const P2 = s.P * exact.pow(s.V / V2, g);
  const to = stateFromPVn(P2, V2, s.n);
  return {
    kind: 'adiabatic',
    from: s,
    to,
    Q: 0,
    // W_on = (P2V2 − P1V1)/(γ − 1), independent of the Cv ΔT route used for dU
    W: (P2 * V2 - s.P * s.V) / (g - 1),
    dU: s.n * molarCv(gas) * (to.T - s.T),
    dS: 0,
    pressureAt: (V) => s.P * exact.pow(s.V / V, g),
  };
}

export interface CycleSummary {
  readonly legs: readonly Leg[];
  /** Net work delivered to the surroundings, −ΣW. */
  readonly workOut: number;
  /** Heat absorbed on legs where Q > 0. */
  readonly heatIn: number;
  /** Heat rejected on legs where Q < 0 (positive number). */
  readonly heatOut: number;
  /** workOut / heatIn (NaN if no heat absorbed). */
  readonly efficiency: number;
  readonly Tmin: number;
  readonly Tmax: number;
  readonly netDU: number;
  readonly netDS: number;
}

export function summarizeCycle(legs: readonly Leg[]): CycleSummary {
  let workOut = 0,
    heatIn = 0,
    heatOut = 0,
    netDU = 0,
    netDS = 0;
  let Tmin = Infinity,
    Tmax = -Infinity;
  for (const l of legs) {
    workOut -= l.W;
    if (l.Q > 0) heatIn += l.Q;
    else heatOut -= l.Q;
    netDU += l.dU;
    netDS += l.dS;
    // T is monotonic along each leg type, so its extremes are at the end points.
    for (const T of [l.from.T, l.to.T]) {
      Tmin = Math.min(Tmin, T);
      Tmax = Math.max(Tmax, T);
    }
  }
  return {
    legs,
    workOut,
    heatIn,
    heatOut,
    efficiency: heatIn > 0 ? workOut / heatIn : NaN,
    Tmin,
    Tmax,
    netDU,
    netDS,
  };
}

/** The Carnot cycle between Th and Tc, starting at volume V1 and expanding isothermally to V2. */
export function carnotCycle(
  gas: Gas,
  n: number,
  Th: number,
  Tc: number,
  V1: number,
  V2: number,
): Leg[] {
  const g = gammaOf(gas);
  const a = stateFromTVn(Th, V1, n);
  const l1 = isothermal(gas, a, V2);
  const V3 = V2 * exact.pow(Th / Tc, 1 / (g - 1));
  const l2 = adiabatic(gas, l1.to, V3);
  const V4 = V1 * exact.pow(Th / Tc, 1 / (g - 1));
  const l3 = isothermal(gas, l2.to, V4);
  const l4 = adiabatic(gas, l3.to, V1);
  return [l1, l2, l3, l4];
}

/** The ideal Otto cycle with compression ratio r = V_max / V_min. */
export function ottoCycle(
  gas: Gas,
  n: number,
  T1: number,
  Vmax: number,
  r: number,
  T3: number,
): Leg[] {
  const a = stateFromTVn(T1, Vmax, n);
  const l1 = adiabatic(gas, a, Vmax / r); // compression
  const l2 = isochoric(gas, l1.to, T3); // combustion (heat in)
  const l3 = adiabatic(gas, l2.to, Vmax); // power stroke
  const l4 = isochoric(gas, l3.to, T1); // exhaust (heat out)
  return [l1, l2, l3, l4];
}

/** Diesel cycle: compression ratio r = V_max/V_min, cutoff ratio rc = V3/V2 (heat in at constant P). */
export function dieselCycle(
  gas: Gas,
  n: number,
  T1: number,
  Vmax: number,
  r: number,
  rc: number,
): Leg[] {
  const a = stateFromTVn(T1, Vmax, n);
  const l1 = adiabatic(gas, a, Vmax / r); // compression
  const l2 = isobaric(gas, l1.to, (rc * Vmax) / r); // fuel burns at constant pressure
  const l3 = adiabatic(gas, l2.to, Vmax); // power stroke
  const l4 = isochoric(gas, l3.to, T1); // exhaust
  return [l1, l2, l3, l4];
}

/**
 * Brayton (Joule) cycle of a gas turbine: adiabatic compression by pressure ratio rp, heating at
 * constant pressure to T3, adiabatic expansion back to the starting pressure, cooling at
 * constant pressure.
 */
export function braytonCycle(
  gas: Gas,
  n: number,
  T1: number,
  V1: number,
  rp: number,
  T3: number,
): Leg[] {
  const g = gammaOf(gas);
  const a = stateFromTVn(T1, V1, n);
  const l1 = adiabatic(gas, a, V1 * exact.pow(rp, -1 / g));
  const l2 = isobaric(gas, l1.to, (l1.to.V * T3) / l1.to.T);
  const l3 = adiabatic(gas, l2.to, l2.to.V * exact.pow(rp, 1 / g));
  const l4 = isobaric(gas, l3.to, V1);
  return [l1, l2, l3, l4];
}

/**
 * Stirling cycle: isothermal expansion at Th from V1 to V2, cooling at constant volume to Tc,
 * isothermal compression at Tc back to V1, heating at constant volume to Th.
 */
export function stirlingCycle(
  gas: Gas,
  n: number,
  Th: number,
  Tc: number,
  V1: number,
  V2: number,
): Leg[] {
  const a = stateFromTVn(Th, V1, n);
  const l1 = isothermal(gas, a, V2);
  const l2 = isochoric(gas, l1.to, Tc);
  const l3 = isothermal(gas, l2.to, V1);
  const l4 = isochoric(gas, l3.to, Th);
  return [l1, l2, l3, l4];
}

/** A leg request: the kind and its target (T2 in K for isochoric, V2 in m³ otherwise). */
export interface LegStep {
  readonly kind: LegKind;
  readonly to: number;
}

export function applyStep(gas: Gas, s: GasState, step: LegStep): Leg {
  switch (step.kind) {
    case 'isochoric':
      return isochoric(gas, s, step.to);
    case 'isobaric':
      return isobaric(gas, s, step.to);
    case 'isothermal':
      return isothermal(gas, s, step.to);
    case 'adiabatic':
      return adiabatic(gas, s, step.to);
  }
}

/** Chain steps from a starting state. */
export function buildPath(gas: Gas, start: GasState, steps: readonly LegStep[]): Leg[] {
  const legs: Leg[] = [];
  let s = start;
  for (const step of steps) {
    const leg = applyStep(gas, s, step);
    legs.push(leg);
    s = leg.to;
  }
  return legs;
}

/** The same leg run backwards (reversible, so every Q, W, ΔU and ΔS changes sign). */
export function reverseLeg(gas: Gas, leg: Leg): Leg {
  return applyStep(gas, leg.to, {
    kind: leg.kind,
    to: leg.kind === 'isochoric' ? leg.from.T : leg.from.V,
  });
}

/** A cycle run backwards: an engine becomes a refrigerator or heat pump. */
export function reverseCycle(gas: Gas, legs: readonly Leg[]): Leg[] {
  return [...legs].reverse().map((l) => reverseLeg(gas, l));
}

/** Entropy of state s relative to ref (same amount of gas): nC_V ln(T/T₀) + nR ln(V/V₀). */
export function entropyRelative(gas: Gas, s: GasState, ref: GasState): number {
  return s.n * molarCv(gas) * exact.log(s.T / ref.T) + s.n * R.value * exact.log(s.V / ref.V);
}

export interface PathPoint {
  readonly V: number;
  readonly P: number;
  readonly T: number;
  /** Entropy relative to the reference state, J/K. */
  readonly S: number;
}

/** Points along a leg, for P–V and T–S diagrams. */
export function sampleLeg(gas: Gas, leg: Leg, ref: GasState, samples = 48): PathPoint[] {
  const out: PathPoint[] = [];
  const { from, to } = leg;
  // Along a reversible adiabat S is exactly constant; computing it point by point would only
  // add rounding noise (which a T–S plot would then zoom into).
  const sAdiabat = leg.kind === 'adiabatic' ? entropyRelative(gas, from, ref) : NaN;
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    let s: GasState;
    if (leg.kind === 'isochoric') {
      s = stateFromTVn(from.T + u * (to.T - from.T), from.V, from.n);
    } else {
      const V = from.V * exact.pow(to.V / from.V, u);
      s = stateFromPVn(leg.pressureAt!(V), V, from.n);
    }
    const S = leg.kind === 'adiabatic' ? sAdiabat : entropyRelative(gas, s, ref);
    out.push({ V: s.V, P: s.P, T: s.T, S });
  }
  return out;
}

/**
 * Refrigerator and heat-pump figures for a cycle that takes in work (workOut < 0):
 * COP_R = heat absorbed / work in, COP_HP = heat rejected / work in. NaN for an engine.
 */
export function coefficientsOfPerformance(c: CycleSummary): { cooling: number; heating: number } {
  if (!(c.workOut < 0)) return { cooling: NaN, heating: NaN };
  return { cooling: c.heatIn / -c.workOut, heating: c.heatOut / -c.workOut };
}
