/**
 * Beam: one straight, uniform beam in bending (Euler–Bernoulli), under a point load and a uniform
 * load a host sets between steps,
 *
 *   ρA ∂²w/∂t² + c ∂⁵w/∂x⁴∂t + EI ∂⁴w/∂x⁴ = q + P δ(x − a),   c = β EI.
 *
 * It reports three things: the motion, the static deflection under the loads in effect, and the
 * natural frequencies with their mode shapes (docs/phase-6-plan.md, step 3).
 *
 * Space: cubic Hermite elements with the consistent mass matrix, two unknowns a node, the
 * deflection w and the slope θ. The engine keeps φ = θ·ℓ instead of θ, with ℓ an element's
 * length, so both unknowns are lengths and the element matrices are pure numbers:
 * K = (EI/ℓ³)·K̂ and M = (ρA ℓ)·M̂.
 *
 * Time: the average-acceleration Newmark method, with the loads held through each step. With ū
 * and v̄ the means of the values before and after a step,
 *
 *   u₁ − u₀ = h v̄,   M (v₁ − v₀) = h (f − K ū − β K v̄),
 *
 * so the mechanical energy ½ v·Mv + ½ u·Ku changes by exactly f·(u₁ − u₀) − h β v̄·Kv̄. Tallying
 * the two loads' work and the damping loss closes the energy ledger to rounding at any timestep.
 *
 * Only +, −, ×, ÷ and √ are used, here and in the kernel's eigensolver, so a run gives the same
 * bits on every host.
 */

import {
  type Diagnostic,
  type EngineV2,
  type ParamSchema,
  StateReader,
  envelopeDiagnostics,
  generalizedEigen,
  packState,
} from '@simengr/kernel';
import { MANIFEST } from './manifest.js';

/** How the beam is held, the values of the param `supports`. */
export const SUPPORTS = { cantilever: 0, simplySupported: 1, fixed: 2 } as const;

/** Natural frequencies and mode shapes reported, whatever the element count. */
export const MODES = 6;

export interface BeamParams extends Record<string, number> {
  /** Flexural rigidity EI, N·m². */
  EI: number;
  /** Mass per unit length ρA, kg/m. */
  rhoA: number;
  /** Length, m. */
  L: number;
  /** One of `SUPPORTS`. */
  supports: number;
  /** Number of equal elements. */
  elements: number;
  /** Damping ratio of the first mode; a mode's ratio grows in proportion to its frequency. */
  dampingRatio: number;
  /** Where the point load acts, as a fraction of the length from the left end. */
  loadPosition: number;
  /** Point load, N, positive in the direction of positive deflection. */
  pointLoad: number;
  /** Uniform load, N/m, positive in the same direction. */
  uniformLoad: number;
  /** Point load that has bent the beam before the run starts and is let go at t = 0, N. */
  preload: number;
  /** Timesteps per period of the first mode. */
  stepsPerPeriod: number;
}

/** Live inputs: the two loads, held through each step. */
export interface BeamInputs extends Record<string, number> {
  pointLoad: number;
  uniformLoad: number;
}

export interface BeamState {
  t: number;
  /** The loads in effect, N and N/m. */
  P: number;
  q: number;
  /** The damping's β: the damping matrix is β K, s. */
  beta: number;
  /** Mechanical energy at the start, J. */
  E0: number;
  /** Work done by each load since the start, J. */
  pointWork: number;
  uniformWork: number;
  /** Energy dissipated since the start, J. */
  dissipated: number;
  /** E₀ plus the size of every transfer since the start, J: the ledger's scale. */
  turnover: number;
  /** The coefficient of K̂ in the factored step matrix; NaN before the first step. */
  factored: number;
  readonly n: number;
  /** Element length, m. */
  readonly l: number;
  /** The stiffness and mass scales EI/ℓ³ (N/m) and ρA ℓ (kg). */
  readonly ks: number;
  readonly ms: number;
  /** 1 where an unknown is held at zero by a support. */
  readonly held: Uint8Array;
  /** Unknowns, two a node: w and θ·ℓ, m; and their rates, m/s. */
  readonly u: Float64Array;
  readonly v: Float64Array;
  /** Nodal shares of a unit point load, and of a unit of q ℓ. */
  readonly pointShare: Float64Array;
  readonly uniformShare: Float64Array;
  /** Static unknowns under pointShare and uniformShare, in units of 1/ks. */
  readonly pointStatic: Float64Array;
  readonly uniformStatic: Float64Array;
  /** Cholesky factors, in band form: of K̂, and of M̂ + g K̂ for the step. */
  readonly stiffness: Float64Array;
  readonly stepMatrix: Float64Array;
  /** Scratch for `step`. */
  readonly rhs: Float64Array;
  readonly mean: Float64Array;
  /** What `results` returns. */
  readonly out: {
    readonly positions: Float64Array;
    readonly deflections: Float64Array;
    readonly slopes: Float64Array;
    readonly velocities: Float64Array;
    readonly staticDeflections: Float64Array;
    readonly frequencies: Float64Array;
    readonly modeShapes: Float64Array;
  };
}

export interface BeamObservables extends Record<string, number> {
  t: number;
  /** Deflection and velocity at the point load's position, m and m/s. */
  deflection: number;
  velocity: number;
  /** Where that point would rest under the loads in effect, m. */
  staticDeflection: number;
  /** The largest deflection at any node, in size, m. */
  maxDeflection: number;
  /** The first natural frequency of the finite element model, rad/s. */
  omega1: number;
  /** Mechanical energy and its two parts, J. */
  E: number;
  kinetic: number;
  strain: number;
  E0: number;
  pointWork: number;
  uniformWork: number;
  dissipated: number;
  turnover: number;
  /** The energy ledger's residual, E − E0 − pointWork − uniformWork + dissipated, J. */
  balance: number;
}

export const params: ParamSchema<BeamParams> = {
  EI: { key: 'EI', quantity: 'EI', min: 0.1, max: 1e8, default: 875, scale: 'log' },
  rhoA: { key: 'rhoA', quantity: 'rhoA', min: 0.01, max: 1e4, default: 3.925, scale: 'log' },
  L: {
    key: 'L',
    quantity: 'L',
    min: 0.1,
    max: 50,
    default: 1,
    scale: 'log',
    label: 'Length',
    unit: 'm',
  },
  supports: {
    key: 'supports',
    min: 0,
    max: 2,
    default: SUPPORTS.cantilever,
    label: 'Supports',
    options: [
      { value: SUPPORTS.cantilever, label: 'Cantilever: fixed at the left end' },
      { value: SUPPORTS.simplySupported, label: 'Simply supported at both ends' },
      { value: SUPPORTS.fixed, label: 'Fixed at both ends' },
    ],
  },
  elements: {
    key: 'elements',
    quantity: 'num',
    min: 8,
    max: 32,
    default: 16,
    integer: true,
    label: 'Elements',
  },
  dampingRatio: {
    key: 'dampingRatio',
    quantity: 'ratio',
    min: 0,
    max: 0.1,
    default: 0.01,
    step: 0.001,
    label: 'Damping ratio of the first mode',
    symbol: '\\zeta_1',
  },
  loadPosition: {
    key: 'loadPosition',
    quantity: 'ratio',
    min: 0,
    max: 1,
    default: 1,
    step: 0.01,
    label: 'Point load position, from the left end over the length',
    symbol: 'a/L',
  },
  pointLoad: {
    key: 'pointLoad',
    quantity: 'F',
    min: -1000,
    max: 1000,
    default: 0,
    step: 1,
    label: 'Point load',
    symbol: 'P',
    unit: 'N',
  },
  uniformLoad: {
    key: 'uniformLoad',
    quantity: 'qload',
    min: -1000,
    max: 1000,
    default: 0,
    step: 1,
    label: 'Uniform load',
  },
  preload: {
    key: 'preload',
    quantity: 'F',
    min: -1000,
    max: 1000,
    default: 0,
    step: 1,
    label: 'Load let go at the start',
    symbol: 'P_0',
    unit: 'N',
  },
  stepsPerPeriod: {
    key: 'stepsPerPeriod',
    quantity: 'num',
    min: 50,
    max: 10_000,
    default: 200,
    integer: true,
    scale: 'log',
    label: 'Steps per period of the first mode',
  },
};

/** (β₁L)² for each kind of support: the first root of its frequency equation, squared. */
const FIRST_ROOT_SQUARED = [3.5160152685001025, 9.869604401089358, 22.373285448061154] as const;

/**
 * The exact first natural frequency of the continuous beam, (β₁L)² √(EI/ρA)/L², rad/s. The
 * timestep and the damping are set from it rather than from the finite element model's, which is
 * higher by up to 9 parts in 100,000 at 8 elements.
 */
export function firstFrequency(p: Readonly<BeamParams>): number {
  return (FIRST_ROOT_SQUARED[p.supports]! * Math.sqrt(p.EI / p.rhoA)) / (p.L * p.L);
}

// ---- Finite elements ---------------------------------------------------------------------------

/** The element matrices K̂ and 420·M̂ over (w₁, φ₁, w₂, φ₂), row by row. */
const K_HAT = [12, 6, -12, 6, 6, 4, -6, 2, -12, -6, 12, -6, 6, 2, -6, 4] as const;
const M_HAT_420 = [156, 22, 54, -13, 22, 4, 13, -3, 54, 13, 156, -22, -13, -3, -22, 4] as const;

/** Elements to the left of the diagonal in a row of the assembled matrices. */
const BAND = 3;
const WIDTH = BAND + 1;

/** Which unknowns the supports hold at zero. */
function heldUnknowns(supports: number, n: number): Uint8Array {
  const held = new Uint8Array(2 * (n + 1));
  held[0] = 1;
  if (supports !== SUPPORTS.simplySupported) held[1] = 1;
  if (supports !== SUPPORTS.cantilever) held[2 * n] = 1;
  if (supports === SUPPORTS.fixed) held[2 * n + 1] = 1;
  return held;
}

/**
 * Assembles a M̂ + g K̂ and factors it as C·Cᵀ in place: element (i, i − d) of C is
 * `band[4i + d]`. A held unknown's row and column are those of the identity. The matrix is
 * positive definite for a ≥ 0, g > 0 and any of the supports, so no pivot can fail.
 */
function factorBand(band: Float64Array, a: number, g: number, held: Uint8Array): void {
  const size = held.length;
  band.fill(0);
  for (let e = 0; 2 * e + 2 < size; e++)
    for (let r = 0; r < 4; r++)
      for (let c = 0; c <= r; c++)
        band[WIDTH * (2 * e + r) + r - c]! +=
          (a / 420) * M_HAT_420[4 * r + c]! + g * K_HAT[4 * r + c]!;
  for (let i = 0; i < size; i++) {
    for (let d = 0; d <= BAND && d <= i; d++)
      if (held[i]! + held[i - d]! > 0) band[WIDTH * i + d] = d === 0 ? 1 : 0;
    for (let d = Math.min(BAND, i); d >= 0; d--) {
      const j = i - d;
      let s = band[WIDTH * i + d]!;
      for (let k = d + 1; k <= BAND && k <= i; k++)
        s -= band[WIDTH * i + k]! * band[WIDTH * j + k - d]!;
      band[WIDTH * i + d] = d === 0 ? Math.sqrt(s) : s / band[WIDTH * j]!;
    }
  }
}

/** Solves C·Cᵀ x = b in place, for a factor from `factorBand`. */
function solveBand(band: Float64Array, b: Float64Array): void {
  const size = b.length;
  for (let i = 0; i < size; i++) {
    let s = b[i]!;
    for (let d = 1; d <= BAND && d <= i; d++) s -= band[WIDTH * i + d]! * b[i - d]!;
    b[i] = s / band[WIDTH * i]!;
  }
  for (let i = size - 1; i >= 0; i--) {
    let s = b[i]!;
    for (let d = 1; d <= BAND && i + d < size; d++) s -= band[WIDTH * (i + d) + d]! * b[i + d]!;
    b[i] = s / band[WIDTH * i]!;
  }
}

/**
 * x·K̂x, twice the strain energy in units of ks. Written in each element's bending, φ less the
 * chord's rise, so a large deflection with little bending loses no digits.
 */
function bending(x: Float64Array): number {
  let sum = 0;
  for (let i = 0; i + 2 < x.length; i += 2) {
    const rise = x[i + 2]! - x[i]!;
    const a = x[i + 1]! - rise;
    const b = x[i + 3]! - rise;
    sum += a * a + a * b + b * b;
  }
  return 4 * sum;
}

/** v·M̂v, twice the kinetic energy in units of ms. */
function inertia(v: Float64Array): number {
  let sum = 0;
  for (let i = 0; i + 2 < v.length; i += 2) {
    const w1 = v[i]!;
    const f1 = v[i + 1]!;
    const w2 = v[i + 2]!;
    const f2 = v[i + 3]!;
    sum +=
      156 * (w1 * w1 + w2 * w2) +
      4 * (f1 * f1 + f2 * f2) +
      108 * w1 * w2 -
      6 * f1 * f2 +
      44 * (w1 * f1 - w2 * f2) +
      26 * (w2 * f1 - w1 * f2);
  }
  return sum / 420;
}

function dot(a: Float64Array, b: Float64Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
}

/**
 * The nodal shares of a unit point load at the fraction `position` of the length: the element's
 * shape functions there. They also read the deflection at that point off the unknowns.
 */
function sharePoint(share: Float64Array, position: number, n: number): void {
  const at = position * n;
  const e = Math.min(n - 1, Math.floor(at));
  const z = at - e;
  share.fill(0);
  share[2 * e] = 1 - z * z * (3 - 2 * z);
  share[2 * e + 1] = z * (1 - z) * (1 - z);
  share[2 * e + 2] = z * z * (3 - 2 * z);
  share[2 * e + 3] = z * z * (z - 1);
}

/** Static unknowns under `share`, in units of 1/ks. */
function solveStatic(out: Float64Array, share: Float64Array, s: BeamState): void {
  for (let i = 0; i < out.length; i++) out[i] = s.held[i] ? 0 : share[i]!;
  solveBand(s.stiffness, out);
}

/** The lowest `MODES` natural frequencies, rad/s, and mode shapes, largest nodal deflection 1. */
function findModes(s: BeamState): void {
  const free: number[] = [];
  for (let i = 0; i < s.held.length; i++) if (!s.held[i]) free.push(i);
  const m = free.length;
  const at = new Int32Array(s.held.length).fill(-1);
  free.forEach((i, k) => (at[i] = k));
  const K = new Float64Array(m * m);
  const M = new Float64Array(m * m);
  for (let e = 0; e < s.n; e++)
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 4; c++) {
        const i = at[2 * e + r]!;
        const j = at[2 * e + c]!;
        if (i < 0 || j < 0) continue;
        K[m * i + j]! += K_HAT[4 * r + c]!;
        M[m * i + j]! += M_HAT_420[4 * r + c]! / 420;
      }
  const modes = generalizedEigen(K, M, m);
  const nodes = s.n + 1;
  for (let k = 0; k < MODES; k++) {
    s.out.frequencies[k] = Math.sqrt((modes.values[k]! * s.ks) / s.ms);
    let largest = 0;
    for (let i = 0; i < nodes; i++)
      if (at[2 * i]! >= 0)
        largest = Math.max(largest, Math.abs(modes.vectors[k * m + at[2 * i]!]!));
    for (let i = 0; i < nodes; i++)
      s.out.modeShapes[k * nodes + i] =
        at[2 * i]! < 0 ? 0 : modes.vectors[k * m + at[2 * i]!]! / largest;
  }
}

// ---- State -------------------------------------------------------------------------------------

/** Damping proportional to stiffness, giving the first mode the ratio asked for: β = 2ζ₁/ω₁. */
function dampingTime(p: Readonly<BeamParams>): number {
  return (2 * p.dampingRatio) / firstFrequency(p);
}

/** Everything that follows from the params, with the beam straight and at rest at t = 0. */
function build(p: Readonly<BeamParams>): BeamState {
  const n = p.elements;
  const nodes = n + 1;
  const l = p.L / n;
  const s: BeamState = {
    t: 0,
    P: p.pointLoad,
    q: p.uniformLoad,
    beta: dampingTime(p),
    E0: 0,
    pointWork: 0,
    uniformWork: 0,
    dissipated: 0,
    turnover: 0,
    factored: NaN,
    n,
    l,
    ks: p.EI / (l * l * l),
    ms: p.rhoA * l,
    held: heldUnknowns(p.supports, n),
    u: new Float64Array(2 * nodes),
    v: new Float64Array(2 * nodes),
    pointShare: new Float64Array(2 * nodes),
    uniformShare: new Float64Array(2 * nodes),
    pointStatic: new Float64Array(2 * nodes),
    uniformStatic: new Float64Array(2 * nodes),
    stiffness: new Float64Array(WIDTH * 2 * nodes),
    stepMatrix: new Float64Array(WIDTH * 2 * nodes),
    rhs: new Float64Array(2 * nodes),
    mean: new Float64Array(2 * nodes),
    out: {
      positions: Float64Array.from({ length: nodes }, (_, i) => (p.L * i) / n),
      deflections: new Float64Array(nodes),
      slopes: new Float64Array(nodes),
      velocities: new Float64Array(nodes),
      staticDeflections: new Float64Array(nodes),
      frequencies: new Float64Array(MODES),
      modeShapes: new Float64Array(MODES * nodes),
    },
  };
  // A uniform load's shares: half of each element's load at each end, and end moments q ℓ²/12
  // that cancel at the nodes between two elements.
  for (let i = 0; i < nodes; i++) s.uniformShare[2 * i] = i === 0 || i === n ? 0.5 : 1;
  s.uniformShare[1] = 1 / 12;
  s.uniformShare[2 * n + 1] = -1 / 12;
  factorBand(s.stiffness, 0, 1, s.held);
  solveStatic(s.uniformStatic, s.uniformShare, s);
  sharePoint(s.pointShare, p.loadPosition, n);
  solveStatic(s.pointStatic, s.pointShare, s);
  findModes(s);
  return s;
}

function mechanicalEnergy(s: BeamState): number {
  return 0.5 * s.ms * inertia(s.v) + 0.5 * s.ks * bending(s.u);
}

function residual(s: BeamState): number {
  return mechanicalEnergy(s) - s.E0 - s.pointWork - s.uniformWork + s.dissipated;
}

/** The static unknown i under the loads in effect, m. */
function staticUnknown(s: BeamState, i: number): number {
  return (s.P * s.pointStatic[i]! + s.q * s.l * s.uniformStatic[i]!) / s.ks;
}

function staticAtLoad(s: BeamState): number {
  let w = 0;
  for (let i = 0; i < s.pointShare.length; i++) w += s.pointShare[i]! * staticUnknown(s, i);
  return w;
}

function largestDeflection(s: BeamState): number {
  let w = 0;
  for (let i = 0; i < s.u.length; i += 2) w = Math.max(w, Math.abs(s.u[i]!));
  return w;
}

/**
 * The deflection, over the length, past which `diagnostics` reports `large-deflection`: the
 * linear theory's own error is then near 1 % for a cantilever with a load at its tip (MODEL.md,
 * Assumptions).
 */
export const DEFLECTION_LIMIT = 0.1;

/**
 * The slope past which `diagnostics` reports `large-slope`. The linear theory takes the curvature
 * as w″ where it is w″/(1 + w′²)^(3/2), so it is then 3.4 % too large at that place. A short wave
 * reaches this slope while its deflection is still small.
 */
export const SLOPE_LIMIT = 0.15;

/**
 * The largest deflection and slope, in size, of the cubic field through the unknowns: anywhere
 * along the beam, not only at the nodes. In an element, with z from 0 to 1 along it,
 *
 *   w = w₁ + φ₁ z + ½ b z² + ⅓ c z³   and   ℓ dw/dx = φ₁ + b z + c z²,
 *
 * so the slope is largest at an end or where b + 2cz = 0, and the deflection at an end or where
 * the slope is zero.
 */
export function fieldExtremes(
  u: Float64Array,
  l: number,
): { readonly deflection: number; readonly slope: number } {
  let deflection = Math.abs(u[0]!);
  let turn = Math.abs(u[1]!); // the slope times ℓ
  for (let i = 0; i + 2 < u.length; i += 2) {
    const w = u[i]!;
    const f = u[i + 1]!;
    const rise = u[i + 2]! - w;
    const b = 6 * rise - 4 * f - 2 * u[i + 3]!;
    const c = 3 * (f + u[i + 3]!) - 6 * rise;
    deflection = Math.max(deflection, Math.abs(u[i + 2]!));
    turn = Math.max(turn, Math.abs(u[i + 3]!));
    // Where the division has no answer the test 0 < z < 1 fails, as it should.
    const steepest = -b / (2 * c);
    if (steepest > 0 && steepest < 1)
      turn = Math.max(turn, Math.abs(f + steepest * (b + steepest * c)));
    const d = b * b - 4 * c * f;
    if (d < 0) continue;
    const q = -0.5 * (b + (b < 0 ? -1 : 1) * Math.sqrt(d));
    for (let k = 0; k < 2; k++) {
      const z = k === 0 ? q / c : f / q;
      if (z > 0 && z < 1)
        deflection = Math.max(deflection, Math.abs(w + z * (f + z * (b / 2 + (z * c) / 3))));
    }
  }
  return { deflection, slope: turn / l };
}

/**
 * What a host should know: outside the envelope, bent too far or too steeply for the theory, a
 * ledger open. All are advice: no warning is not evidence that the theory fits a real beam.
 */
export function beamDiagnostics(s: BeamState, p: BeamParams): Diagnostic[] {
  const out = envelopeDiagnostics(MANIFEST, p, { pointLoad: s.P, uniformLoad: s.q });
  const now = fieldExtremes(s.u, s.l);
  const rest = fieldExtremes(
    s.u.map((_, i) => staticUnknown(s, i)),
    s.l,
  );
  const deflection = Math.max(now.deflection, rest.deflection);
  const slope = Math.max(now.slope, rest.slope);
  const length = s.l * s.n;
  const which = (a: number, b: number) => (a >= b ? 'bends' : 'would rest');
  if (deflection > DEFLECTION_LIMIT * length)
    out.push({
      code: 'large-deflection',
      severity: 'warning',
      key: 'maxDeflection',
      message: `the beam ${which(now.deflection, rest.deflection)} ${deflection.toPrecision(3)} m from straight, more than ${DEFLECTION_LIMIT} of its length: the linear theory does not hold`,
    });
  if (slope > SLOPE_LIMIT)
    out.push({
      code: 'large-slope',
      severity: 'warning',
      message: `the beam ${which(now.slope, rest.slope)} at a slope of ${slope.toPrecision(3)} somewhere along it, more than ${SLOPE_LIMIT}: the linear theory does not hold there`,
    });
  const ledger = MANIFEST.ledgers![0]!;
  const r = residual(s);
  const bound = ledger.tolerance.bound * s.turnover;
  if (Math.abs(r) > bound)
    out.push({
      code: 'ledger-drift',
      severity: 'warning',
      key: ledger.residual,
      message: `the energy ledger is open by ${Math.abs(r).toPrecision(3)} J, past its bound of ${bound.toPrecision(3)} J`,
    });
  return out;
}

/** The layout `save` writes. Give a changed layout a new number, so old data is refused. */
const SAVE_LAYOUT = 1;

export const beam: EngineV2<BeamParams, BeamInputs, BeamState, BeamObservables> = {
  id: 'beam',
  title: 'Beam',
  params,
  manifest: MANIFEST,
  cumulative: ['pointWork', 'uniformWork', 'dissipated', 'turnover'],

  init(p) {
    const s = build(p);
    for (let i = 0; i < s.u.length; i++) s.u[i] = (p.preload * s.pointStatic[i]!) / s.ks;
    s.E0 = mechanicalEnergy(s);
    s.turnover = s.E0;
    return s;
  },

  timestep(p) {
    return (2 * Math.PI) / (firstFrequency(p) * p.stepsPerPeriod);
  },

  step(s, _p, dt) {
    const { u, v, rhs, mean, held } = s;
    const size = u.length;
    const rate = s.ks / s.ms;
    // The step's equations, for the half change δ = v̄ − v₀, divided by ms:
    //   (M̂ + g K̂) δ = (h/2) (f/ms − rate K̂ (u₀ + (β + h/2) v₀)),   g = (h/2)(β + h/2) rate.
    // Solving for the change rather than for v₁ leaves a beam at rest exactly at rest.
    const lag = s.beta + 0.5 * dt;
    const g = 0.5 * dt * lag * rate;
    if (g !== s.factored) {
      factorBand(s.stepMatrix, 1, g, held);
      s.factored = g;
    }
    const half = (0.5 * dt) / s.ms;
    const point = half * s.P;
    const uniform = half * s.q * s.l;
    for (let i = 0; i < size; i++) rhs[i] = point * s.pointShare[i]! + uniform * s.uniformShare[i]!;
    const pull = 0.5 * dt * rate;
    for (let i = 0; i + 2 < size; i += 2) {
      const w1 = u[i]! + lag * v[i]!;
      const w2 = u[i + 2]! + lag * v[i + 2]!;
      const a = u[i + 1]! + lag * v[i + 1]! - (w2 - w1);
      const b = u[i + 3]! + lag * v[i + 3]! - (w2 - w1);
      const m1 = pull * 2 * (2 * a + b);
      const m2 = pull * 2 * (a + 2 * b);
      rhs[i]! -= m1 + m2;
      rhs[i + 1]! -= m1;
      rhs[i + 2]! += m1 + m2;
      rhs[i + 3]! -= m2;
    }
    for (let i = 0; i < size; i++) if (held[i]) rhs[i] = 0;
    solveBand(s.stepMatrix, rhs);

    let byPoint = 0;
    let byUniform = 0;
    for (let i = 0; i < size; i++) {
      const m = v[i]! + rhs[i]!;
      mean[i] = m;
      byPoint += s.pointShare[i]! * m;
      byUniform += s.uniformShare[i]! * m;
      u[i]! += dt * m;
      v[i] = m + rhs[i]!;
    }
    const pointWork = s.P * dt * byPoint;
    const uniformWork = s.q * s.l * dt * byUniform;
    const loss = dt * s.beta * s.ks * bending(mean);
    s.pointWork += pointWork;
    s.uniformWork += uniformWork;
    s.dissipated += loss;
    s.turnover += Math.abs(pointWork) + Math.abs(uniformWork) + loss;
    s.t += dt;
  },

  observe(s) {
    const kinetic = 0.5 * s.ms * inertia(s.v);
    const strain = 0.5 * s.ks * bending(s.u);
    return {
      t: s.t,
      deflection: dot(s.pointShare, s.u),
      velocity: dot(s.pointShare, s.v),
      staticDeflection: staticAtLoad(s),
      maxDeflection: largestDeflection(s),
      omega1: s.out.frequencies[0]!,
      E: kinetic + strain,
      kinetic,
      strain,
      E0: s.E0,
      pointWork: s.pointWork,
      uniformWork: s.uniformWork,
      dissipated: s.dissipated,
      turnover: s.turnover,
      balance: residual(s),
    };
  },

  results(s) {
    const { deflections, slopes, velocities, staticDeflections } = s.out;
    for (let i = 0; i < deflections.length; i++) {
      deflections[i] = s.u[2 * i]!;
      slopes[i] = s.u[2 * i + 1]! / s.l;
      velocities[i] = s.v[2 * i]!;
      staticDeflections[i] = staticUnknown(s, 2 * i);
    }
    return s.out;
  },

  reconfigure(s, prev, next) {
    // The beam itself, its supports, its elements and how it starts define the run.
    for (const k of ['EI', 'rhoA', 'L', 'supports', 'elements', 'preload'] as const)
      if (prev[k] !== next[k]) return false;
    // The loads, where the point load acts, the damping and the step count change in place, and
    // the ledger holds through the change: none of them alters the energy the beam has.
    if (prev.loadPosition !== next.loadPosition) {
      sharePoint(s.pointShare, next.loadPosition, s.n);
      solveStatic(s.pointStatic, s.pointShare, s);
    }
    s.P = next.pointLoad;
    s.q = next.uniformLoad;
    s.beta = dampingTime(next);
    return true;
  },

  applyInputs(s, inputs) {
    s.P = inputs.pointLoad;
    s.q = inputs.uniformLoad;
  },

  snapshot(s) {
    const nodes = s.n + 1;
    const fields = 4 + MODES;
    const buf = new Float32Array(6 + MODES + nodes * fields);
    buf[0] = s.t;
    buf[1] = nodes;
    buf[2] = s.P;
    buf[3] = s.q;
    buf[4] = dot(s.pointShare, s.u);
    buf[5] = staticAtLoad(s);
    buf.set(s.out.frequencies, 6);
    for (let i = 0; i < nodes; i++) {
      const o = 6 + MODES + i * fields;
      buf[o] = s.out.positions[i]!;
      buf[o + 1] = s.u[2 * i]!;
      buf[o + 2] = s.v[2 * i]!;
      buf[o + 3] = staticUnknown(s, 2 * i);
      for (let k = 0; k < MODES; k++) buf[o + 4 + k] = s.out.modeShapes[k * nodes + i]!;
    }
    return buf;
  },

  diagnostics: beamDiagnostics,

  // Restorable state (P4-D3): what the params do not give. The matrices, their factors, the
  // static solutions and the modes are worked out again.
  save(s) {
    return packState(SAVE_LAYOUT, [
      s.t,
      s.P,
      s.q,
      s.E0,
      s.pointWork,
      s.uniformWork,
      s.dissipated,
      s.turnover,
      s.u,
      s.v,
    ]);
  },

  restore(data, p) {
    const r = new StateReader(data, SAVE_LAYOUT, 'beam');
    const s = build(p);
    s.t = r.number();
    s.P = r.number();
    s.q = r.number();
    s.E0 = r.number();
    s.pointWork = r.number();
    s.uniformWork = r.number();
    s.dissipated = r.number();
    s.turnover = r.number();
    r.into(s.u);
    r.into(s.v);
    r.end();
    return s;
  },
};
