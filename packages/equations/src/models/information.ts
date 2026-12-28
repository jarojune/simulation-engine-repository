/**
 * Information and thermodynamics (curriculum 6.3).
 *
 * - Szilard's engine: one molecule in a box at temperature T. Slide in a partition at a
 *   fraction f of the width, look which side the molecule is on, and let that side expand
 *   isothermally to the whole box: W = kT ln(1/f) or kT ln(1/(1 − f)). On average
 *   ⟨W⟩ = kT·H(f) with H the Shannon entropy in nats, exactly what the look told you.
 * - Landauer's principle: erasing one bit — resetting a memory that may hold 0 or 1 to a
 *   known 0 — costs at least kT ln 2 of work, paid as heat into the surroundings. Erasing
 *   to a state that is right only with probability p costs at least kT(ln 2 − H(p)).
 *   This is what saves the second law from Maxwell's demon: its memory must be reset.
 * - A bit as a bead in a double well, U(x) = E_b(x⁴ − 2b·x²) − f·x with wells at ±1 and a
 *   barrier E_b when b = 1. The erasure protocol of Bérut et al. (Nature 483, 187, 2012):
 *   lower the barrier, tilt towards the right, raise the barrier, remove the tilt. Slow
 *   erasures approach the Landauer bound; fast ones cost more.
 *
 * Energies are in units of kT and lengths in units of the well separation / 2 (reduced).
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { exact } from '@simengr/kernel';
import { k_B } from '@simengr/kernel/constants';
import type { Rng } from '@simengr/kernel';

const kB = k_B.value;

/** Shannon entropy of a binary variable, in nats: −p ln p − (1 − p) ln(1 − p). */
export function binaryEntropy(p: number): number {
  const term = (q: number) => (q > 0 ? -q * exact.log(q) : 0);
  return term(p) + term(1 - p);
}

/** Shannon entropy of a binary variable, in bits. */
export function binaryEntropyBits(p: number): number {
  return binaryEntropy(p) / Math.LN2;
}

/** Minimum work to erase `bits` bits at temperature T (K): bits·k_B·T·ln 2, J. */
export function landauerBound(T: number, bits = 1): number {
  return bits * kB * T * Math.LN2;
}

/** Minimum erasure work, in kT, to reach the right state with probability p (p ≥ ½). */
export function partialErasureBound(p: number): number {
  return Math.LN2 - binaryEntropy(p);
}

/** Szilard engine: work, in kT, from finding the molecule on the left (fraction f) or right. */
export function szilardWork(f: number, side: 'left' | 'right'): number {
  return side === 'left' ? -exact.log(f) : -exact.log(1 - f);
}

/** Szilard engine: mean work per cycle, in kT, equal to the information gained (nats). */
export function szilardMeanWork(f: number): number {
  return binaryEntropy(f);
}

/** Run n Szilard cycles: the molecule is uniformly placed, so it is on the left with probability f. */
export function szilardCycles(
  f: number,
  n: number,
  rng: Rng,
): { works: Float64Array; left: number } {
  const works = new Float64Array(n);
  let left = 0;
  for (let i = 0; i < n; i++) {
    const isLeft = rng.next() < f;
    if (isLeft) left++;
    works[i] = szilardWork(f, isLeft ? 'left' : 'right');
  }
  return { works, left };
}

// --- Erasure in a double well ----------------------------------------------------------------

export interface ErasureOptions {
  /**
   * Barrier height E_b in kT (wells at ±1 when the barrier is fully up). Default 12: low
   * barriers let a slow protocol's bit hop back while the tilt is removed.
   */
  barrier?: number;
  /** Largest tilt force (energy per unit length, in kT). The wells then differ by 2·tilt. */
  tilt?: number;
  /** Total protocol time, in units of γ/(kT) (lengths reduced). Each of four stages takes a quarter. */
  duration: number;
  /** Time step of the Euler–Maruyama integration. */
  dt?: number;
  runs?: number;
  /** Keep this many trajectories (x sampled at `sampleEvery` steps). */
  keep?: number;
  sampleEvery?: number;
}

export interface ErasureResult {
  works: Float64Array;
  /** Fraction of runs ending in the right well (x > 0). */
  success: number;
  /** Fraction that started on the left: those whose bit really had to move. */
  startedLeft: number;
  paths: Float64Array[];
  /** Protocol at each kept sample: barrier factor b and tilt f. */
  schedule: { t: Float64Array; b: Float64Array; f: Float64Array };
}

/** Barrier factor b(s) and tilt f(s)/tilt at protocol fraction s: lower, tilt, raise, untilt. */
export function erasureSchedule(s: number): { b: number; f: number } {
  const q = Math.min(4, Math.max(0, s * 4));
  if (q < 1) return { b: 1 - q, f: 0 };
  if (q < 2) return { b: 0, f: q - 1 };
  if (q < 3) return { b: q - 2, f: 1 };
  return { b: 1, f: 4 - q };
}

/** Double-well potential in kT: E_b(x⁴ − 2b x²) − f x (barrier E_b·b² when untilted). */
export function doubleWell(x: number, barrier: number, b: number, f: number): number {
  const x2 = x * x;
  return barrier * (x2 * x2 - 2 * b * x2) - f * x;
}

function force(x: number, barrier: number, b: number, f: number): number {
  return -barrier * (4 * x * x * x - 4 * b * x) + f;
}

/** Draw from the Boltzmann distribution of the untilted, full-barrier well (rejection). */
function sampleEquilibrium(rng: Rng, barrier: number): number {
  const umin = doubleWell(1, barrier, 1, 0);
  for (;;) {
    const x = rng.uniform(-2, 2);
    if (rng.next() < exact.exp(-(doubleWell(x, barrier, 1, 0) - umin))) return x;
  }
}

/**
 * Simulate the erasure protocol with overdamped Langevin dynamics (γ = kT = 1, Euler–
 * Maruyama). Work is the energy change at fixed position each time the protocol moves
 * (Sekimoto), so W − ΔU is the heat released.
 */
export function eraseBits(rng: Rng, options: ErasureOptions): ErasureResult {
  const {
    barrier = 12,
    tilt = 4,
    duration,
    dt = 5e-4,
    runs = 200,
    keep = 0,
    sampleEvery = 0,
  } = options;
  const steps = Math.max(4, Math.round(duration / dt));
  const h = duration / steps;
  const amp = Math.sqrt(2 * h);
  const every = sampleEvery > 0 ? sampleEvery : Math.max(1, Math.round(steps / 200));
  const samples = Math.floor(steps / every) + 1;
  const bs = new Float64Array(steps + 1);
  const fs = new Float64Array(steps + 1);
  for (let i = 0; i <= steps; i++) {
    const p = erasureSchedule(i / steps);
    bs[i] = p.b;
    fs[i] = p.f * tilt;
  }
  const works = new Float64Array(runs);
  const paths: Float64Array[] = [];
  let success = 0;
  let startedLeft = 0;
  for (let r = 0; r < runs; r++) {
    let x = sampleEquilibrium(rng, barrier);
    if (x < 0) startedLeft++;
    const path = r < keep ? new Float64Array(samples) : null;
    if (path) path[0] = x;
    let w = 0;
    for (let i = 1; i <= steps; i++) {
      w += doubleWell(x, barrier, bs[i]!, fs[i]!) - doubleWell(x, barrier, bs[i - 1]!, fs[i - 1]!);
      x += force(x, barrier, bs[i]!, fs[i]!) * h + amp * rng.normal();
      if (path && i % every === 0) path[i / every] = x;
    }
    works[r] = w;
    if (x > 0) success++;
    if (path) paths.push(path);
  }
  const t = new Float64Array(samples);
  const b = new Float64Array(samples);
  const f = new Float64Array(samples);
  for (let k = 0; k < samples; k++) {
    const i = Math.min(steps, k * every);
    t[k] = i * h;
    b[k] = bs[i]!;
    f[k] = fs[i]!;
  }
  return {
    works,
    success: success / runs,
    startedLeft: startedLeft / runs,
    paths,
    schedule: { t, b, f },
  };
}
