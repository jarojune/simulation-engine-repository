/**
 * Particle Lab v1 (architecture §4.1): a 2D gas of soft disks in a box.
 *
 * - Interaction (`attraction`): WCA (the repulsive core of Lennard-Jones, cut at 2^{1/6} d), or
 *   the full Lennard-Jones potential truncated at 2.5 d and shifted to zero there, between disks of
 *   adjustable diameter d and mass m.
 * - Integrator: velocity Verlet (symplectic, so energy drift stays bounded).
 * - Neighbour search: cell lists, O(N).
 * - Walls, one of three modes (`walls`):
 *   - reflecting: elastic mirrors for particle centres at x, y ∈ [0, L];
 *   - thermal: a particle that reaches a wall leaves it with a fresh velocity drawn at the
 *     wall temperature Tw (diffuse walls). The energy the walls hand over is tallied as heat Q;
 *   - periodic: no walls; a particle leaving one side re-enters on the other.
 * - Gravity (`g`, with walls only): a uniform downward force m g on every disk, adding m g y
 *   to the potential energy. In equilibrium the density falls with height as e^{−m g y/k_B T}
 *   (the barometric formula, curriculum 3.1). To fit an atmosphere into a box tens of
 *   nanometres tall, g has to be about 10¹² m/s² rather than 9.81. The wall pressure is then an
 *   average over walls at different heights.
 * - Pressure, two independent ways: from the momentum the walls receive (`impulse`,
 *   `impulseSmooth`), and from the virial theorem (`virialIntegral`), which also works without
 *   walls.
 *
 * Internally everything is in reduced units (σ = ε = m_Ar = k_B = 1, mapped to argon); the
 * public parameters and observables are SI.
 */

import {
  type Diagnostic,
  type EngineV2,
  type ParamSchema,
  StateReader,
  envelopeDiagnostics,
  exact,
  expectSize,
  packState,
} from '@simengr/kernel';
import { ARGON, reducedUnits } from '@simengr/kernel';
import { DIM, dim } from '@simengr/kernel';
import type { Rng } from '@simengr/kernel';
import { WCA_CUTOFF, wcaSecondVirial2d } from '@simengr/equations/models/virial';
import { ljPotential, ljSecondVirial } from '@simengr/equations/models/real-gas';
import { idealGasLaw2d } from '@simengr/equations';
import { m_u } from '@simengr/kernel/constants';
import { PARTICLE_LAB_MANIFEST } from './manifest.js';

export const PARTICLE_LAB_UNITS = reducedUnits(ARGON);
const U = PARTICLE_LAB_UNITS;
const MOMENTUM = dim({ kg: 1, m: 1, s: -1 });
const ACTION = dim({ kg: 1, m: 2, s: -1 });
const SPEED2 = dim({ m: 2, s: -2 });

/** Wall modes (the `walls` parameter). */
export const WALLS = { reflecting: 0, thermal: 1, periodic: 2 } as const;
export type WallMode = (typeof WALLS)[keyof typeof WALLS];

/** Cutoff of the attractive (Lennard-Jones) pair potential, in particle diameters. */
export const LJ_CUTOFF = 2.5;
/** Pair potential at the cutoff (ε): subtracted so the energy is continuous there. */
const LJ_SHIFT = ljPotential(LJ_CUTOFF);
/** The same for WCA, whose plain LJ value at 2^{1/6} is −1. */
const WCA_SHIFT = -1;

export interface ParticleLabParams extends Record<string, number> {
  /** Number of particles. */
  N: number;
  /** Target temperature, K. Changing it rescales all velocities (an idealised heater). */
  T: number;
  /** Side of the square box, m. Changing it rescales positions (an idealised piston). */
  L: number;
  /** Particle mass, kg. Changing it keeps the temperature (speeds scale as 1/√m). */
  m: number;
  /** Particle diameter, m. */
  d: number;
  /** Wall mode, one of WALLS. */
  walls: number;
  /** Wall temperature for thermal walls, K. */
  Tw: number;
  /** Gravitational acceleration, m/s² (pulls towards y = 0; ignored without walls). */
  g: number;
  /** 0: repulsion only (WCA); 1: Lennard-Jones attraction as well. */
  attraction: number;
}

/** Atomic masses (u) of the noble gases: the lab's mass range spans helium to xenon. */
export const NOBLE_GAS_MASS_U = {
  He: 4.0026,
  Ne: 20.18,
  Ar: 39.948,
  Kr: 83.798,
  Xe: 131.29,
} as const;

/** Mean of dx² + dy² over the particles, reduced. */
function meanSquaredDisplacement(s: ParticleLabState): number {
  let sum = 0;
  for (let i = 0; i < s.n; i++) sum += s.dx[i]! * s.dx[i]! + s.dy[i]! * s.dy[i]!;
  return sum / s.n;
}

/** Restart displacement tracking at the present positions. */
function markOrigin(s: ParticleLabState): void {
  s.dx.fill(0);
  s.dy.fill(0);
  s.originTime = s.time;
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
  m: {
    key: 'm',
    quantity: 'm',
    min: 4 * m_u.value,
    max: 132 * m_u.value,
    default: ARGON.mass,
    scale: 'log',
    label: 'Particle mass',
    unit: 'u',
  },
  d: {
    key: 'd',
    quantity: 'd',
    min: 0.5 * ARGON.sigma,
    max: 2 * ARGON.sigma,
    default: ARGON.sigma,
    label: 'Particle diameter',
    unit: 'Å',
  },
  walls: {
    key: 'walls',
    min: 0,
    max: 2,
    default: WALLS.reflecting,
    integer: true,
    label: 'Walls',
    options: [
      { value: WALLS.reflecting, label: 'Reflecting' },
      { value: WALLS.thermal, label: 'Thermal (at Tw)' },
      { value: WALLS.periodic, label: 'None (periodic)' },
    ],
  },
  Tw: {
    key: 'Tw',
    quantity: 'T',
    min: 30,
    max: 1200,
    default: 300,
    scale: 'log',
    label: 'Wall temperature',
    symbol: 'T_\\text{w}',
    unit: 'K',
    relevantWhen: { key: 'walls', values: [WALLS.thermal] },
  },
  g: {
    key: 'g',
    quantity: 'accel',
    min: 0,
    max: 1e13,
    default: 0,
    step: 5e10,
    label: 'Gravity',
    symbol: 'g',
    unit: 'm/s²',
    relevantWhen: { key: 'walls', values: [WALLS.reflecting, WALLS.thermal] },
  },
  attraction: {
    key: 'attraction',
    min: 0,
    max: 1,
    default: 0,
    integer: true,
    label: 'Attraction',
    options: [
      { value: 0, label: 'Off (hard-ish disks)' },
      { value: 1, label: 'Lennard-Jones' },
    ],
  },
};

/** Wall hits remembered between snapshots (for the renderer's flashes). */
const HIT_CAPACITY = 64;

export interface ParticleLabState {
  n: number;
  /** Box side, reduced units. */
  L: number;
  /** Particle mass, reduced (argon = 1). */
  mass: number;
  /** Particle diameter, reduced (σ_Ar = 1). */
  diameter: number;
  walls: WallMode;
  /** Wall temperature, reduced. */
  Tw: number;
  /** Gravitational acceleration, reduced (applied only with walls). */
  g: number;
  /** Whether pairs attract (Lennard-Jones) or only repel (WCA). */
  attract: boolean;
  x: Float64Array;
  y: Float64Array;
  vx: Float64Array;
  vy: Float64Array;
  ax: Float64Array;
  ay: Float64Array;
  /** Potential energy (pairs and gravity), reduced. */
  potential: number;
  /** Σ over pairs of r_ij · F_ij for the current positions, reduced. */
  virial: number;
  /** ∫ (E_k + virial / 2) dt: its rate divided by the area is the virial pressure. */
  virialIntegral: number;
  /** Elapsed time, reduced. */
  time: number;
  /** Total momentum delivered to the walls, reduced. */
  impulse: number;
  /** Total energy the thermal walls have given to the gas (negative if they took it), reduced. */
  heat: number;
  steps: number;
  cells: CellList;
  /** Recent wall hits: (x, y, momentum delivered) triples, a ring of HIT_CAPACITY. */
  hits: Float64Array;
  /** Wall hits since the last snapshot. */
  hitCount: number;
  /** Displacement of each particle since the tracking origin, unwrapped across periodic edges. */
  dx: Float64Array;
  dy: Float64Array;
  /** Time of the tracking origin, reduced. */
  originTime: number;
  /**
   * The energy ledger's reference, reduced: E − E₀ − Q stays zero but for the integrator's
   * error. Set at `init`; a param changed in place that moves the energy moves it too.
   */
  E0: number;
}

interface CellList {
  nc: number;
  size: number;
  /** Interaction cutoff, reduced. */
  rc: number;
  /** Pair potential at the cutoff, ε (subtracted from every pair inside it). */
  shift: number;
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
  /** Particle mass, kg. */
  m: number;
  /** Particle diameter, m. */
  d: number;
  /** Mean kinetic energy per particle, J. */
  Ek: number;
  /** Total energy (kinetic + potential), J. */
  E: number;
  /** Total kinetic energy, J: the scale of the energy ledger. */
  K: number;
  /** E − E₀ − Q, J: zero but for the integrator's error (the energy ledger). */
  ledger: number;
  /** Mean square speed ⟨v²⟩, m²/s². */
  v2: number;
  /** Mean square x-velocity ⟨v_x²⟩, m²/s². */
  vx2: number;
  /** Mean square y-velocity ⟨v_y²⟩, m²/s² (equipartition: equal to vx2 on average). */
  vy2: number;
  /** m⟨v_x²⟩, J: the kinetic-theory pressure is N m⟨v_x²⟩ / A. */
  mvx2: number;
  /** Total momentum, x and y components, kg·m/s (conserved only without walls). */
  px: number;
  py: number;
  /** Cumulative momentum delivered to the walls, kg·m/s. Pressure = Δimpulse / (Δt · perimeter). */
  impulse: number;
  /**
   * `impulse` plus the momentum each particle is carrying towards its next wall hit, in
   * proportion to how far along its wall-to-wall path it is (see `smoothedImpulse`). Grows
   * continuously instead of in jumps; differs from `impulse` by a bounded amount, so both give
   * the same long-run pressure, but this one has better-behaved block-averaged error bars.
   */
  impulseSmooth: number;
  /** ∫ (E_k + ½ Σ r·F) dt, J·s; Δ / (Δt · A) is the virial pressure. */
  virialIntegral: number;
  /** Cumulative heat from thermal walls into the gas, J. */
  Q: number;
  /** Wall length, m (0 for periodic boundaries). */
  perimeter: number;
  /** Wall mode (WALLS). */
  walls: number;
  /** Gravitational acceleration acting, m/s² (0 without walls). */
  g: number;
  /** Mean height of the particle centres above the floor, m. */
  yMean: number;
  /** 1 if the Lennard-Jones attraction is on, else 0. */
  attraction: number;
  /**
   * Mean squared displacement since the tracking origin, m², unwrapped across periodic edges
   * (action `markOrigin` restarts it; so does any change of parameters).
   */
  msd: number;
  /** Time since the tracking origin, s. */
  tMsd: number;
}

function buildCells(L: number, capacity: number, diameter: number, attract: boolean): CellList {
  const rc = (attract ? LJ_CUTOFF : WCA_CUTOFF) * diameter;
  const nc = Math.max(1, Math.floor(L / rc));
  return {
    nc,
    size: L / nc,
    rc,
    shift: attract ? LJ_SHIFT : WCA_SHIFT,
    head: new Int32Array(nc * nc),
    next: new Int32Array(capacity),
  };
}

/** Recompute accelerations, potential energy and virial. */
function computeForces(s: ParticleLabState): void {
  const { n, x, y, ax, ay, cells, L } = s;
  const { nc, size, head, next, rc, shift } = cells;
  // Periodic neighbour search needs at least 3 cells a side so the 9 neighbours are distinct
  // (always true in the parameter range: L ≥ 30σ, cutoff ≤ 2.5 × 2σ = 5σ).
  const periodic = s.walls === WALLS.periodic && nc >= 3;
  const rc2 = rc * rc;
  const d2 = s.diameter * s.diameter;
  const half = 0.5 * L;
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
  let vir = 0;
  // Loop over particles (cost ∝ N, not the number of cells, which matters in a dilute box).
  // Each pair is visited once: j must come after i in index order.
  for (let i = 0; i < n; i++) {
    const xi = x[i]!;
    const yi = y[i]!;
    const cx = Math.min(nc - 1, Math.max(0, Math.floor(xi / size)));
    const cy = Math.min(nc - 1, Math.max(0, Math.floor(yi / size)));
    let fxi = 0;
    let fyi = 0;
    for (let oy = -1; oy <= 1; oy++) {
      let ny = cy + oy;
      if (ny < 0 || ny >= nc) {
        if (!periodic) continue;
        ny = (ny + nc) % nc;
      }
      for (let ox = -1; ox <= 1; ox++) {
        let nx = cx + ox;
        if (nx < 0 || nx >= nc) {
          if (!periodic) continue;
          nx = (nx + nc) % nc;
        }
        for (let j = head[ny * nc + nx]!; j !== -1; j = next[j]!) {
          if (j <= i) continue;
          let dx = xi - x[j]!;
          let dy = yi - y[j]!;
          if (periodic) {
            if (dx > half) dx -= L;
            else if (dx < -half) dx += L;
            if (dy > half) dy -= L;
            else if (dy < -half) dy += L;
          }
          const r2 = dx * dx + dy * dy;
          if (r2 >= rc2) continue;
          const inv2 = d2 / r2;
          const inv6 = inv2 * inv2 * inv2;
          const rf = 24 * inv6 * (2 * inv6 - 1); // r · F (< 0 where the pair attracts)
          const fr = rf / r2; // |F| / r
          fxi += fr * dx;
          fyi += fr * dy;
          ax[j]! -= fr * dx;
          ay[j]! -= fr * dy;
          pot += 4 * inv6 * (inv6 - 1) - shift;
          vir += rf;
        }
      }
    }
    ax[i]! += fxi;
    ay[i]! += fyi;
  }
  const invM = 1 / s.mass;
  const g = gravityActing(s);
  for (let i = 0; i < n; i++) {
    ax[i]! *= invM;
    ay[i] = ay[i]! * invM - g;
    pot += s.mass * g * y[i]!;
  }
  s.potential = pot;
  s.virial = vir;
}

/** Gravity in force: only with walls (in a periodic box a falling gas would never land). */
function gravityActing(s: ParticleLabState): number {
  return s.walls === WALLS.periodic ? 0 : s.g;
}

function sumV2(s: ParticleLabState): number {
  let k = 0;
  for (let i = 0; i < s.n; i++) k += s.vx[i]! * s.vx[i]! + s.vy[i]! * s.vy[i]!;
  return k;
}

function kineticEnergy(s: ParticleLabState): number {
  return 0.5 * s.mass * sumV2(s);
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
const reducedM = (m: number) => U.fromSI(m, DIM.mass);
const reducedG = (g: number) => U.fromSI(g, DIM.acceleration);
const wallMode = (w: number): WallMode =>
  w === WALLS.thermal ? WALLS.thermal : w === WALLS.periodic ? WALLS.periodic : WALLS.reflecting;

function recordHit(s: ParticleLabState, x: number, y: number, dp: number): void {
  const k = 3 * (s.hitCount % HIT_CAPACITY);
  s.hits[k] = x;
  s.hits[k + 1] = y;
  s.hits[k + 2] = dp;
  s.hitCount++;
}

/**
 * Speed of a particle leaving a thermal wall, normal to it: drawn from the flux-weighted
 * distribution p(v) ∝ v e^{−m v²/2kT} (faster particles cross a surface more often), so that
 * walls at temperature T leave a gas at temperature T unchanged on average.
 */
function emitNormal(rng: Rng, Tstar: number, mass: number): number {
  return Math.sqrt((-2 * Tstar * exact.log(1 - rng.next())) / mass);
}

/**
 * Apply the boundary along one axis to a particle whose new coordinate is `pos`. Writes the
 * coordinate to keep into `coord[i]`; updates the velocity components in place and tallies
 * impulse and heat.
 *
 * It writes rather than returns the coordinate, and `step` calls it only for a particle that
 * has left the box: V8 does not always inline this into `step`, and a number passed to or
 * returned from a call that is not inlined is boxed, which allocated 16 bytes per particle per
 * step. Same arithmetic, same numbers.
 */
function boundary(
  s: ParticleLabState,
  rng: Rng,
  i: number,
  pos: number,
  normal: Float64Array,
  tangential: Float64Array,
  isX: boolean,
  coord: Float64Array,
): void {
  const L = s.L;
  const below = pos < 0;
  if (!below && pos <= L) {
    coord[i] = pos;
    return;
  }
  if (s.walls === WALLS.periodic) {
    coord[i] = below ? pos + L : pos - L;
    return;
  }
  const vin = Math.abs(normal[i]!);
  let vout = vin;
  if (s.walls === WALLS.thermal) {
    const before = normal[i]! * normal[i]! + tangential[i]! * tangential[i]!;
    vout = emitNormal(rng, s.Tw, s.mass);
    tangential[i] = Math.sqrt(s.Tw / s.mass) * rng.normal();
    const after = vout * vout + tangential[i]! * tangential[i]!;
    s.heat += 0.5 * s.mass * (after - before);
  }
  normal[i] = below ? vout : -vout;
  const dp = s.mass * (vin + vout);
  s.impulse += dp;
  if (isX) recordHit(s, below ? 0 : L, s.y[i]!, dp);
  else recordHit(s, s.x[i]!, below ? 0 : L, dp);
  // Mirror the overshoot, travelled at the new speed after the bounce.
  const over = (below ? -pos : pos - L) * (vin > 0 ? vout / vin : 0);
  const back = Math.min(L, over);
  coord[i] = below ? back : L - back;
}

/**
 * Reduced timestep. Disks of diameter d and mass m move like argon with time stretched by
 * d√m, so the step that keeps argon stable (0.004 τ, shrinking as 1/√T* above T* = 1 where
 * collisions get harder) is scaled by the same factor.
 */
function reducedTimestep(p: ParticleLabParams): number {
  // A disk falling the height of the box arrives with kinetic energy m g L: treat it as heat.
  const fall = p.walls === WALLS.periodic ? 0 : reducedM(p.m) * reducedG(p.g) * reducedL(p.L);
  const hottest = Math.max(1, reducedT(p.T), p.walls === WALLS.thermal ? reducedT(p.Tw) : 0, fall);
  return (0.004 * (p.d / ARGON.sigma) * Math.sqrt(reducedM(p.m))) / Math.sqrt(hottest);
}

/** The layout `saveParticleLab` writes; a change of layout gets a new number. */
const SAVE_LAYOUT = 1;

/**
 * The state as numbers (P4-D3): the box, the particles' positions, velocities and
 * accelerations, the running totals, the recent wall hits a snapshot has not yet handed over,
 * and the displacements since the tracking origin. The cell list is rebuilt: its sizes follow
 * from the box, and its contents are scratch that every force evaluation refills.
 */
export function saveParticleLab(s: ParticleLabState): Float64Array {
  return packState(SAVE_LAYOUT, [
    s.n,
    s.L,
    s.mass,
    s.diameter,
    s.walls,
    s.Tw,
    s.g,
    s.attract,
    s.x,
    s.y,
    s.vx,
    s.vy,
    s.ax,
    s.ay,
    s.potential,
    s.virial,
    s.virialIntegral,
    s.time,
    s.impulse,
    s.heat,
    s.steps,
    s.hits,
    s.hitCount,
    s.dx,
    s.dy,
    s.originTime,
    s.E0,
  ]);
}

/** A state rebuilt from `saveParticleLab`'s numbers, under the params it was saved with. */
export function restoreParticleLab(data: Float64Array, p: ParticleLabParams): ParticleLabState {
  const r = new StateReader(data, SAVE_LAYOUT, 'particle-lab');
  const n = r.integer(1);
  expectSize('particle-lab', 'N', n, Math.round(p.N));
  const L = r.number();
  const mass = r.number();
  const diameter = r.number();
  const walls = wallMode(r.integer(0, 2));
  const Tw = r.number();
  const g = r.number();
  const attract = r.boolean();
  const s: ParticleLabState = {
    n,
    L,
    mass,
    diameter,
    walls,
    Tw,
    g,
    x: r.float64(n),
    y: r.float64(n),
    vx: r.float64(n),
    vy: r.float64(n),
    ax: r.float64(n),
    ay: r.float64(n),
    potential: r.number(),
    virial: r.number(),
    virialIntegral: r.number(),
    time: r.number(),
    impulse: r.number(),
    heat: r.number(),
    steps: r.integer(0),
    // The same order of fields as `init`, so V8 gives both states one shape.
    attract,
    cells: buildCells(L, n, diameter, attract),
    hits: r.float64(3 * HIT_CAPACITY),
    hitCount: r.integer(0),
    dx: r.float64(n),
    dy: r.float64(n),
    originTime: r.number(),
    E0: r.number(),
  };
  r.end();
  return s;
}

export const particleLab: EngineV2<
  ParticleLabParams,
  Record<string, never>,
  ParticleLabState,
  ParticleLabObservables
> = {
  id: 'particle-lab',
  title: 'Particle Lab',
  params: particleLabParams,
  manifest: PARTICLE_LAB_MANIFEST,
  cumulative: ['impulse', 'impulseSmooth', 'virialIntegral', 'Q'],

  init(p, rng: Rng) {
    const n = Math.round(p.N);
    const L = reducedL(p.L);
    const diameter = p.d / ARGON.sigma;
    const s: ParticleLabState = {
      n,
      L,
      mass: reducedM(p.m),
      diameter,
      walls: wallMode(p.walls),
      Tw: reducedT(p.Tw),
      g: reducedG(p.g),
      x: new Float64Array(n),
      y: new Float64Array(n),
      vx: new Float64Array(n),
      vy: new Float64Array(n),
      ax: new Float64Array(n),
      ay: new Float64Array(n),
      potential: 0,
      virial: 0,
      virialIntegral: 0,
      time: 0,
      impulse: 0,
      heat: 0,
      steps: 0,
      attract: (p.attraction ?? 0) >= 0.5,
      cells: buildCells(L, n, diameter, (p.attraction ?? 0) >= 0.5),
      hits: new Float64Array(3 * HIT_CAPACITY),
      hitCount: 0,
      dx: new Float64Array(n),
      dy: new Float64Array(n),
      originTime: 0,
      E0: 0,
    };
    // Jittered square lattice: no overlaps at start, no visible pattern after a few collisions.
    const per = Math.ceil(Math.sqrt(n));
    const gap = L / per;
    const jitter = Math.max(0, (gap - 1.05 * diameter) / 2);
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
    s.E0 = kineticEnergy(s) + s.potential;
    return s;
  },

  timestep(p) {
    return U.toSI(reducedTimestep(p), DIM.time);
  },

  step(s, _p, dtSI, rng) {
    const dt = U.fromSI(dtSI, DIM.time);
    const { n, x, y, vx, vy, ax, ay } = s;
    const h = 0.5 * dt;
    // The virial integral uses the trapezoid rule over the step.
    const before = kineticEnergy(s) + 0.5 * s.virial;
    const half = 0.5 * s.L;
    const periodic = s.walls === WALLS.periodic;
    for (let i = 0; i < n; i++) {
      vx[i]! += h * ax[i]!;
      vy[i]! += h * ay[i]!;
      const x0 = x[i]!;
      const y0 = y[i]!;
      // Inside the box, the new coordinate stands; only a crossing needs `boundary` (whose
      // own first test is this one). A call V8 does not inline boxes the number it is given.
      const nx = x0 + dt * vx[i]!;
      if (nx >= 0 && nx <= s.L) x[i] = nx;
      else boundary(s, rng, i, nx, vx, vy, true, x);
      const ny = y0 + dt * vy[i]!;
      if (ny >= 0 && ny <= s.L) y[i] = ny;
      else boundary(s, rng, i, ny, vy, vx, false, y);
      // Unwrapped displacement: undo a jump across a periodic edge.
      let ddx = x[i]! - x0;
      let ddy = y[i]! - y0;
      if (periodic) {
        if (ddx > half) ddx -= s.L;
        else if (ddx < -half) ddx += s.L;
        if (ddy > half) ddy -= s.L;
        else if (ddy < -half) ddy += s.L;
      }
      s.dx[i]! += ddx;
      s.dy[i]! += ddy;
    }
    computeForces(s);
    let v2 = 0;
    for (let i = 0; i < n; i++) {
      const ux = (vx[i]! += h * ax[i]!);
      const uy = (vy[i]! += h * ay[i]!);
      v2 += ux * ux + uy * uy;
    }
    const after = 0.5 * s.mass * v2 + 0.5 * s.virial;
    s.virialIntegral += 0.5 * dt * (before + after);
    s.time += dt;
    s.steps++;
  },

  observe(s) {
    let vx2 = 0;
    let vy2 = 0;
    let px = 0;
    let py = 0;
    let ySum = 0;
    for (let i = 0; i < s.n; i++) {
      ySum += s.y[i]!;
      vx2 += s.vx[i]! * s.vx[i]!;
      vy2 += s.vy[i]! * s.vy[i]!;
      px += s.vx[i]!;
      py += s.vy[i]!;
    }
    const v2 = sumV2(s) / s.n;
    const ek = 0.5 * s.mass * v2;
    return {
      t: U.toSI(s.time, DIM.time),
      N: s.n,
      T: U.toSI(ek, DIM.temperature),
      A: U.toSI(s.L * s.L, DIM.area),
      m: U.toSI(s.mass, DIM.mass),
      d: U.toSI(s.diameter, DIM.length),
      Ek: U.toSI(ek, DIM.energy),
      E: U.toSI(ek * s.n + s.potential, DIM.energy),
      K: U.toSI(ek * s.n, DIM.energy),
      ledger: U.toSI(ek * s.n + s.potential - s.E0 - s.heat, DIM.energy),
      v2: U.toSI(v2, SPEED2),
      vx2: U.toSI(vx2 / s.n, SPEED2),
      vy2: U.toSI(vy2 / s.n, SPEED2),
      mvx2: U.toSI((s.mass * vx2) / s.n, DIM.energy),
      px: U.toSI(s.mass * px, MOMENTUM),
      py: U.toSI(s.mass * py, MOMENTUM),
      impulse: U.toSI(s.impulse, MOMENTUM),
      impulseSmooth: U.toSI(smoothedImpulse(s), MOMENTUM),
      virialIntegral: U.toSI(s.virialIntegral, ACTION),
      Q: U.toSI(s.heat, DIM.energy),
      perimeter: s.walls === WALLS.periodic ? 0 : U.toSI(4 * s.L, DIM.length),
      walls: s.walls,
      g: U.toSI(gravityActing(s), DIM.acceleration),
      yMean: U.toSI(ySum / s.n, DIM.length),
      attraction: s.attract ? 1 : 0,
      msd: U.toSI(meanSquaredDisplacement(s), DIM.area),
      tMsd: U.toSI(s.time - s.originTime, DIM.time),
    };
  },

  measure(prev, next): Record<string, number> {
    const dt = next.t - prev.t;
    if (!(dt > 0)) return {};
    const P2vir = (next.virialIntegral - prev.virialIntegral) / (dt * next.A);
    // Without walls there is nothing to push on: the virial route is the only pressure.
    if (!(next.perimeter > 0) || next.walls !== prev.walls) return { P2: P2vir, P2vir };
    return {
      P2: pressureFromImpulse(next.impulseSmooth - prev.impulseSmooth, dt, next.perimeter),
      P2wall: pressureFromImpulse(next.impulse - prev.impulse, dt, next.perimeter),
      P2vir,
    };
  },

  reconfigure(s, prev, next) {
    markOrigin(s);
    if (Math.round(next.N) !== s.n) return false;
    if (next.d !== prev.d) return false; // overlapping disks would explode: start afresh
    // A change below that moves the energy (a heater, a piston, new forces) is not heat from
    // the walls: the ledger's reference moves with it.
    const before = kineticEnergy(s) + s.potential;
    if (next.walls !== prev.walls) {
      s.walls = wallMode(next.walls);
      computeForces(s);
    }
    if (next.Tw !== prev.Tw) s.Tw = reducedT(next.Tw);
    if ((next.attraction ?? 0) !== (prev.attraction ?? 0)) {
      // Switching the attraction on or off changes the potential energy, not the velocities.
      s.attract = (next.attraction ?? 0) >= 0.5;
      s.cells = buildCells(s.L, s.n, s.diameter, s.attract);
      computeForces(s);
    }
    if (next.g !== prev.g) {
      s.g = reducedG(next.g);
      computeForces(s);
    }
    if (next.m !== prev.m) {
      // Same temperature, new mass: speeds scale as 1/√m.
      const T = kineticEnergy(s) / s.n;
      s.mass = reducedM(next.m);
      computeForces(s);
      setTemperature(s, T);
    }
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
      s.cells = buildCells(Lnew, s.n, s.diameter, s.attract);
      computeForces(s);
      setTemperature(s, T);
    }
    if (next.T !== prev.T) setTemperature(s, reducedT(next.T));
    s.E0 += kineticEnergy(s) + s.potential - before;
    return true;
  },

  diagnostics(s, p): Diagnostic[] {
    const out = envelopeDiagnostics(PARTICLE_LAB_MANIFEST, p);
    // init's lattice: ⌈√N⌉ sites a side, which must be at least 1.05 d apart.
    if (s.L / Math.ceil(Math.sqrt(s.n)) < 1.05 * s.diameter)
      out.push({
        code: 'crowded',
        severity: 'warning',
        key: 'L',
        message: `${s.n} disks of diameter ${p.d.toPrecision(3)} m have no room to start apart in a box of side ${p.L.toPrecision(3)} m: they start overlapping, and the run is not valid`,
      });
    return out;
  },

  save: (s) => saveParticleLab(s),
  restore: (data, p) => restoreParticleLab(data, p),

  actions: {
    /** Give every particle the same speed in a random direction, keeping the temperature. */
    equalSpeeds(s, _p, rng) {
      const v0 = Math.sqrt(sumV2(s) / s.n);
      for (let i = 0; i < s.n; i++) {
        const a = rng.uniform(0, 2 * Math.PI);
        s.vx[i] = v0 * exact.cos(a);
        s.vy[i] = v0 * exact.sin(a);
      }
    },
    /** Make the left half three times hotter than the right half, keeping the mean temperature. */
    hotLeft(s) {
      const T = kineticEnergy(s) / s.n;
      for (let i = 0; i < s.n; i++) {
        const f = s.x[i]! < s.L / 2 ? Math.sqrt(1.5) : Math.sqrt(0.5);
        s.vx[i]! *= f;
        s.vy[i]! *= f;
      }
      setTemperature(s, T);
    },
    /** Reverse every velocity: the motion retraces its steps (until rounding errors win). */
    /** Start measuring displacements from here. */
    markOrigin(s) {
      markOrigin(s);
    },
    reverse(s) {
      for (let i = 0; i < s.n; i++) {
        s.vx[i] = -s.vx[i]!;
        s.vy[i] = -s.vy[i]!;
      }
    },
  },

  snapshot(s) {
    const hits = Math.min(s.hitCount, HIT_CAPACITY);
    const out = new Float32Array(SNAPSHOT_HEADER + 4 * s.n + 3 * hits);
    out[0] = s.L;
    out[1] = s.n;
    out[2] = kineticEnergy(s) / s.n;
    out[3] = s.walls;
    out[4] = s.diameter;
    out[5] = s.mass;
    out[6] = hits;
    out[7] = s.Tw;
    out[8] = gravityActing(s);
    out[9] = s.attract ? 1 : 0;
    let o = SNAPSHOT_HEADER;
    for (let i = 0; i < s.n; i++) {
      out[o++] = s.x[i]!;
      out[o++] = s.y[i]!;
      out[o++] = s.vx[i]!;
      out[o++] = s.vy[i]!;
    }
    // The most recent hits, oldest first. Reading them consumes them.
    for (let k = s.hitCount - hits; k < s.hitCount; k++) {
      const r = 3 * (k % HIT_CAPACITY);
      out[o++] = s.hits[r]!;
      out[o++] = s.hits[r + 1]!;
      out[o++] = s.hits[r + 2]!;
    }
    s.hitCount = 0;
    return out;
  },
};

/** Header length of a Particle Lab snapshot: [L, n, T, walls, d, m, hits, Tw, g, attraction]. */
export const SNAPSHOT_HEADER = 10;

/** A decoded Particle Lab snapshot, in reduced units (σ_Ar, ε, m_Ar). Arrays are views. */
export interface ParticleSnapshot {
  L: number;
  n: number;
  /** Kinetic temperature T*. */
  T: number;
  walls: WallMode;
  diameter: number;
  mass: number;
  /** Wall temperature T*_w. */
  Tw: number;
  /** Gravitational acceleration acting, reduced. */
  g: number;
  /** Whether the Lennard-Jones attraction is on. */
  attraction: boolean;
  /** (x, y, vx, vy) per particle. */
  particles: Float32Array;
  /** (x, y, momentum delivered) per recent wall hit, oldest first. */
  hits: Float32Array;
}

/** Read a buffer produced by `particleLab.snapshot`. */
export function decodeParticleSnapshot(buf: Float32Array): ParticleSnapshot {
  const n = buf[1]!;
  const hits = buf[6]!;
  const start = SNAPSHOT_HEADER + 4 * n;
  return {
    L: buf[0]!,
    n,
    T: buf[2]!,
    walls: wallMode(buf[3]!),
    diameter: buf[4]!,
    mass: buf[5]!,
    Tw: buf[7]!,
    g: buf[8]!,
    attraction: buf[9]! > 0.5,
    particles: buf.subarray(SNAPSHOT_HEADER, start),
    hits: buf.subarray(start, start + 3 * hits),
  };
}

/**
 * Wall impulse with the momentum in flight apportioned (reduced units). A particle moving
 * towards a wall at distance d, on a wall-to-wall path of length L, will deliver 2m|v| when it
 * arrives; count the fraction (L − d)/L of that now. Between hits this grows at 2mv²/L per
 * particle, so its rate is the kinetic pressure; collisions add the excess (virial) part.
 *
 * Why: raw impulse arrives in discrete hits, so the impulse over a window carries an O(1/T)
 * end effect that makes block averages anti-correlated and error bars several times too large
 * (docs/spikes/phase0.md). The bounded difference from `impulse`, at most Σ 2m(|vx| + |vy|),
 * vanishes from the long-run pressure. (Thermal walls re-emit at a random speed, so there each
 * hit adds a bounded jump that averages out.)
 */
export function smoothedImpulse(s: ParticleLabState): number {
  if (s.walls === WALLS.periodic) return 0;
  let extra = 0;
  const { n, x, y, vx, vy, L } = s;
  for (let i = 0; i < n; i++) {
    const ux = vx[i]!;
    const uy = vy[i]!;
    extra += (2 * Math.abs(ux) * (ux > 0 ? x[i]! : L - x[i]!)) / L;
    extra += (2 * Math.abs(uy) * (uy > 0 ? y[i]! : L - y[i]!)) / L;
  }
  return s.impulse + s.mass * extra;
}

/** Pressure (2D, force per unit length, N/m) from wall impulse accumulated over an interval. */
export function pressureFromImpulse(dImpulse: number, dt: number, perimeter: number): number {
  return dImpulse / (dt * perimeter);
}

/** All particle speeds, m/s (for histograms and statistical tests). */
export function particleSpeeds(s: ParticleLabState): Float64Array {
  const v = new Float64Array(s.n);
  const unit = U.toSI(1, DIM.speed);
  for (let i = 0; i < s.n; i++) v[i] = exact.hypot(s.vx[i]!, s.vy[i]!) * unit;
  return v;
}

/** Total momentum (x, y), kg·m/s. */
export function totalMomentum(s: ParticleLabState): [number, number] {
  let px = 0;
  let py = 0;
  for (let i = 0; i < s.n; i++) {
    px += s.vx[i]!;
    py += s.vy[i]!;
  }
  return [U.toSI(s.mass * px, MOMENTUM), U.toSI(s.mass * py, MOMENTUM)];
}

/**
 * Theory lines for the Particle Lab's pressure (2D, N/m), given SI N, T, A and optionally the
 * particle diameter d (default σ_Ar):
 * - ideal: the ideal gas law, P = N k_B T / A (through the equation registry);
 * - corrected: with the second-virial correction, P = (N k_B T / A)(1 + B₂ N / A) with
 *   B₂ = d² B₂*(k_B T / ε): for WCA disks the excluded area, accurate to about 0.5 % at the
 *   lab's densities; with `attraction`, the truncated Lennard-Jones B₂, negative below its
 *   Boyle temperature. The particle mass does not enter.
 */
export function particleLabPressureTheory(v: {
  N: number;
  T: number;
  A: number;
  d?: number;
  attraction?: boolean;
}): {
  ideal: number;
  corrected: number;
} {
  const ideal = idealGasLaw2d.solveFor('P', { N: v.N, T: v.T, A: v.A });
  const d = (v.d ?? ARGON.sigma) / ARGON.sigma;
  const density = v.N / U.fromSI(v.A, DIM.area);
  const Tstar = U.fromSI(v.T, DIM.temperature);
  const B2 =
    d * d * (v.attraction ? ljSecondVirial(Tstar, 2, LJ_CUTOFF) : wcaSecondVirial2d(Tstar));
  return { ideal, corrected: ideal * (1 + B2 * density) };
}
