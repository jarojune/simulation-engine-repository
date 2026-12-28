/**
 * Head loss in full pipes, as EPANET 2.2 computes it (phase 5, step 4). Plain functions in SI,
 * for `pipe-network` (EPANET stage 1) and for any program that sizes a pipe.
 *
 * Each law gives the head a pipe uses up, h, as a function of the flow Q through it, with the
 * sign of Q: positive h means head falls in the direction of positive Q. The resistance of a
 * pipe depends only on its geometry and wall, so it is computed once (in an engine's `init`),
 * and the head loss and its gradient dh/dQ, which the global gradient algorithm needs, are
 * computed from it at each iteration without allocating.
 *
 * | Law             | Head loss                         | Resistance r, in SI               |
 * | --------------- | --------------------------------- | --------------------------------- |
 * | Hazen–Williams  | h = r Q\|Q\|^0.852                | about 10.667 L C^-1.852 D^-4.871  |
 * | Darcy–Weisbach  | h = f(Re, ε/D) r Q\|Q\|           | about 0.0826 L D^-5               |
 * | Chezy–Manning   | h = r Q\|Q\|                      | about 10.24 n² L D^-5.33          |
 * | Minor loss      | h = m Q\|Q\|                      | m about 0.0826 K D^-4             |
 *
 * **EPANET's arithmetic, in SI.** EPANET computes in US units: feet, cubic feet per second, and
 * the coefficients of its manual's Table 3.1 (4.727 for Hazen–Williams, g = 32.2 ft/s² for
 * Darcy–Weisbach and minor losses, 1.49 for Chezy–Manning), converting SI input with 1 ft =
 * 0.3048 m and 1 ft³ = 0.028317 m³. The functions here apply the same coefficients through the
 * same conversions, so `pipe-network` can agree with OWA-EPANET to rounding rather than to the
 * size of those choices. They differ from the textbook SI forms in the registry
 * (`hazen-williams`, `darcy-weisbach`, `chezy-manning`, `minor-loss`) by up to 0.6 %: the claims
 * in head-loss.test.ts measure how much.
 *
 * **The friction factor** follows EPANET too: f = 64/Re for Re ≤ 2000 (Hagen–Poiseuille), the
 * Swamee–Jain approximation of Colebrook–White for Re ≥ 4000, and between them E. Dunlop's
 * cubic, which joins the two with matching values and slopes.
 *
 * Not here: EPANET's solver details. Its linear head loss for Hazen–Williams flows whose
 * gradient falls below `RQtol`, its handling of closed links, and its barrier functions belong
 * to the network solver (phase 5, step 5).
 *
 * Sources: OWA-EPANET 2.2 `src/hydcoeffs.c` (`resistcoeff`, `pipecoeff`, `DWpipecoeff`,
 * `frictionFactor`) and `src/input1.c` (unit conversions, minor-loss coefficient); L. A.
 * Rossman et al., EPANET 2.2 User Manual (EPA/600/R-20/133, 2020), §3 and Table 3.1;
 * P. K. Swamee and A. K. Jain, J. Hydraul. Div. ASCE 102 (1976) 657.
 */

import { exact } from '@simengr/kernel';

/** Metres per foot, as EPANET converts lengths (EPANET 2.2 `types.h`, `MperFT`). */
export const EPANET_M_PER_FT = 0.3048;
/** Cubic metres per cubic foot, as EPANET converts flows (`M3perFT3`); 0.3048³ is 0.028316847. */
export const EPANET_M3_PER_FT3 = 0.028317;
/** EPANET's default kinematic viscosity, water at 20 °C: 1.1 × 10⁻⁵ ft²/s (`VISCOS`), in m²/s. */
export const EPANET_VISCOSITY = 1.1e-5 * EPANET_M_PER_FT * EPANET_M_PER_FT;
/** The flow exponent of Hazen–Williams in EPANET (`Hexp`). */
export const HAZEN_WILLIAMS_EXPONENT = 1.852;
/** EPANET's laminar limit: f = 64/Re at and below this Reynolds number. */
export const LAMINAR_REYNOLDS = 2000;
/** EPANET's turbulent limit: Swamee–Jain at and above this Reynolds number. */
export const TURBULENT_REYNOLDS = 4000;

const FT = EPANET_M_PER_FT;
const FT3 = EPANET_M3_PER_FT3;
/** EPANET's g in ft/s². */
const G_FT = 32.2;
/**
 * EPANET's Reynolds number is 4 Q / (π ν D) with Q in ft³/s and ν D in ft³/s, so an SI flow
 * reaches it multiplied by 0.3048³ / 0.028317 (= 0.999 994 6).
 */
const RE_SCALE = (FT * FT * FT) / FT3;
/** −2 / ln 10: turns ln into −2 log₁₀ (EPANET's `A9`). */
const A9 = -2 / Math.LN10;
/** Swamee–Jain's 5.74 / Re^0.9 at Re = 4000 (EPANET's `AB`). */
const AB = 5.74 / exact.pow(TURBULENT_REYNOLDS, 0.9);
/** −0.9 × 2 × 2 / ln 10 × AB (EPANET's `AC = AA * AB`). */
const AC = ((-2 * 0.9 * 2) / Math.LN10) * AB;

// --- Resistances: once per pipe ------------------------------------------------------------

/**
 * Hazen–Williams resistance r (s^1.852/m^4.556), with h = r Q|Q|^0.852.
 * EPANET: R = 4.727 L C^-1.852 D^-4.871 in feet and ft³/s.
 *
 * @param length pipe length, m
 * @param diameter inside diameter, m
 * @param c Hazen–Williams coefficient C
 */
export function hazenWilliamsResistance(length: number, diameter: number, c: number): number {
  const rUS =
    (4.727 * (length / FT)) /
    exact.pow(c, HAZEN_WILLIAMS_EXPONENT) /
    exact.pow(diameter / FT, 4.871);
  return (FT * rUS) / exact.pow(FT3, HAZEN_WILLIAMS_EXPONENT);
}

/**
 * Darcy–Weisbach resistance r (s²/m⁵) without the friction factor, with h = f r Q|Q|:
 * r = L / (2 g D A²). EPANET: R = L / (2 × 32.2 × D × (π D²/4)²) in feet.
 *
 * @param length pipe length, m
 * @param diameter inside diameter, m
 */
export function darcyWeisbachResistance(length: number, diameter: number): number {
  const d = diameter / FT;
  const area = (Math.PI * d * d) / 4;
  const rUS = length / FT / 2 / G_FT / d / (area * area);
  return (FT * rUS) / (FT3 * FT3);
}

/**
 * Chezy–Manning resistance r (s²/m⁵), with h = r Q|Q|.
 * EPANET: R = (4 n / (1.49 π D²))² (D/4)^-1.333 L in feet.
 *
 * @param length pipe length, m
 * @param diameter inside diameter, m
 * @param n Manning coefficient, s/m^(1/3)
 */
export function chezyManningResistance(length: number, diameter: number, n: number): number {
  const d = diameter / FT;
  const a = (4 * n) / (1.49 * Math.PI * d * d);
  const rUS = a * a * exact.pow(d / 4, -1.333) * (length / FT);
  return (FT * rUS) / (FT3 * FT3);
}

/**
 * Minor-loss resistance m (s²/m⁵) of a fitting with loss coefficient K in a pipe of diameter
 * D, with h = m Q|Q| = K v²/(2g). EPANET: Km = 0.02517 K / D⁴ in feet (0.02517 = 8/(32.2 π²)).
 *
 * @param k minor-loss coefficient K
 * @param diameter inside diameter, m
 */
export function minorLossResistance(k: number, diameter: number): number {
  const d = diameter / FT;
  const mUS = (0.02517 * k) / (d * d) / (d * d);
  return (FT * mUS) / (FT3 * FT3);
}

// --- The friction factor ------------------------------------------------------------------

/**
 * EPANET's Reynolds number for a flow Q (m³/s, either sign) in a pipe of diameter D with
 * kinematic viscosity ν: 4|Q|/(π ν D), with EPANET's flow conversion.
 */
export function pipeReynolds(flow: number, diameter: number, viscosity: number): number {
  return (4 * Math.abs(flow) * RE_SCALE) / (Math.PI * viscosity * diameter);
}

/** f = 64/Re: Hagen–Poiseuille, laminar flow. */
export function laminarFrictionFactor(re: number): number {
  return 64 / re;
}

/** df/dRe of 64/Re. */
export function laminarFrictionFactorSlope(re: number): number {
  return -64 / (re * re);
}

/** Swamee–Jain: f = 0.25 / log₁₀²(ε/(3.7 D) + 5.74/Re^0.9), as EPANET evaluates it. */
export function swameeJainFrictionFactor(re: number, relativeRoughness: number): number {
  const y1 = 5.74 / exact.pow(re, 0.9);
  const y3 = A9 * exact.log(relativeRoughness / 3.7 + y1);
  return 1 / (y3 * y3);
}

/** df/dRe of Swamee–Jain: 1.8 f y₁ A₉ / (y₂ y₃ Re), EPANET's `dfdq` per unit Re. */
export function swameeJainFrictionFactorSlope(re: number, relativeRoughness: number): number {
  const y1 = 5.74 / exact.pow(re, 0.9);
  const y2 = relativeRoughness / 3.7 + y1;
  const y3 = A9 * exact.log(y2);
  const f = 1 / (y3 * y3);
  return (1.8 * f * y1 * A9) / y2 / y3 / re;
}

/**
 * Dunlop's cubic (or its slope df/dRe) in r = Re/2000. fa is Swamee–Jain at Re = 4000 and fb
 * the slope term the cubic matches there (EPANET's `frictionFactor`, transition branch).
 */
function dunlop(re: number, relativeRoughness: number, slope: boolean): number {
  const y2 = relativeRoughness / 3.7 + AB;
  const y3 = A9 * exact.log(y2);
  const fa = 1 / (y3 * y3);
  const fb = (2 + AC / (y2 * y3)) * fa;
  const r = re / LAMINAR_REYNOLDS;
  const x2 = 0.128 - 17 * fa + 2.5 * fb;
  const x3 = -0.128 + 13 * fa - (fb + fb);
  const x4 = 0.032 - 3 * fa + 0.5 * fb;
  if (slope) return (x2 + r * (2 * x3 + r * 3 * x4)) / LAMINAR_REYNOLDS;
  const x1 = 7 * fa - fb;
  return x1 + r * (x2 + r * (x3 + r * x4));
}

/**
 * E. Dunlop's cubic in r = Re/2000, EPANET's friction factor for 2000 < Re < 4000, at any Re.
 * Its coefficients make it equal 64/Re in value and slope at Re = 2000, and Swamee–Jain in
 * value and slope at Re = 4000.
 */
export function dunlopFrictionFactor(re: number, relativeRoughness: number): number {
  return dunlop(re, relativeRoughness, false);
}

/** df/dRe of Dunlop's cubic. */
export function dunlopFrictionFactorSlope(re: number, relativeRoughness: number): number {
  return dunlop(re, relativeRoughness, true);
}

/**
 * The Darcy friction factor as EPANET computes it: 64/Re up to Re = 2000, Dunlop's cubic
 * between, Swamee–Jain from Re = 4000.
 *
 * @param re Reynolds number, positive
 * @param relativeRoughness ε/D
 */
export function frictionFactor(re: number, relativeRoughness: number): number {
  if (re <= LAMINAR_REYNOLDS) return laminarFrictionFactor(re);
  if (re >= TURBULENT_REYNOLDS) return swameeJainFrictionFactor(re, relativeRoughness);
  return dunlopFrictionFactor(re, relativeRoughness);
}

/** df/dRe of `frictionFactor`, branch by branch. */
export function frictionFactorSlope(re: number, relativeRoughness: number): number {
  if (re <= LAMINAR_REYNOLDS) return laminarFrictionFactorSlope(re);
  if (re >= TURBULENT_REYNOLDS) return swameeJainFrictionFactorSlope(re, relativeRoughness);
  return dunlopFrictionFactorSlope(re, relativeRoughness);
}

// --- Head loss and its gradient: every iteration ----------------------------------------

/**
 * Head loss of a power law, h = r Q|Q|^(e−1): Hazen–Williams (e = 1.852), Chezy–Manning and
 * minor losses (e = 2).
 */
export function powerLawHeadLoss(flow: number, resistance: number, exponent: number): number {
  return resistance * flow * exact.pow(Math.abs(flow), exponent - 1);
}

/** dh/dQ of a power law: e r |Q|^(e−1). Zero at Q = 0 for e > 1. */
export function powerLawHeadLossGradient(
  flow: number,
  resistance: number,
  exponent: number,
): number {
  return exponent * resistance * exact.pow(Math.abs(flow), exponent - 1);
}

/**
 * Darcy–Weisbach head loss h = f r Q|Q|, with EPANET's friction factor. In laminar flow it is
 * linear in Q, h = 16π ν D r Q (with EPANET's flow conversion), so Q = 0 gives 0, not 0/0.
 *
 * @param flow Q, m³/s, either sign
 * @param resistance from `darcyWeisbachResistance`
 * @param diameter D, m
 * @param roughness ε, m
 * @param viscosity ν, m²/s
 */
export function darcyWeisbachHeadLoss(
  flow: number,
  resistance: number,
  diameter: number,
  roughness: number,
  viscosity: number,
): number {
  const re = pipeReynolds(flow, diameter, viscosity);
  if (re <= LAMINAR_REYNOLDS)
    return ((16 * Math.PI * viscosity * diameter) / RE_SCALE) * resistance * flow;
  return frictionFactor(re, roughness / diameter) * resistance * flow * Math.abs(flow);
}

/** dh/dQ of `darcyWeisbachHeadLoss`: 2 f r |Q| + (df/dQ) r Q², as EPANET's `DWpipecoeff`. */
export function darcyWeisbachHeadLossGradient(
  flow: number,
  resistance: number,
  diameter: number,
  roughness: number,
  viscosity: number,
): number {
  const re = pipeReynolds(flow, diameter, viscosity);
  if (re <= LAMINAR_REYNOLDS)
    return ((16 * Math.PI * viscosity * diameter) / RE_SCALE) * resistance;
  const e = roughness / diameter;
  const q = Math.abs(flow);
  const f = frictionFactor(re, e);
  const dfdq = (frictionFactorSlope(re, e) * re) / q;
  return 2 * f * resistance * q + dfdq * resistance * q * q;
}
