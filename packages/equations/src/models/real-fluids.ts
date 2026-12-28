/**
 * Real working fluids and the cycles engineers build from them (curriculum 6.4).
 *
 * Properties come from tables generated from CoolProp (tools/fluid-tables/generate.py) and
 * interpolated with cubic Hermite splines:
 *
 * - on the saturation dome, h and s against u = √(1 − T/T_c) (the knots crowd towards the
 *   critical point), and ln P and ln v against 1/T (Clausius–Clapeyron makes them nearly
 *   linear there);
 * - for superheated vapour, h and s on a grid of pressure and superheat ΔT = ΔT_max·w³.
 *
 * Compressed and subcooled liquid are found from the saturated liquid at the same temperature,
 * to first order in P − P_sat(T) (`liquidState`); the pump's work is v_f ΔP, which neglects
 * the liquid's compressibility (0.3 % at 15 MPa, a few parts in 10⁵ of the efficiency).
 * Tests check all of it against CoolProp off the table knots, and whole cycles against
 * cycles computed with CoolProp directly.
 *
 * Reference states are CoolProp's: water (IAPWS) u = s = 0 for the saturated liquid at the
 * triple point; R134a (IIR) h = 200 kJ/kg, s = 1 kJ/(kg·K) for the saturated liquid at 0 °C.
 * Only differences of h and s carry meaning.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { R134A_TABLE, WATER_TABLE, type FluidTableData } from './data/fluid-tables.js';
import { brent, exact } from '@simengr/kernel';
import { hermite, hermite2 } from '@simengr/kernel';

export type FluidId = 'water' | 'r134a';

/** A fluid with its tables prepared for interpolation. */
export interface Fluid {
  readonly id: FluidId;
  readonly name: string;
  /** Critical temperature, K, and pressure, Pa. */
  readonly Tc: number;
  readonly Pc: number;
  /** Molar mass, kg/mol. */
  readonly M: number;
  /** Lowest saturation temperature and highest pressure the tables cover. */
  readonly Tmin: number;
  readonly Tmax: number;
  readonly Pmin: number;
  readonly Pmax: number;
  /** Largest superheat in the vapour table, K. */
  readonly dTmax: number;
  readonly data: FluidTableData;
  /** Saturation knots as increasing abscissae: u = √(1 − T/T_c) and 1/T. */
  readonly u: Float64Array;
  readonly invT: Float64Array;
  /** Vapour grid columns w (uniform on [0, 1]). */
  readonly w: Float64Array;
}

function prepare(data: FluidTableData, id: FluidId): Fluid {
  const T = data.sat.T;
  const u = Float64Array.from(T, (t) => Math.sqrt(Math.max(0, 1 - t / data.Tc)));
  const invT = Float64Array.from(T, (t) => 1 / t);
  const w = Float64Array.from({ length: data.nW }, (_, j) => j / (data.nW - 1));
  return {
    id,
    name: data.name,
    Tc: data.Tc,
    Pc: data.Pc,
    M: data.M,
    Tmin: T[T.length - 1]!,
    Tmax: T[0]!,
    Pmin: exact.exp(data.lnP[0]!),
    Pmax: exact.exp(data.lnP[data.lnP.length - 1]!),
    dTmax: data.dTmax,
    data,
    u,
    invT,
    w,
  };
}

export const WATER: Fluid = prepare(WATER_TABLE, 'water');
export const R134A: Fluid = prepare(R134A_TABLE, 'r134a');
export const FLUIDS: Readonly<Record<FluidId, Fluid>> = { water: WATER, r134a: R134A };

// --- Saturation ----------------------------------------------------------------------------

/** Saturated liquid (f) and vapour (g) at one temperature. SI. */
export interface SaturationState {
  T: number;
  P: number;
  hf: number;
  hg: number;
  sf: number;
  sg: number;
  vf: number;
  vg: number;
}

function uOf(f: Fluid, T: number): number {
  return Math.sqrt(Math.max(0, 1 - T / f.Tc));
}

function checkT(f: Fluid, T: number): void {
  if (!(T >= f.Tmin - 1e-9 && T <= f.Tmax + 1e-9))
    throw new RangeError(
      `${f.name}: saturation temperature ${T} K outside ${f.Tmin.toFixed(2)}–${f.Tmax.toFixed(2)} K`,
    );
}

/** Saturation pressure at T, Pa. */
export function saturationPressure(f: Fluid, T: number): number {
  checkT(f, T);
  return exact.exp(hermite(f.invT, f.data.sat.lnP, 1 / T));
}

/** Saturated liquid and vapour properties at T. */
export function saturation(f: Fluid, T: number): SaturationState {
  checkT(f, T);
  const s = f.data.sat;
  const u = uOf(f, T);
  const x = 1 / T;
  return {
    T,
    P: exact.exp(hermite(f.invT, s.lnP, x)),
    hf: hermite(f.u, s.hf, u),
    hg: hermite(f.u, s.hg, u),
    sf: hermite(f.u, s.sf, u),
    sg: hermite(f.u, s.sg, u),
    vf: exact.exp(hermite(f.invT, s.lnvf, x)),
    vg: exact.exp(hermite(f.invT, s.lnvg, x)),
  };
}

/** Saturation temperature at P, K (inverts the ln P table). */
export function saturationTemperature(f: Fluid, P: number): number {
  const lnP = exact.log(P);
  const lnPs = f.data.sat.lnP;
  if (!(lnP <= lnPs[0]! + 1e-12 && lnP >= lnPs[lnPs.length - 1]! - 1e-12))
    throw new RangeError(`${f.name}: pressure ${P} Pa outside the saturation table`);
  // ln P falls along the knots (T decreasing): bracket between neighbouring knots first.
  let k = 0;
  while (k < lnPs.length - 2 && lnPs[k + 1]! > lnP) k++;
  const g = (T: number) => hermite(f.invT, lnPs, 1 / T) - lnP;
  return brent(g, f.data.sat.T[k + 1]!, f.data.sat.T[k]!, { tol: 1e-10 }).root;
}

/** Saturation properties at pressure P. */
export function saturationAtPressure(f: Fluid, P: number): SaturationState {
  return saturation(f, saturationTemperature(f, P));
}

// --- Superheated vapour --------------------------------------------------------------------

function checkP(f: Fluid, P: number): void {
  if (!(P >= f.Pmin * (1 - 1e-9) && P <= f.Pmax * (1 + 1e-9)))
    throw new RangeError(`${f.name}: vapour table covers ${f.Pmin} to ${f.Pmax} Pa, not ${P} Pa`);
}

function wOf(f: Fluid, dT: number): number {
  return exact.cbrt(Math.max(0, dT) / f.dTmax);
}

/** Enthalpy and entropy of vapour at P with superheat dT = T − T_sat(P) ≥ 0. */
export function vapourBySuperheat(f: Fluid, P: number, dT: number): { h: number; s: number } {
  checkP(f, P);
  if (dT > f.dTmax * (1 + 1e-9))
    throw new RangeError(`${f.name}: superheat ${dT} K beyond the table's ${f.dTmax} K`);
  const lnP = exact.log(P);
  const w = wOf(f, dT);
  return {
    h: hermite2(f.data.lnP, f.w, f.data.h, lnP, w),
    s: hermite2(f.data.lnP, f.w, f.data.s, lnP, w),
  };
}

// --- States --------------------------------------------------------------------------------

export type Phase = 'liquid' | 'mixture' | 'vapour';

/** A thermodynamic state of the fluid. x is the quality (vapour mass fraction), NaN off the dome. */
export interface FluidState {
  P: number;
  T: number;
  h: number;
  s: number;
  x: number;
  phase: Phase;
}

/**
 * Compressed (subcooled) liquid at P and T, to first order in P − P_sat(T) from the saturated
 * liquid at T: (∂h/∂P)_T = v(1 − Tβ) and (∂s/∂P)_T = −vβ, with the expansivity β = d ln v_f/dT
 * taken along the saturated-liquid line. Dropping β (h ≈ h_f + vΔP) overshoots badly for
 * refrigerant liquids, whose Tβ is not small.
 */
export function liquidState(f: Fluid, P: number, T: number): FluidState {
  const sat = saturation(f, T);
  const dP = P - sat.P;
  const Ta = Math.max(f.Tmin, T - 0.25);
  const Tb = Math.min(f.Tmax, T + 0.25);
  const beta =
    (hermite(f.invT, f.data.sat.lnvf, 1 / Tb) - hermite(f.invT, f.data.sat.lnvf, 1 / Ta)) /
    (Tb - Ta);
  return {
    P,
    T,
    h: sat.hf + sat.vf * (1 - T * beta) * dP,
    s: sat.sf - sat.vf * beta * dP,
    x: NaN,
    phase: 'liquid',
  };
}

/** Superheated vapour at P and T (T ≥ T_sat(P)). */
export function vapourState(f: Fluid, P: number, T: number): FluidState {
  const Ts = saturationTemperature(f, P);
  const { h, s } = vapourBySuperheat(f, P, T - Ts);
  return { P, T, h, s, x: NaN, phase: 'vapour' };
}

/** A wet mixture at P with quality x. */
export function mixtureState(f: Fluid, P: number, x: number): FluidState {
  const sat = saturationAtPressure(f, P);
  return {
    P,
    T: sat.T,
    h: sat.hf + x * (sat.hg - sat.hf),
    s: sat.sf + x * (sat.sg - sat.sf),
    x,
    phase: 'mixture',
  };
}

/**
 * The state at P where `prop` (h or s) takes the value `value`: on the dome if between the
 * saturated values, otherwise liquid or vapour found by root finding on temperature.
 */
function stateFrom(f: Fluid, P: number, prop: 'h' | 's', value: number): FluidState {
  const sat = saturationAtPressure(f, P);
  const lo = prop === 'h' ? sat.hf : sat.sf;
  const hi = prop === 'h' ? sat.hg : sat.sg;
  if (value >= lo && value <= hi) return mixtureState(f, P, (value - lo) / (hi - lo));
  if (value > hi) {
    const g = (dT: number) => vapourBySuperheat(f, P, dT)[prop] - value;
    if (g(f.dTmax) < 0) throw new RangeError(`${f.name}: state beyond the vapour table at ${P} Pa`);
    const dT = brent(g, 0, f.dTmax, { tol: 1e-9 }).root;
    return vapourState(f, P, sat.T + dT);
  }
  const g = (T: number) => liquidState(f, P, T)[prop] - value;
  if (g(f.Tmin) > 0) throw new RangeError(`${f.name}: liquid colder than the table at ${P} Pa`);
  const T = brent(g, f.Tmin, sat.T, { tol: 1e-9 }).root;
  return liquidState(f, P, T);
}

/** State from pressure and enthalpy. */
export function stateFromPH(f: Fluid, P: number, h: number): FluidState {
  return stateFrom(f, P, 'h', h);
}

/** State from pressure and entropy. */
export function stateFromPS(f: Fluid, P: number, s: number): FluidState {
  return stateFrom(f, P, 's', s);
}

// --- Diagrams ------------------------------------------------------------------------------

/**
 * Points on the saturation dome from T_min up to the table's top knot just below T_c, spaced
 * evenly in √(1 − T/T_c) so they crowd where the dome closes. Each gives both sides.
 */
export function dome(f: Fluid, n = 80): SaturationState[] {
  const states: SaturationState[] = [];
  const uLo = uOf(f, f.Tmax);
  const uHi = uOf(f, f.Tmin);
  for (let i = 0; i < n; i++) {
    const u = uHi + ((uLo - uHi) * i) / (n - 1);
    states.push(saturation(f, Math.min(f.Tmax, Math.max(f.Tmin, f.Tc * (1 - u * u)))));
  }
  return states;
}

/**
 * Points along an isobar from saturated liquid at P (or colder liquid from Tlow) to vapour
 * at Thigh, for T–s and P–h diagrams. Liquid points sit on the saturated-liquid line at their
 * temperature (incompressible approximation).
 */
export function isobar(f: Fluid, P: number, Tlow: number, Thigh: number, n = 24): FluidState[] {
  const sat = saturationAtPressure(f, P);
  const out: FluidState[] = [];
  const tl = Math.max(f.Tmin, Math.min(Tlow, sat.T));
  for (let i = 0; i < n; i++) {
    const T = tl + ((sat.T - tl) * i) / (n - 1);
    out.push(i === n - 1 ? mixtureState(f, P, 0) : liquidState(f, P, T));
  }
  out.push(mixtureState(f, P, 1));
  if (Thigh > sat.T) {
    const top = Math.min(Thigh, sat.T + f.dTmax);
    for (let i = 1; i <= n; i++) out.push(vapourState(f, P, sat.T + ((top - sat.T) * i) / n));
  }
  return out;
}

// --- Cycles --------------------------------------------------------------------------------

export interface RankineInput {
  /** Boiler and condenser pressures, Pa. */
  Pboiler: number;
  Pcondenser: number;
  /** Turbine inlet temperature, K; null for saturated vapour. */
  Tturbine: number | null;
  /** Isentropic efficiencies of turbine and pump (0–1]. */
  etaTurbine?: number;
  etaPump?: number;
  fluid?: Fluid;
}

export interface RankineResult {
  /** 1 condenser exit, 2 pump exit, 3 turbine inlet, 4 turbine exit; 4s the ideal exit. */
  states: { 1: FluidState; 2: FluidState; 3: FluidState; 4: FluidState; '4s': FluidState };
  /** Per kilogram of working fluid, J/kg. */
  wTurbine: number;
  wPump: number;
  qIn: number;
  qOut: number;
  wNet: number;
  efficiency: number;
  /** Carnot efficiency between the condenser and the turbine inlet temperatures. */
  carnot: number;
  /** Pump work over turbine work. */
  backWorkRatio: number;
}

/**
 * The simple Rankine cycle: pump saturated liquid from the condenser to boiler pressure,
 * boil (and superheat) at constant pressure, expand through the turbine, condense.
 */
export function rankineCycle({
  Pboiler,
  Pcondenser,
  Tturbine,
  etaTurbine = 1,
  etaPump = 1,
  fluid = WATER,
}: RankineInput): RankineResult {
  if (!(Pboiler > Pcondenser))
    throw new RangeError('boiler pressure must exceed condenser pressure');
  const c = saturationAtPressure(fluid, Pcondenser);
  const s1: FluidState = { P: Pcondenser, T: c.T, h: c.hf, s: c.sf, x: 0, phase: 'mixture' };
  // Pump: v dP for an incompressible liquid; the losses heat the liquid slightly.
  const wPumpIdeal = c.vf * (Pboiler - Pcondenser);
  const wPump = wPumpIdeal / etaPump;
  // liquid heat capacity dh_f/dT, for the small warming the pump's losses cause
  const Ta = Math.max(fluid.Tmin, c.T - 0.5);
  const Tb = Math.min(fluid.Tmax, c.T + 0.5);
  const cf = (saturation(fluid, Tb).hf - saturation(fluid, Ta).hf) / (Tb - Ta);
  const T2 = c.T + (wPump - wPumpIdeal) / cf;
  const s2: FluidState = {
    P: Pboiler,
    T: T2,
    h: c.hf + wPump,
    s: c.sf + (wPump - wPumpIdeal) / c.T,
    x: NaN,
    phase: 'liquid',
  };
  const b = saturationAtPressure(fluid, Pboiler);
  const s3 =
    Tturbine === null || Tturbine <= b.T
      ? { ...mixtureState(fluid, Pboiler, 1) }
      : vapourState(fluid, Pboiler, Tturbine);
  const s4s = stateFromPS(fluid, Pcondenser, s3.s);
  const h4 = s3.h - etaTurbine * (s3.h - s4s.h);
  const s4 = stateFromPH(fluid, Pcondenser, h4);
  const wTurbine = s3.h - s4.h;
  const qIn = s3.h - s2.h;
  const qOut = s4.h - s1.h;
  const wNet = wTurbine - wPump;
  return {
    states: { 1: s1, 2: s2, 3: s3, 4: s4, '4s': s4s },
    wTurbine,
    wPump,
    qIn,
    qOut,
    wNet,
    efficiency: wNet / qIn,
    carnot: 1 - c.T / s3.T,
    backWorkRatio: wPump / wTurbine,
  };
}

export interface RefrigerationInput {
  /** Evaporating and condensing temperatures, K. */
  Tevaporator: number;
  Tcondenser: number;
  /** Isentropic efficiency of the compressor (0–1]. */
  etaCompressor?: number;
  /** Superheat at the evaporator exit and subcooling at the condenser exit, K. */
  superheat?: number;
  subcool?: number;
  fluid?: Fluid;
}

export interface RefrigerationResult {
  /** 1 compressor inlet, 2 compressor exit, 3 condenser exit, 4 evaporator inlet; 2s ideal. */
  states: { 1: FluidState; 2: FluidState; 3: FluidState; 4: FluidState; '2s': FluidState };
  Pevaporator: number;
  Pcondenser: number;
  /** Per kilogram, J/kg: heat taken from the cold space, work in, heat rejected. */
  qL: number;
  w: number;
  qH: number;
  /** Coefficients of performance as a refrigerator and as a heat pump, and Carnot's. */
  cop: number;
  copHeatPump: number;
  copCarnot: number;
  copCarnotHeatPump: number;
  /** Pressure ratio across the compressor. */
  pressureRatio: number;
}

/**
 * The vapour-compression cycle: compress vapour from the evaporator, condense it, throttle
 * the liquid through an expansion valve (constant enthalpy), evaporate it in the cold space.
 */
export function vaporCompressionCycle({
  Tevaporator,
  Tcondenser,
  etaCompressor = 1,
  superheat = 0,
  subcool = 0,
  fluid = R134A,
}: RefrigerationInput): RefrigerationResult {
  if (!(Tcondenser > Tevaporator))
    throw new RangeError('the condenser must be hotter than the evaporator');
  const e = saturation(fluid, Tevaporator);
  const c = saturation(fluid, Tcondenser);
  const s1 =
    superheat > 0 ? vapourState(fluid, e.P, Tevaporator + superheat) : mixtureState(fluid, e.P, 1);
  const s2s = stateFromPS(fluid, c.P, s1.s);
  const s2 = stateFromPH(fluid, c.P, s1.h + (s2s.h - s1.h) / etaCompressor);
  const s3 =
    subcool > 0 ? liquidState(fluid, c.P, Tcondenser - subcool) : mixtureState(fluid, c.P, 0);
  const s4 = stateFromPH(fluid, e.P, s3.h);
  const qL = s1.h - s4.h;
  const w = s2.h - s1.h;
  const qH = s2.h - s3.h;
  return {
    states: { 1: s1, 2: s2, 3: s3, 4: s4, '2s': s2s },
    Pevaporator: e.P,
    Pcondenser: c.P,
    qL,
    w,
    qH,
    cop: qL / w,
    copHeatPump: qH / w,
    copCarnot: Tevaporator / (Tcondenser - Tevaporator),
    copCarnotHeatPump: Tcondenser / (Tcondenser - Tevaporator),
    pressureRatio: c.P / e.P,
  };
}
