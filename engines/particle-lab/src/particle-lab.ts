/**
 * Particle Lab v0 (architecture §4.1): a 2D gas of soft disks in a box.
 *
 * - Interaction: WCA (the repulsive core of Lennard-Jones, cut at 2^{1/6} σ).
 * - Integrator: velocity Verlet (symplectic, so energy drift stays bounded).
 * - Neighbour search: cell lists, O(N).
 * - Walls: elastic reflection of particle centres at x ∈ [0, L], y ∈ [0, L]. The momentum
 *   delivered to the walls is tallied; pressure (force per unit length in 2D) is that
 *   impulse divided by elapsed time and perimeter.
 *
 * Internally everything is in reduced units (σ = ε = m = k_B = 1, mapped to argon); the
 * public parameters and observables are SI.
 */

import { type Engine, type ParamSchema } from './engine';
import { ARGON, reducedUnits } from '../units/unit-system';
import { DIM } from '../units/dimension';
import type { Rng } from '../numerics/rng';
import { WCA_CUTOFF, wcaSecondVirial2d } from '../models/virial';
import { idealGasLaw2d } from '../equations/unit1-kinetic';

export const PARTICLE_LAB_UNITS = reducedUnits(ARGON);
const U = PARTICLE_LAB_UNITS;

export interface ParticleLabParams extends Record<string, number> {
  /** Number of particles. */
  N: number;
  /** Target temperature, K. Changing it rescales all velocities (an idealised heater). */
  T: number;
  /** Side of the square box, m. Changing it rescales positions (an idealised piston). */
  L: number;
}

export const particleLabParams: ParamSchema<ParticleLabParams> = {
  N: {
    key: 'N',
    quantity: 'N',
    min: 20,
    max: 500,
    default: 150,
    integer: true,
    label: 'Particles',
  },
  T: {
    key: 'T',
    quantity: 'T',
    min: 30,
    max: 1200,
    default: 300,
    scale: 'log',
    label: 'Temperature',
    unit: 'K',
  },
  L: {
    key: 'L',
    quantity: 'L',
    min: U.toSI(30, DIM.length),
    max: U.toSI(80, DIM.length),
    default: U.toSI(70, DIM.length),
    label: 'Box size',
    unit: 'nm',
  },
};

export interface ParticleLabState {
  n: number;
  /** Box side, reduced units. */
  L: number;
  x: Float64Array;
  y: Float64Array;
  vx: Float64Array;
  vy: Float64Array;
  ax: Float64Array;
  ay: Float64Array;
  /** Potential energy, reduced. */
  potential: number;
  /** Elapsed time, reduced. */
  time: number;
  /** Total momentum delivered to the walls, reduced. */
  impulse: number;
  steps: number;
  cells: CellList;
}

interface CellList {
  nc: number;
  size: number;
  head: Int32Array;
  next: Int32Array;
}

export interface ParticleLabObservables extends Record<string, number> {
  /** Elapsed time, s. */
  t: number;
  N: number;
  /** Temperature from the mean kinetic energy, K (2D: ⟨E_k⟩ = k_B T). */
  T: number;
  /** Box area available to particle centres, m². */
  A: number;
  /** Mean kinetic energy per particle, J. */
  Ek: number;
  /** Total energy (kinetic + potential), J. */
  E: number;
  /** Cumulative momentum delivered to the walls, kg·m/s. Pressure = Δimpulse / (Δt · perimeter). */
  impulse: number;
  /**
   * `impulse` plus the momentum each particle is carrying towards its next wall hit, in
   * proportion to how far along its wall-to-wall path it is (see `smoothedImpulse`). Grows
   * continuously instead of in jumps; differs from `impulse` by a bounded amount, so both give
   * the same long-run pressure, but this one has honest block-averaged error bars.
   */
  impulseSmooth: number;
  /** Wall length, m. */
  perimeter: number;
}

const RC2 = WCA_CUTOFF * WCA_CUTOFF;

function buildCells(L: number, capacity: number): CellList {
  const nc = Math.max(1, Math.floor(L / WCA_CUTOFF));
  return { nc, size: L / nc, head: new Int32Array(nc * nc), next: new Int32Array(capacity) };
}

/** Recompute accelerations (m = 1, so a = F) and potential energy. */
function computeForces(s: ParticleLabState): void {
  const { n, x, y, ax, ay, cells } = s;
  const { nc, size, head, next } = cells;
  head.fill(-1);
  for (let i = 0; i < n; i++) {
    const cx = Math.min(nc - 1, Math.max(0, Math.floor(x[i]! / size)));
    const cy = Math.min(nc - 1, Math.max(0, Math.floor(y[i]! / size)));
    const c = cy * nc + cx;
    next[i] = head[c]!;
    head[c] = i;
  }
  ax.fill(0, 0, n);
  ay.fill(0, 0, n);
  let pot = 0;
  // Loop over particles (cost ∝ N, not the number of cells, which matters in a dilute box).
  // Each pair is visited once: j must come after i in index order.
  for (let i = 0; i < n; i++) {
    const xi = x[i]!;
    const yi = y[i]!;
    const cx = Math.min(nc - 1, Math.max(0, Math.floor(xi / size)));
    const cy = Math.min(nc - 1, Math.max(0, Math.floor(yi / size)));
    let fxi = 0;
    let fyi = 0;
    for (let ny = Math.max(0, cy - 1); ny <= Math.min(nc - 1, cy + 1); ny++) {
      for (let nx = Math.max(0, cx - 1); nx <= Math.min(nc - 1, cx + 1); nx++) {
        for (let j = head[ny * nc + nx]!; j !== -1; j = next[j]!) {
          if (j <= i) continue;
          const dx = xi - x[j]!;
          const dy = yi - y[j]!;
          const r2 = dx * dx + dy * dy;
          if (r2 >= RC2) continue;
          const inv2 = 1 / r2;
          const inv6 = inv2 * inv2 * inv2;
          const fr = 24 * inv2 * inv6 * (2 * inv6 - 1); // |F| / r
          fxi += fr * dx;
          fyi += fr * dy;
          ax[j]! -= fr * dx;
          ay[j]! -= fr * dy;
          pot += 4 * inv6 * (inv6 - 1) + 1;
        }
      }
    }
    ax[i]! += fxi;
    ay[i]! += fyi;
  }
  s.potential = pot;
}

function kineticEnergy(s: ParticleLabState): number {
  let k = 0;
  for (let i = 0; i < s.n; i++) k += s.vx[i]! * s.vx[i]! + s.vy[i]! * s.vy[i]!;
  return 0.5 * k;
}

/** Scale velocities so the kinetic temperature (2D, k_B = 1) is exactly Tstar. */
function setTemperature(s: ParticleLabState, Tstar: number): void {
  const current = kineticEnergy(s) / s.n;
  if (current <= 0) return;
  const f = Math.sqrt(Tstar / current);
  for (let i = 0; i < s.n; i++) {
    s.vx[i]! *= f;
    s.vy[i]! *= f;
  }
}

const reducedT = (T: number) => U.fromSI(T, DIM.temperature);
const reducedL = (L: number) => U.fromSI(L, DIM.length);

export const particleLab: Engine<ParticleLabParams, ParticleLabState, ParticleLabObservables> = {
  id: 'particle-lab',
  title: 'Particle Lab',
  params: particleLabParams,
  cumulative: ['impulse', 'impulseSmooth'],

  init(p, rng: Rng) {
    const n = Math.round(p.N);
    const L = reducedL(p.L);
    const s: ParticleLabState = {
      n,
      L,
      x: new Float64Array(n),
      y: new Float64Array(n),
      vx: new Float64Array(n),
      vy: new Float64Array(n),
      ax: new Float64Array(n),
      ay: new Float64Array(n),
      potential: 0,
      time: 0,
      impulse: 0,
      steps: 0,
      cells: buildCells(L, n),
    };
    // Jittered square lattice: no overlaps at start, no visible pattern after a few collisions.
    const per = Math.ceil(Math.sqrt(n));
    const gap = L / per;
    const jitter = Math.max(0, (gap - 1.05) / 2);
    const slots = Array.from({ length: per * per }, (_, i) => i);
    for (let i = slots.length - 1; i > 0; i--) {
      const j = rng.int(i + 1);
      [slots[i], slots[j]] = [slots[j]!, slots[i]!];
    }
    for (let i = 0; i < n; i++) {
      const slot = slots[i]!;
      s.x[i] = (0.5 + (slot % per)) * gap + rng.uniform(-jitter, jitter);
      s.y[i] = (0.5 + Math.floor(slot / per)) * gap + rng.uniform(-jitter, jitter);
      s.vx[i] = rng.normal();
      s.vy[i] = rng.normal();
    }
    setTemperature(s, reducedT(p.T));
    computeForces(s);
    return s;
  },

  timestep(p) {
    // Faster particles hit the steep WCA wall harder: shrink dt as 1/√T* above T* = 1.
    const Tstar = reducedT(p.T);
    return U.toSI(0.004 / Math.sqrt(Math.max(1, Tstar)), DIM.time);
  },

  step(s, _p, dtSI) {
    const dt = U.fromSI(dtSI, DIM.time);
    const { n, x, y, vx, vy, ax, ay, L } = s;
    const h = 0.5 * dt;
    let impulse = 0;
    for (let i = 0; i < n; i++) {
      vx[i]! += h * ax[i]!;
      vy[i]! += h * ay[i]!;
      let xi = x[i]! + dt * vx[i]!;
      let yi = y[i]! + dt * vy[i]!;
      if (xi < 0) {
        xi = -xi;
        impulse += 2 * Math.abs(vx[i]!);
        vx[i] = -vx[i]!;
      } else if (xi > L) {
        xi = 2 * L - xi;
        impulse += 2 * Math.abs(vx[i]!);
        vx[i] = -vx[i]!;
      }
      if (yi < 0) {
        yi = -yi;
        impulse += 2 * Math.abs(vy[i]!);
        vy[i] = -vy[i]!;
      } else if (yi > L) {
        yi = 2 * L - yi;
        impulse += 2 * Math.abs(vy[i]!);
        vy[i] = -vy[i]!;
      }
      x[i] = xi;
      y[i] = yi;
    }
    computeForces(s);
    for (let i = 0; i < n; i++) {
      vx[i]! += h * ax[i]!;
      vy[i]! += h * ay[i]!;
    }
    s.impulse += impulse;
    s.time += dt;
    s.steps++;
  },

  observe(s) {
    const ke = kineticEnergy(s);
    return {
      t: U.toSI(s.time, DIM.time),
      N: s.n,
      T: U.toSI(ke / s.n, DIM.temperature),
      A: U.toSI(s.L * s.L, DIM.area),
      Ek: U.toSI(ke / s.n, DIM.energy),
      E: U.toSI(ke + s.potential, DIM.energy),
      impulse: U.toSI(s.impulse, DIM.speed) * ARGON.mass,
      impulseSmooth: U.toSI(smoothedImpulse(s), DIM.speed) * ARGON.mass,
      perimeter: U.toSI(4 * s.L, DIM.length),
    };
  },

  measure(prev, next): Record<string, number> {
    const dt = next.t - prev.t;
    if (!(dt > 0)) return {};
    return {
      P2: pressureFromImpulse(next.impulseSmooth - prev.impulseSmooth, dt, next.perimeter),
      P2wall: pressureFromImpulse(next.impulse - prev.impulse, dt, next.perimeter),
    };
  },

  reconfigure(s, prev, next) {
    if (Math.round(next.N) !== s.n) return false;
    if (next.L !== prev.L) {
      // Idealised piston: rescale positions, then restore the temperature.
      const T = kineticEnergy(s) / s.n;
      const Lnew = reducedL(next.L);
      const f = Lnew / s.L;
      for (let i = 0; i < s.n; i++) {
        s.x[i]! *= f;
        s.y[i]! *= f;
      }
      s.L = Lnew;
      s.cells = buildCells(Lnew, s.n);
      computeForces(s);
      setTemperature(s, T);
    }
    if (next.T !== prev.T) setTemperature(s, reducedT(next.T));
    return true;
  },

  snapshot(s) {
    // Header: [L*, n, T*], then (x*, y*, speed*) per particle.
    const out = new Float32Array(3 + 3 * s.n);
    out[0] = s.L;
    out[1] = s.n;
    out[2] = kineticEnergy(s) / s.n;
    for (let i = 0; i < s.n; i++) {
      out[3 + 3 * i] = s.x[i]!;
      out[4 + 3 * i] = s.y[i]!;
      out[5 + 3 * i] = Math.hypot(s.vx[i]!, s.vy[i]!);
    }
    return out;
  },
};

/**
 * Wall impulse with the momentum in flight apportioned (reduced units). A particle moving
 * towards a wall at distance d, on a wall-to-wall path of length L, will deliver 2|v| when it
 * arrives; count the fraction (L − d)/L of that now. Between hits this grows at 2v²/L per
 * particle, so its rate is the kinetic pressure; collisions add the excess (virial) part.
 *
 * Why: raw impulse arrives in discrete hits, so the impulse over a window carries an O(1/T)
 * end effect that makes block averages anti-correlated and error bars several times too large
 * (docs/spikes/phase0.md). The bounded difference from `impulse`, at most Σ 2(|vx| + |vy|),
 * vanishes from the long-run pressure.
 */
export function smoothedImpulse(s: ParticleLabState): number {
  let extra = 0;
  const { n, x, y, vx, vy, L } = s;
  for (let i = 0; i < n; i++) {
    const ux = vx[i]!;
    const uy = vy[i]!;
    extra += (2 * Math.abs(ux) * (ux > 0 ? x[i]! : L - x[i]!)) / L;
    extra += (2 * Math.abs(uy) * (uy > 0 ? y[i]! : L - y[i]!)) / L;
  }
  return s.impulse + extra;
}

/** Pressure (2D, force per unit length, N/m) from wall impulse accumulated over an interval. */
export function pressureFromImpulse(dImpulse: number, dt: number, perimeter: number): number {
  return dImpulse / (dt * perimeter);
}

/** All particle speeds, m/s (for histograms and statistical tests). */
export function particleSpeeds(s: ParticleLabState): Float64Array {
  const v = new Float64Array(s.n);
  const unit = U.toSI(1, DIM.speed);
  for (let i = 0; i < s.n; i++) v[i] = Math.hypot(s.vx[i]!, s.vy[i]!) * unit;
  return v;
}

/**
 * Theory lines for the Particle Lab's pressure (2D, N/m), given SI N, T and A:
 * - ideal: the ideal gas law, P = N k_B T / A (through the equation registry);
 * - corrected: with the second-virial (excluded-area) correction for WCA disks,
 *   P = (N k_B T / A) (1 + B₂(T*) N σ² / A), accurate to about 0.5 % at the lab's densities.
 */
export function particleLabPressureTheory(v: { N: number; T: number; A: number }): {
  ideal: number;
  corrected: number;
} {
  const ideal = idealGasLaw2d.solveFor('P', { N: v.N, T: v.T, A: v.A });
  const density = v.N / U.fromSI(v.A, DIM.area);
  const corrected = ideal * (1 + wcaSecondVirial2d(U.fromSI(v.T, DIM.temperature)) * density);
  return { ideal, corrected };
}
