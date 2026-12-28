/**
 * Real gases, potentials and phases (curriculum Unit 4).
 *
 * The van der Waals model is used in two forms:
 * - SI, per mole: (P + a/V_m²)(V_m − b) = RT, with a substance's a and b;
 * - reduced, in units of the critical point: p = P/P_c, v = V/V_c, t = T/T_c, where every
 *   van der Waals gas obeys the same equation, p = 8t/(3v − 1) − 3/v² (the law of
 *   corresponding states). Reduced energies are in units of P_c V_c = (3/8) R T_c per mole.
 *
 * Below t = 1 an isotherm has a loop where compressing the fluid would lower its pressure:
 * Maxwell's equal-area construction replaces the loop by a flat line at the saturation
 * pressure, where liquid and vapour coexist with equal Gibbs free energy.
 *
 * Also here: the internal energy and entropy of the van der Waals fluid (monatomic, c_V = 3R/2),
 * so U, H, F and G and the four Maxwell relations can be checked numerically; second virial
 * coefficients for van der Waals and Lennard-Jones; and a numerical Legendre transform.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { R as R_CONST } from '@simengr/kernel/constants';
import { brent, cubicRealRoots, exact } from '@simengr/kernel';
import { adaptiveSimpson } from '@simengr/kernel';

const R = R_CONST.value;

// --- Reduced van der Waals ---------------------------------------------------------------

/** Reduced pressure p = 8t/(3v − 1) − 3/v² (v > 1/3). */
export function reducedPressure(v: number, t: number): number {
  return (8 * t) / (3 * v - 1) - 3 / (v * v);
}

/** ∂p/∂v at fixed t. Positive inside the spinodal (mechanically unstable). */
export function reducedPressureSlope(v: number, t: number): number {
  const d = 3 * v - 1;
  return (-24 * t) / (d * d) + 6 / (v * v * v);
}

/** Reduced volumes (> 1/3) on the isotherm t where p(v) = p, increasing: one or three. */
export function reducedVolumes(p: number, t: number): number[] {
  // Inside the loop the cubic is badly conditioned at small p (one root runs off to ~8t/3p), so
  // bracket each branch between the spinodal points instead.
  const sp = t < 1 && t > 0 ? spinodal(t) : null;
  if (sp && p > sp.pMin && p < sp.pMax) {
    const f = (v: number) => reducedPressure(v, t) - p;
    const solve = (a: number, b: number) => brent(f, a, b, { tol: 4e-16 * b }).root;
    const lowest = 1 / 3 + 1e-14;
    const inner = [solve(lowest, sp.vLiquid), solve(sp.vLiquid, sp.vGas)];
    // p(v) → 0⁺ as v → ∞, so a non-positive pressure has no vapour root.
    if (p <= 0) return inner;
    const highest = Math.max(2 * sp.vGas, (8 * t) / (3 * p) + 1);
    return [...inner, solve(sp.vGas, highest)];
  }
  // p(3v − 1)v² = 8tv² − 3(3v − 1)  ⇒  3p v³ − (p + 8t) v² + 9v − 3 = 0
  let guesses: number[];
  if (p === 0) {
    // 8t v² − 9v + 3 = 0
    const disc = 81 - 96 * t;
    if (disc < 0) return [];
    const s = Math.sqrt(disc);
    guesses = [(9 - s) / (16 * t), (9 + s) / (16 * t)];
  } else {
    guesses = cubicRealRoots(3 * p, -(p + 8 * t), 9, -3);
  }
  // The cubic is badly scaled when p is tiny: polish each root on p(v) itself, then keep the
  // genuine ones (the residual is small next to the size of the terms).
  const out: number[] = [];
  for (let v of guesses) {
    if (!(v > 1 / 3)) continue;
    for (let i = 0; i < 40; i++) {
      const f = reducedPressure(v, t) - p;
      const d = reducedPressureSlope(v, t);
      if (d === 0 || !Number.isFinite(f)) break;
      let next = v - f / d;
      if (!(next > 1 / 3)) next = (v + 1 / 3) / 2;
      if (Math.abs(next - v) <= 1e-15 * v) {
        v = next;
        break;
      }
      v = next;
    }
    const scale = Math.abs(p) + (8 * t) / (3 * v - 1) + 3 / (v * v);
    if (Math.abs(reducedPressure(v, t) - p) > 1e-10 * scale) continue;
    if (out.some((u) => Math.abs(u - v) <= 1e-9 * v)) continue;
    out.push(v);
  }
  return out.sort((x, y) => x - y);
}

/**
 * The spinodal on isotherm t < 1: the volumes where ∂p/∂v = 0, liquid side first, and their
 * pressures. Between them the fluid is mechanically unstable. Empty for t ≥ 1.
 */
export function spinodal(
  t: number,
): { vLiquid: number; vGas: number; pMin: number; pMax: number } | null {
  if (!(t < 1) || t <= 0) return null;
  // 4t v³ − (3v − 1)² = 0
  const vs = cubicRealRoots(4 * t, -9, 6, -1).filter((v) => v > 1 / 3);
  if (vs.length < 2) return null;
  const vLiquid = vs[0]!;
  const vGas = vs[vs.length - 1]!;
  return { vLiquid, vGas, pMin: reducedPressure(vLiquid, t), pMax: reducedPressure(vGas, t) };
}

/** ∫ p dv along the isotherm t, from v1 to v2. */
export function reducedWork(v1: number, v2: number, t: number): number {
  return ((8 * t) / 3) * exact.log((3 * v2 - 1) / (3 * v1 - 1)) + 3 / v2 - 3 / v1;
}

export interface Coexistence {
  /** Reduced temperature. */
  t: number;
  /** Saturation (vapour) pressure, reduced. */
  p: number;
  /** Reduced volumes of the coexisting liquid and vapour. */
  vLiquid: number;
  vGas: number;
  /** Latent heat of vaporization per mole in units of R T_c: t ln((3v_g − 1)/(3v_l − 1)). */
  latent: number;
}

const coexistCache = new Map<number, Coexistence>();

/**
 * Maxwell's equal-area construction on the isotherm t (0.1 ≤ t < 1): the pressure at which the
 * areas of the loop above and below the line are equal,
 *   ∫_{v_l}^{v_g} p(v) dv = p (v_g − v_l),
 * which is the condition that liquid and vapour have the same Gibbs free energy.
 */
export function coexistence(t: number): Coexistence {
  if (!(t > 0 && t < 1)) throw new RangeError(`coexistence needs 0 < t < 1, got ${t}`);
  const cached = coexistCache.get(t);
  if (cached) return cached;
  const sp = spinodal(t)!;
  const ends = (p: number) => {
    const vs = reducedVolumes(p, t);
    return [vs[0]!, vs[vs.length - 1]!] as const;
  };
  const area = (p: number) => {
    const [vl, vg] = ends(p);
    return reducedWork(vl, vg, t) - p * (vg - vl);
  };
  const eps = 1e-12;
  const lo = Math.max(sp.pMin, 0) + eps * Math.max(1, sp.pMax);
  const hi = sp.pMax * (1 - eps);
  // At very low t the saturation pressure underflows the bracket: shrink lo geometrically.
  let lower = lo;
  while (area(lower) < 0 && lower > 1e-300) lower /= 1e3;
  const { root } = brent(area, lower, hi, { tol: 1e-15 * hi });
  const [vLiquid, vGas] = ends(root);
  const out: Coexistence = {
    t,
    p: root,
    vLiquid,
    vGas,
    latent: t * exact.log((3 * vGas - 1) / (3 * vLiquid - 1)),
  };
  if (coexistCache.size > 2000) coexistCache.clear();
  coexistCache.set(t, out);
  return out;
}

/** Saturation temperature (reduced) at reduced pressure 0 < p < 1: inverse of coexistence(t).p. */
export function saturationTemperature(p: number): number {
  if (!(p > 0 && p < 1)) throw new RangeError(`saturationTemperature needs 0 < p < 1, got ${p}`);
  const f = (t: number) => exact.log(coexistence(t).p / p);
  return brent(f, 0.2, 1 - 1e-9, { tol: 1e-14 }).root;
}

/**
 * Molar Helmholtz free energy of a monatomic van der Waals fluid, in units of P_c V_c, up to a
 * term linear in t (which shifts every phase equally):
 *   f = 4t − 4t ln t − 3/v − (8t/3) ln(3v − 1).
 * Here 4t is U's thermal part c_V R T = (3/2) R T, since R T_c = (8/3) P_c V_c.
 */
export function reducedHelmholtz(v: number, t: number): number {
  return 4 * t - 4 * t * exact.log(t) - 3 / v - ((8 * t) / 3) * exact.log(3 * v - 1);
}

/** Molar Gibbs free energy g = f + p v, in units of P_c V_c. */
export function reducedGibbs(v: number, t: number): number {
  return reducedHelmholtz(v, t) + reducedPressure(v, t) * v;
}

/** Molar entropy s = −∂f/∂t, in units of P_c V_c / T_c (up to a constant). */
export function reducedEntropy(v: number, t: number): number {
  return 4 * exact.log(t) + (8 / 3) * exact.log(3 * v - 1);
}

/**
 * The phases on the isobar p (reduced): at each temperature, the liquid-like (smallest volume)
 * and gas-like (largest volume) solutions and their Gibbs free energies. Where only one
 * solution exists, both entries are the same.
 */
export function isobarPhases(p: number, t: number) {
  const vs = reducedVolumes(p, t);
  const vl = vs[0]!;
  const vg = vs[vs.length - 1]!;
  return {
    vLiquid: vl,
    vGas: vg,
    gLiquid: reducedGibbs(vl, t),
    gGas: reducedGibbs(vg, t),
  };
}

// --- SI van der Waals --------------------------------------------------------------------

/** van der Waals constants (CRC Handbook) and measured critical points (NIST). */
export const SUBSTANCES = {
  He: { name: 'helium', a: 0.00346, b: 2.38e-5, Tc: 5.1953, Pc: 2.2746e5 },
  Ar: { name: 'argon', a: 0.1355, b: 3.201e-5, Tc: 150.687, Pc: 4.863e6 },
  N2: { name: 'nitrogen', a: 0.137, b: 3.87e-5, Tc: 126.192, Pc: 3.3958e6 },
  CH4: { name: 'methane', a: 0.2283, b: 4.278e-5, Tc: 190.564, Pc: 4.5992e6 },
  CO2: { name: 'carbon dioxide', a: 0.364, b: 4.267e-5, Tc: 304.128, Pc: 7.3773e6 },
  H2O: { name: 'water', a: 0.5536, b: 3.049e-5, Tc: 647.096, Pc: 2.2064e7 },
} as const;
export type Substance = keyof typeof SUBSTANCES;

/** Pressure of n moles in volume V at temperature T: nRT/(V − nb) − a n²/V². */
export function vdwPressure(n: number, V: number, T: number, a: number, b: number): number {
  return (n * R * T) / (V - n * b) - (a * n * n) / (V * V);
}

/** Critical point of a van der Waals gas: T_c = 8a/(27Rb), P_c = a/(27b²), V_c = 3b (molar). */
export function vdwCritical(a: number, b: number) {
  return { Tc: (8 * a) / (27 * R * b), Pc: a / (27 * b * b), Vc: 3 * b };
}

/** a and b that put a van der Waals gas's critical point at (T_c, P_c). */
export function vdwConstantsFromCritical(Tc: number, Pc: number) {
  return { a: (27 * R * R * Tc * Tc) / (64 * Pc), b: (R * Tc) / (8 * Pc) };
}

/**
 * Molar volumes of a van der Waals fluid at (P, T), increasing: one root, or three inside the
 * loop (liquid-like, unstable, gas-like). Solves P V³ − (Pb + RT) V² + aV − ab = 0.
 */
export function vdwMolarVolumes(P: number, T: number, a: number, b: number): number[] {
  return cubicRealRoots(P, -(P * b + R * T), a, -a * b).filter((V) => V > b);
}

/** Compressibility factor Z = P V_m / (RT) of a van der Waals gas at molar volume V_m. */
export function vdwCompressibility(Vm: number, T: number, a: number, b: number): number {
  return (vdwPressure(1, Vm, T, a, b) * Vm) / (R * T);
}

/** Second virial coefficient of a van der Waals gas, B₂ = b − a/(RT) (m³/mol). */
export function vdwSecondVirial(T: number, a: number, b: number): number {
  return b - a / (R * T);
}

/** Boyle temperature of a van der Waals gas, where B₂ = 0: T_B = a/(Rb) = (27/8) T_c. */
export function vdwBoyleTemperature(a: number, b: number): number {
  return a / (R * b);
}

// --- Lennard-Jones -----------------------------------------------------------------------

/** Lennard-Jones pair potential (σ = ε = 1), truncated at rc and shifted to 0 there. */
export function ljPotential(r: number, rc = Infinity): number {
  if (r >= rc) return 0;
  const lj = (x: number) => {
    const i6 = 1 / exact.pow(x, 6);
    return 4 * i6 * (i6 - 1);
  };
  return Number.isFinite(rc) ? lj(r) - lj(rc) : lj(r);
}

/**
 * Second virial coefficient of the Lennard-Jones fluid at reduced temperature T* = k_BT/ε, in
 * units of σ² (2D: B₂ = −π ∫(e^{−u/kT} − 1) r dr) or σ³ (3D: −2π ∫(e^{−u/kT} − 1) r² dr).
 * Negative below the Boyle temperature, where attraction wins.
 */
export function ljSecondVirial(Tstar: number, dims: 2 | 3, rc = Infinity): number {
  const mayer = (r: number) => exact.exp(-ljPotential(r, rc) / Tstar) - 1;
  const w = dims === 2 ? (r: number) => r : (r: number) => r * r;
  const pref = dims === 2 ? -Math.PI : -2 * Math.PI;
  // Below 0.5σ the Mayer function is −1 to machine precision at any sensible T*.
  const core = dims === 2 ? 0.125 : exact.pow(0.5, 3) / 3;
  const upper = Math.min(rc, 12);
  let integral = -core;
  for (const [a, b] of [
    [0.5, 1],
    [1, 1.5],
    [1.5, 3],
    [3, upper],
  ] as const) {
    if (a >= upper) break;
    integral += adaptiveSimpson((r) => mayer(r) * w(r), a, Math.min(b, upper), 1e-12);
  }
  // Tail beyond 12σ: e^{−u/kT} − 1 ≈ −u/kT ≈ 4r⁻⁶/T*.
  if (!Number.isFinite(rc)) {
    integral +=
      dims === 2 ? 4 / (Tstar * 4 * exact.pow(12, 4)) : 4 / (Tstar * 3 * exact.pow(12, 3));
  }
  return pref * integral;
}

/** Boyle temperature T*_B of the Lennard-Jones fluid, where B₂ = 0. */
export function ljBoyleTemperature(dims: 2 | 3, rc = Infinity): number {
  return brent((T) => ljSecondVirial(T, dims, rc), 0.5, 20, { tol: 1e-12 }).root;
}

// --- Potentials of the van der Waals fluid (SI, one mole, monatomic) ----------------------

/** Reference state for entropy: S = 0 at T₀ = 298.15 K and V₀ = 0.0244 m³/mol (1 bar). */
export const REFERENCE = { T0: 298.15, V0: (R * 298.15) / 1e5 } as const;

export interface FluidModel {
  readonly a: number;
  readonly b: number;
  /** c_V / R (3/2 for a monatomic gas). */
  readonly cv: number;
}

export const IDEAL_MONATOMIC: FluidModel = { a: 0, b: 0, cv: 1.5 };

/** Pressure P(T, V) per mole. */
export function fluidPressure(m: FluidModel, T: number, V: number): number {
  return (R * T) / (V - m.b) - m.a / (V * V);
}

/** Molar entropy S(T, V) = R[c_V ln(T/T₀) + ln((V − b)/(V₀ − b))]. */
export function fluidEntropy(m: FluidModel, T: number, V: number): number {
  return R * (m.cv * exact.log(T / REFERENCE.T0) + exact.log((V - m.b) / (REFERENCE.V0 - m.b)));
}

/** Molar internal energy U(T, V) = c_V R T − a/V. */
export function fluidEnergy(m: FluidModel, T: number, V: number): number {
  return m.cv * R * T - m.a / V;
}

/** Temperature from entropy and volume: the inverse of fluidEntropy. */
export function fluidTemperature(m: FluidModel, S: number, V: number): number {
  return REFERENCE.T0 * exact.exp((S / R - exact.log((V - m.b) / (REFERENCE.V0 - m.b))) / m.cv);
}

/** The four potentials of one mole at (T, V): U, H = U + PV, F = U − TS, G = H − TS. */
export function potentials(m: FluidModel, T: number, V: number) {
  const P = fluidPressure(m, T, V);
  const S = fluidEntropy(m, T, V);
  const U = fluidEnergy(m, T, V);
  return { T, V, P, S, U, H: U + P * V, F: U - T * S, G: U + P * V - T * S };
}

/** Molar volume at (T, P): the gas-like (largest) root for a van der Waals fluid. */
export function fluidVolume(m: FluidModel, T: number, P: number): number {
  if (m.a === 0) return (R * T) / P + m.b;
  const vs = vdwMolarVolumes(P, T, m.a, m.b);
  return vs[vs.length - 1]!;
}

export interface MaxwellCheck {
  readonly name: string;
  readonly latex: string;
  readonly lhs: number;
  readonly rhs: number;
}

/**
 * The four Maxwell relations at the state (T, V), each side by centred finite differences of
 * the model's own S(T, V), P(T, V), T(S, V) and V(T, P). They agree to the accuracy of the
 * differences; the agreement is what the tests and the 4.2 widget show.
 */
export function maxwellRelations(m: FluidModel, T: number, V: number): MaxwellCheck[] {
  const S = fluidEntropy(m, T, V);
  const P = fluidPressure(m, T, V);
  const hT = 1e-5 * T;
  const hV = 1e-5 * (V - m.b);
  const hS = 1e-5 * R;
  const hP = 1e-5 * P;
  // T(S, P) and V(S, P): at fixed S, find V so that P(T(S, V), V) = P.
  const volumeAt = (s: number, p: number) => {
    const g = (v: number) => fluidPressure(m, fluidTemperature(m, s, v), v) - p;
    return brent(g, V * 0.8 + 0.2 * m.b, V * 1.25, { tol: 1e-15 * V }).root;
  };
  const tempAt = (s: number, p: number) => fluidTemperature(m, s, volumeAt(s, p));
  return [
    {
      name: 'From U(S, V)',
      latex:
        '\\left(\\frac{\\partial T}{\\partial V}\\right)_S = -\\left(\\frac{\\partial P}{\\partial S}\\right)_V',
      lhs: (fluidTemperature(m, S, V + hV) - fluidTemperature(m, S, V - hV)) / (2 * hV),
      rhs: -(
        (fluidPressure(m, fluidTemperature(m, S + hS, V), V) -
          fluidPressure(m, fluidTemperature(m, S - hS, V), V)) /
        (2 * hS)
      ),
    },
    {
      name: 'From F(T, V)',
      latex:
        '\\left(\\frac{\\partial S}{\\partial V}\\right)_T = \\left(\\frac{\\partial P}{\\partial T}\\right)_V',
      lhs: (fluidEntropy(m, T, V + hV) - fluidEntropy(m, T, V - hV)) / (2 * hV),
      rhs: (fluidPressure(m, T + hT, V) - fluidPressure(m, T - hT, V)) / (2 * hT),
    },
    {
      name: 'From G(T, P)',
      latex:
        '\\left(\\frac{\\partial S}{\\partial P}\\right)_T = -\\left(\\frac{\\partial V}{\\partial T}\\right)_P',
      lhs:
        (fluidEntropy(m, T, fluidVolume(m, T, P + hP)) -
          fluidEntropy(m, T, fluidVolume(m, T, P - hP))) /
        (2 * hP),
      rhs: -((fluidVolume(m, T + hT, P) - fluidVolume(m, T - hT, P)) / (2 * hT)),
    },
    {
      name: 'From H(S, P)',
      latex:
        '\\left(\\frac{\\partial T}{\\partial P}\\right)_S = \\left(\\frac{\\partial V}{\\partial S}\\right)_P',
      lhs: (tempAt(S, P + hP) - tempAt(S, P - hP)) / (2 * hP),
      rhs: (volumeAt(S + hS, P) - volumeAt(S - hS, P)) / (2 * hS),
    },
  ];
}

// --- Legendre transform ------------------------------------------------------------------

/**
 * Legendre transform of a convex function f on [lo, hi] at slope p:
 *   g(p) = min_x [f(x) − p x],
 * attained where f′(x) = p. Thermodynamics uses this sign: F(T) = U − TS is the transform of
 * U(S) at slope T, and geometrically g is where the tangent of slope p meets the axis x = 0.
 * Golden-section search; returns the minimizer too.
 */
export function legendre(
  f: (x: number) => number,
  p: number,
  lo: number,
  hi: number,
): { g: number; x: number } {
  const phi = (Math.sqrt(5) - 1) / 2;
  let a = lo;
  let b = hi;
  const h = (x: number) => f(x) - p * x;
  let c = b - phi * (b - a);
  let d = a + phi * (b - a);
  let hc = h(c);
  let hd = h(d);
  for (let i = 0; i < 200 && b - a > 1e-13 * Math.max(1, Math.abs(a) + Math.abs(b)); i++) {
    if (hc < hd) {
      b = d;
      d = c;
      hd = hc;
      c = b - phi * (b - a);
      hc = h(c);
    } else {
      a = c;
      c = d;
      hc = hd;
      d = a + phi * (b - a);
      hd = h(d);
    }
  }
  const x = (a + b) / 2;
  return { g: h(x), x };
}

/**
 * Internal energy of n moles of monatomic ideal gas as a function of entropy, at fixed volume:
 * U(S) = (3/2) nR T₀ e^{2S/(3nR)} (S = 0 at T₀). Convex, with slope ∂U/∂S = T.
 */
export function idealGasEnergyOfEntropy(S: number, n = 1, T0 = REFERENCE.T0): number {
  return 1.5 * n * R * T0 * exact.exp((2 * S) / (3 * n * R));
}
