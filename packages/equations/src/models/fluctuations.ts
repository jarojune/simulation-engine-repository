/**
 * Fluctuations and fluctuation theorems (curriculum 6.2).
 *
 * A colloidal bead in an optical trap, U(x) = ½k(x − c)², moves by overdamped Langevin
 * dynamics with friction γ at temperature T. An experimenter changes the trap — its
 * stiffness k or its centre c — along a protocol λ(t) and measures the work
 * W = ∫ ∂U/∂λ dλ done on the bead. For a small system W fluctuates from run to run:
 *
 * - the second law holds on average, ⟨W⟩ ≥ ΔF, but single runs can have W < ΔF;
 * - Jarzynski: ⟨e^{−W/kT}⟩ = e^{−ΔF/kT} exactly, however fast the protocol;
 * - Crooks: P_F(W) / P_R(−W) = e^{(W − ΔF)/kT}, so the forward and reversed work histograms
 *   cross at W = ΔF.
 *
 * The protocol is applied in `steps` jumps; between jumps the bead relaxes for τ/steps in the
 * trap as it then is, using the exact Ornstein–Uhlenbeck update. Each relaxation satisfies
 * detailed balance, so both theorems hold exactly for the simulated process, with no
 * time-step bias; as steps → ∞ it becomes the continuous protocol. Units are reduced: any
 * consistent set (kT, γ, k, lengths) works.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import type { Rng } from '@simengr/kernel';
import { erf, exact } from '@simengr/kernel';

export type TrapProtocolKind = 'stiffness' | 'drag';

export interface TrapProtocol {
  /** 'stiffness': k goes from k0 to k1 with the centre fixed. 'drag': the centre moves by `distance` with k = k0. */
  kind: TrapProtocolKind;
  k0: number;
  k1: number;
  distance: number;
  /** Duration τ of the protocol. */
  duration: number;
}

export interface WorkOptions {
  kT?: number;
  gamma?: number;
  /** Jumps the protocol is applied in. */
  steps?: number;
  /** Number of independent runs. */
  runs?: number;
  /** Run the protocol backwards (from its end state, equilibrated). */
  reverse?: boolean;
  /** Keep this many trajectories (x at each step, n = steps + 1 points) for plotting. */
  keep?: number;
}

export interface WorkResult {
  works: Float64Array;
  /** Free-energy change of the protocol as run (negated when reversed). */
  deltaF: number;
  paths: Float64Array[];
}

/** Trap stiffness and centre at protocol fraction s ∈ [0, 1]. */
export function trapAt(p: TrapProtocol, s: number): { k: number; c: number } {
  return p.kind === 'stiffness'
    ? { k: p.k0 + (p.k1 - p.k0) * s, c: 0 }
    : { k: p.k0, c: p.distance * s };
}

/** ΔF of the forward protocol: (kT/2) ln(k1/k0) for a stiffness change, 0 for a drag. */
export function trapFreeEnergy(p: TrapProtocol, kT = 1): number {
  return p.kind === 'stiffness' ? 0.5 * kT * exact.log(p.k1 / p.k0) : 0;
}

/** Simulate `runs` independent applications of the protocol and return their works. */
export function trapWork(p: TrapProtocol, rng: Rng, options: WorkOptions = {}): WorkResult {
  const { kT = 1, gamma = 1, steps = 100, runs = 1000, reverse = false, keep = 0 } = options;
  const dt = p.duration / steps;
  const lam = (i: number) => trapAt(p, reverse ? 1 - i / steps : i / steps);
  // per-step relaxation factors for the trap after jump i
  const decay = new Float64Array(steps + 1);
  const noise = new Float64Array(steps + 1);
  const ks = new Float64Array(steps + 1);
  const cs = new Float64Array(steps + 1);
  for (let i = 0; i <= steps; i++) {
    const { k, c } = lam(i);
    ks[i] = k;
    cs[i] = c;
    const a = exact.exp((-k * dt) / gamma);
    decay[i] = a;
    noise[i] = Math.sqrt((kT / k) * (1 - a * a));
  }
  const works = new Float64Array(runs);
  const paths: Float64Array[] = [];
  for (let r = 0; r < runs; r++) {
    let x = cs[0]! + Math.sqrt(kT / ks[0]!) * rng.normal();
    const path = r < keep ? new Float64Array(steps + 1) : null;
    if (path) path[0] = x;
    let w = 0;
    for (let i = 1; i <= steps; i++) {
      // jump: work is the energy change at fixed position
      const d0 = x - cs[i - 1]!;
      const d1 = x - cs[i]!;
      w += 0.5 * (ks[i]! * d1 * d1 - ks[i - 1]! * d0 * d0);
      // relax for dt in the new trap (exact)
      x = cs[i]! + (x - cs[i]!) * decay[i]! + noise[i]! * rng.normal();
      if (path) path[i] = x;
    }
    works[r] = w;
    if (path) paths.push(path);
  }
  const dF = trapFreeEnergy(p, kT);
  return { works, deltaF: reverse ? -dF : dF, paths };
}

/** log(mean(exp(a_i))), computed without overflow. */
export function logMeanExp(a: ArrayLike<number>): number {
  let max = -Infinity;
  for (let i = 0; i < a.length; i++) max = Math.max(max, a[i]!);
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += exact.exp(a[i]! - max);
  return max + exact.log(sum / a.length);
}

/** Jarzynski's estimate of ΔF from sampled works: −kT ln⟨e^{−W/kT}⟩. */
export function jarzynskiEstimate(works: ArrayLike<number>, kT = 1): number {
  return -kT * logMeanExp(Array.from(works, (w) => -w / kT));
}

/** Mean and variance of sampled works. */
export function workStats(works: ArrayLike<number>): { mean: number; variance: number } {
  let m = 0;
  for (let i = 0; i < works.length; i++) m += works[i]!;
  m /= works.length;
  let v = 0;
  for (let i = 0; i < works.length; i++) v += (works[i]! - m) ** 2;
  return { mean: m, variance: v / (works.length - 1) };
}

/** Fraction of runs with W < ΔF: the "second-law violations" of a small system. */
export function violationFraction(works: ArrayLike<number>, deltaF: number): number {
  let c = 0;
  for (let i = 0; i < works.length; i++) if (works[i]! < deltaF) c++;
  return c / works.length;
}

/**
 * Exact mean work of the stepped drag protocol: each jump moves the centre by δ = d/steps and
 * the mean lag m of the bead behind the centre relaxes by a = e^{−k τ/(γ·steps)} in between.
 * W is linear in Gaussian positions, so it is Gaussian; Jarzynski with ΔF = 0 then fixes its
 * variance to 2kT⟨W⟩.
 */
export function dragWorkStats(
  p: TrapProtocol,
  { kT = 1, gamma = 1, steps = 100 }: Pick<WorkOptions, 'kT' | 'gamma' | 'steps'> = {},
): { mean: number; variance: number } {
  const k = p.k0;
  const delta = p.distance / steps;
  const a = exact.exp((-k * p.duration) / steps / gamma);
  let lag = 0; // ⟨x − c⟩ just before a jump
  let mean = 0;
  for (let i = 0; i < steps; i++) {
    // ½k[(x − c − δ)² − (x − c)²] averaged: ½k(δ² − 2δ·lag)
    mean += 0.5 * k * (delta * delta - 2 * delta * lag);
    lag = (lag - delta) * a;
  }
  return { mean, variance: 2 * kT * mean };
}

/**
 * Mean work of a trap dragged continuously at speed v = d/τ (Mazonka & Jarzynski 1999):
 * ⟨W⟩ = γv²τ − (γ²v²/k)(1 − e^{−kτ/γ}). Slow drags approach the viscous γv²τ.
 */
export function dragMeanWorkContinuous(
  k: number,
  gamma: number,
  distance: number,
  duration: number,
): number {
  const v = distance / duration;
  return (
    gamma * v * v * duration -
    ((gamma * gamma * v * v) / k) * (1 - exact.exp((-k * duration) / gamma))
  );
}

/** Probability that a Gaussian work distribution obeying Jarzynski falls below ΔF. */
export function gaussianViolationProbability(meanW: number, deltaF: number, kT = 1): number {
  const dissipated = meanW - deltaF;
  if (dissipated <= 0) return 0.5;
  // P(W < ΔF) = ½ erfc(⟨W_d⟩ / √(2σ²)) with σ² = 2kT⟨W_d⟩
  return 0.5 * (1 - erf(Math.sqrt(dissipated / (4 * kT))));
}

/**
 * Work density for an instantaneous stiffness change k0 → k1: W = ½(k1 − k0)x² with x
 * Gaussian of variance kT/k0, a scaled χ² with one degree of freedom.
 */
export function quenchWorkDensity(W: number, k0: number, k1: number, kT = 1): number {
  const scale = (0.5 * (k1 - k0) * kT) / k0; // W = scale·χ²₁
  const y = W / scale;
  if (!(y > 0)) return 0;
  return exact.exp(-y / 2) / Math.sqrt(2 * Math.PI * y) / Math.abs(scale);
}

/** Histogram of values on fixed bins: counts per unit width, normalised to unit area. */
export function density(
  values: ArrayLike<number>,
  lo: number,
  hi: number,
  bins: number,
): Float64Array {
  const out = new Float64Array(bins);
  const w = (hi - lo) / bins;
  for (let i = 0; i < values.length; i++) {
    const b = Math.floor((values[i]! - lo) / w);
    if (b >= 0 && b < bins) out[b] = out[b]! + 1;
  }
  for (let b = 0; b < bins; b++) out[b] = out[b]! / (values.length * w);
  return out;
}
