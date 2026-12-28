/**
 * Piston Lab (architecture §4.1, curriculum 2.1–2.6): the Particle Lab's gas in a cylinder.
 *
 * The same physics as the Particle Lab (WCA disks, velocity Verlet, reduced argon units), in a
 * box of fixed width whose top is a **piston** and which an optional **partition** divides:
 *
 * - Piston: a horizontal wall at height Y. When the target height H changes, it glides there at
 *   a set speed u. A particle hitting it reflects in the piston's frame (v_y → 2U − v_y), so
 *   the piston does work on the gas collision by collision; that work is tallied as **W**.
 * - Fixed walls (left, right, bottom): reflecting, or thermal at T_w; thermal walls tally the
 *   **heat** Q they give the gas.
 * - Partition at x = W/2: none, adiabatic (reflecting), diathermal, or a demon's door. A
 *   diathermal partition is a thin wall with a small heat capacity of its own: a particle that
 *   hits it leaves with a velocity drawn at the wall's temperature, and the wall's energy changes
 *   by the opposite amount. Heat passes from the hotter chamber to the colder one through it. The
 *   action `removePartition` takes it away (free expansion, mixing), once no pair across it is
 *   within the force cutoff, so that no interaction switches on and the first law holds.
 * - Maxwell's demon (curriculum 6.3): a frictionless door in the partition. For every particle
 *   that arrives the demon records one bit — fast (kinetic energy above k_B·T_d) or slow — and
 *   lets fast ones through from the left and slow ones from the right; the rest bounce. The
 *   right chamber warms and the left cools with no work done. It opens only when the particle
 *   touches no neighbour on either side, so no energy appears from the cut forces. Observables
 *   compare the gas's entropy change with the cost of erasing the demon's records as full bits
 *   (Landauer's k_B ln 2 each).
 * - Two species (colours, and optionally masses), one per chamber.
 *
 * Energy ledger: E_gas + E_partition changes by exactly Q + W, up to integrator error.
 *
 * This is a separate engine from the Particle Lab so that Unit 1's tested pressure
 * measurements (square box, fixed walls) stay as they are. The force loop is the Particle
 * Lab's, for a rectangle and with pairs on opposite sides of a closed partition skipped.
 */

import type { Diagnostic, EngineV2, ParamSchema } from '@simengr/kernel';
import {
  ARGON,
  StateReader,
  envelopeDiagnostics,
  exact,
  expectSize,
  packState,
  reducedUnits,
} from '@simengr/kernel';
import { DIM, dim } from '@simengr/kernel';
import type { Rng } from '@simengr/kernel';
import { WCA_CUTOFF } from '@simengr/equations/models/virial';
import { k_B, m_u } from '@simengr/kernel/constants';
import { PISTON_LAB_MANIFEST } from './manifest.js';

const U = reducedUnits(ARGON);
const KB = k_B.value;
const MOMENTUM = dim({ kg: 1, m: 1, s: -1 });

/** Width of the cylinder, reduced (σ). */
export const PISTON_LAB_WIDTH = 60;
/** Highest piston position, reduced (σ): the cell list covers up to here. */
const H_MAX = 100;
const H_MIN = 20;

export const PARTITION = { none: 0, adiabatic: 1, diathermal: 2, demon: 3 } as const;
export const PISTON_WALLS = { reflecting: 0, thermal: 1 } as const;
/** Heat capacity of the diathermal partition, in units of k_B (a thin metal foil, roughly). */
const PARTITION_HEAT_CAPACITY = 40;

export interface PistonLabParams extends Record<string, number> {
  N: number;
  /** Start temperature (left chamber, or the whole gas), K. */
  T: number;
  /** Start temperature of the right chamber, K. */
  T2: number;
  /** Piston target height, m. */
  H: number;
  /** Piston speed, m/s. */
  u: number;
  walls: number;
  Tw: number;
  partition: number;
  /** 1: gas only in the left chamber at the start. */
  leftOnly: number;
  /** 1: the right chamber holds a second species. */
  species: number;
  /** Mass of species A, kg. */
  m: number;
  /** Mass of species B, kg. */
  mB: number;
  /** Demon's threshold: a particle is "fast" if its kinetic energy exceeds k_B·Td, K. */
  Td: number;
}

/**
 * The inputs (P2-D3): the piston's target height and speed, and the demon's threshold. Each
 * mirrors the param of the same name; none sets the timestep, so a host may change them
 * between any two steps.
 */
export interface PistonLabInputs extends Record<string, number> {
  H: number;
  u: number;
  Td: number;
}

const L = (sigma: number) => U.toSI(sigma, DIM.length);

export const pistonLabParams: ParamSchema<PistonLabParams> = {
  N: {
    key: 'N',
    quantity: 'N',
    min: 4,
    max: 400,
    default: 120,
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
    label: 'Start temperature',
    unit: 'K',
  },
  T2: {
    key: 'T2',
    quantity: 'T',
    min: 30,
    max: 1200,
    default: 300,
    scale: 'log',
    label: 'Start temperature, right chamber',
    symbol: 'T_2',
    unit: 'K',
    relevantWhen: { key: 'partition', values: [PARTITION.adiabatic, PARTITION.diathermal] },
  },
  H: {
    key: 'H',
    quantity: 'L',
    min: L(H_MIN),
    max: L(H_MAX),
    default: L(60),
    label: 'Piston height',
    symbol: 'H',
    unit: 'nm',
  },
  u: {
    key: 'u',
    quantity: 'v',
    min: 1,
    max: 300,
    default: 10,
    scale: 'log',
    label: 'Piston speed',
    symbol: 'u',
    unit: 'm/s',
  },
  walls: {
    key: 'walls',
    min: 0,
    max: 1,
    default: PISTON_WALLS.reflecting,
    integer: true,
    label: 'Cylinder walls',
    options: [
      { value: PISTON_WALLS.reflecting, label: 'Insulating (adiabatic)' },
      { value: PISTON_WALLS.thermal, label: 'Thermal (at Tw)' },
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
    relevantWhen: { key: 'walls', values: [PISTON_WALLS.thermal] },
  },
  partition: {
    key: 'partition',
    min: 0,
    max: PARTITION.demon,
    default: PARTITION.none,
    integer: true,
    label: 'Partition',
    options: [
      { value: PARTITION.none, label: 'None' },
      { value: PARTITION.adiabatic, label: 'Insulating' },
      { value: PARTITION.diathermal, label: 'Conducting (diathermal)' },
      { value: PARTITION.demon, label: 'A door kept by Maxwell’s demon' },
    ],
  },
  leftOnly: {
    key: 'leftOnly',
    min: 0,
    max: 1,
    default: 0,
    integer: true,
    label: 'Gas starts',
    options: [
      { value: 0, label: 'Everywhere' },
      { value: 1, label: 'Left chamber only' },
    ],
  },
  species: {
    key: 'species',
    min: 0,
    max: 1,
    default: 0,
    integer: true,
    label: 'Gases',
    options: [
      { value: 0, label: 'One gas' },
      { value: 1, label: 'Two gases (left A, right B)' },
    ],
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
  mB: {
    key: 'mB',
    quantity: 'm',
    min: 4 * m_u.value,
    max: 132 * m_u.value,
    default: ARGON.mass,
    scale: 'log',
    label: 'Mass of gas B',
    symbol: 'm_B',
    unit: 'u',
    relevantWhen: { key: 'species', values: [1] },
  },
  Td: {
    key: 'Td',
    quantity: 'T',
    min: 30,
    max: 1200,
    default: 300,
    scale: 'log',
    label: 'Demon’s threshold (fast above k_B T_d)',
    symbol: 'T_d',
    unit: 'K',
    relevantWhen: { key: 'partition', values: [PARTITION.demon] },
  },
};

const HIT_CAPACITY = 64;

export interface PistonLabState {
  n: number;
  /** Piston height and target, reduced. */
  Y: number;
  target: number;
  /** Piston speed magnitude, reduced. */
  speed: number;
  /** Piston velocity this step (+ up), reduced. */
  U: number;
  walls: number;
  Tw: number;
  /** Partition mode while closed; `open` once removed. */
  partition: number;
  open: boolean;
  /**
   * Removal asked for, but a pair across the partition is within the force cutoff: the
   * partition stays until none is, so no interaction switches on (see `removePartition`).
   */
  opening: boolean;
  /** Energy of the diathermal partition, reduced (k_B T_p × its heat capacity). */
  Ep: number;
  x: Float64Array;
  y: Float64Array;
  vx: Float64Array;
  vy: Float64Array;
  fx: Float64Array;
  fy: Float64Array;
  mass: Float64Array;
  species: Uint8Array;
  potential: number;
  time: number;
  /** Heat from the thermal walls into the gas, reduced. */
  heat: number;
  /** Work done by the piston on the gas, reduced. */
  work: number;
  /** Energy the partition has given the left and right gas, reduced. */
  qLeft: number;
  qRight: number;
  /** Momentum delivered to the piston, reduced. */
  pistonImpulse: number;
  steps: number;
  cells: { ncx: number; ncy: number; size: number; rc: number; head: Int32Array; next: Int32Array };
  hits: Float64Array;
  hitCount: number;
  /** Energy at the start (gas + partition), reduced: the ledger's reference. */
  E0: number;
  /** The partition's energy at the start, reduced. */
  Ep0: number;
  /** Demon: threshold kinetic energy (reduced), records taken and particles let through. */
  demonE: number;
  bits: number;
  passes: number;
  /** Ideal-gas entropy of the two chambers at the start, in units of k_B. */
  S0: number;
}

export interface PistonLabObservables extends Record<string, number> {
  t: number;
  N: number;
  /** Temperature of the whole gas, K. */
  T: number;
  /** Temperatures of the gas left and right of the middle, K. */
  TL: number;
  TR: number;
  /** Particles left of the middle. */
  NL: number;
  /** Fraction of species A that is in the left half (1 at the start of a mixing run). */
  fAL: number;
  /** Area under the piston, m². */
  A: number;
  /** Piston height, m. */
  Y: number;
  /** Gas energy (kinetic + potential), J. */
  E: number;
  /** Partition's energy relative to its start, J. */
  Ep: number;
  /** Cumulative heat from the thermal walls into the gas, J. */
  Q: number;
  /** Cumulative work done on the gas by the piston, J. */
  W: number;
  /**
   * Cumulative energy the conducting partition has taken from the left gas, J. Once the
   * partition's own energy settles this is the heat passed to the right gas; during a
   * transient it includes energy stored in the partition.
   */
  Qpart: number;
  /** Change in gas + partition energy since the start, J. */
  dE: number;
  /** dE − Q − W: zero up to integrator error (the first law). */
  ledger: number;
  /** Cumulative momentum delivered to the piston, kg·m/s. */
  pistonImpulse: number;
  /** Width of the piston, m. */
  width: number;
  /** Partition: 0 none or removed, 1 insulating, 2 conducting. */
  partition: number;
  /** Partition temperature, K (NaN unless conducting). */
  Tp: number;
  /** Demon: particles measured at the door (one bit each) and particles let through. */
  bits: number;
  passes: number;
  /** Ideal-gas entropy change of the gas since the start, J/K (N_s k[ln T_s + ln(A_s/N_s)] per chamber). */
  dSgas: number;
  /**
   * Cost of erasing the demon's records as full bits: bits × k_B ln 2, J/K. The least cost is
   * the records' Shannon entropy, which is lower if they are biased or correlated.
   */
  Sdemon: number;
}

const reducedT = (T: number) => U.fromSI(T, DIM.temperature);
const reducedLen = (x: number) => U.fromSI(x, DIM.length);
const reducedM = (m: number) => U.fromSI(m, DIM.mass);
const reducedV = (v: number) => U.fromSI(v, DIM.speed);

function buildCells(capacity: number) {
  const rc = WCA_CUTOFF;
  const ncx = Math.floor(PISTON_LAB_WIDTH / rc);
  const size = PISTON_LAB_WIDTH / ncx;
  const ncy = Math.ceil(H_MAX / size) + 1;
  return { ncx, ncy, size, rc, head: new Int32Array(ncx * ncy), next: new Int32Array(capacity) };
}

const closed = (s: PistonLabState) => !s.open && s.partition !== PARTITION.none;

function computeForces(s: PistonLabState): void {
  const { n, x, y, fx, fy } = s;
  const { ncx, ncy, size, head, next, rc } = s.cells;
  const rc2 = rc * rc;
  const mid = PISTON_LAB_WIDTH / 2;
  const split = closed(s);
  head.fill(-1);
  for (let i = 0; i < n; i++) {
    const cx = Math.min(ncx - 1, Math.max(0, Math.floor(x[i]! / size)));
    const cy = Math.min(ncy - 1, Math.max(0, Math.floor(y[i]! / size)));
    const c = cy * ncx + cx;
    next[i] = head[c]!;
    head[c] = i;
  }
  fx.fill(0, 0, n);
  fy.fill(0, 0, n);
  let pot = 0;
  for (let i = 0; i < n; i++) {
    const xi = x[i]!;
    const yi = y[i]!;
    const left = xi < mid;
    const cx = Math.min(ncx - 1, Math.max(0, Math.floor(xi / size)));
    const cy = Math.min(ncy - 1, Math.max(0, Math.floor(yi / size)));
    let fxi = 0;
    let fyi = 0;
    for (let oy = -1; oy <= 1; oy++) {
      const ny = cy + oy;
      if (ny < 0 || ny >= ncy) continue;
      for (let ox = -1; ox <= 1; ox++) {
        const nx = cx + ox;
        if (nx < 0 || nx >= ncx) continue;
        for (let j = head[ny * ncx + nx]!; j !== -1; j = next[j]!) {
          if (j <= i) continue;
          if (split && x[j]! < mid !== left) continue; // the partition is between them
          const dx = xi - x[j]!;
          const dy = yi - y[j]!;
          const r2 = dx * dx + dy * dy;
          if (r2 >= rc2) continue;
          const inv2 = 1 / r2;
          const inv6 = inv2 * inv2 * inv2;
          const fr = (24 * inv6 * (2 * inv6 - 1)) / r2;
          fxi += fr * dx;
          fyi += fr * dy;
          fx[j]! -= fr * dx;
          fy[j]! -= fr * dy;
          pot += 4 * inv6 * (inv6 - 1) + 1;
        }
      }
    }
    fx[i]! += fxi;
    fy[i]! += fyi;
  }
  s.potential = pot;
}

/** Whether a disk at (px, py) would touch any particle other than i on the given side. */
function touches(s: PistonLabState, i: number, px: number, py: number, left: boolean): boolean {
  const mid = PISTON_LAB_WIDTH / 2;
  const rc2 = s.cells.rc * s.cells.rc;
  for (let j = 0; j < s.n; j++) {
    if (j === i || s.x[j]! < mid !== left) continue;
    const dx = px - s.x[j]!;
    const dy = py - s.y[j]!;
    if (dx * dx + dy * dy < rc2) return true;
  }
  return false;
}

/**
 * Whether any pair on opposite sides of the partition is within the force cutoff, so that
 * removing the partition would switch on its interaction. The partition reflects particle
 * centres, so two disks can sit almost on top of each other across it.
 */
function straddles(s: PistonLabState): boolean {
  const mid = PISTON_LAB_WIDTH / 2;
  const rc = s.cells.rc;
  const rc2 = rc * rc;
  for (let i = 0; i < s.n; i++) {
    const xi = s.x[i]!;
    if (xi >= mid || mid - xi >= rc) continue;
    for (let j = 0; j < s.n; j++) {
      const xj = s.x[j]!;
      if (xj < mid || xj - mid >= rc) continue;
      const dx = xi - xj;
      const dy = s.y[i]! - s.y[j]!;
      if (dx * dx + dy * dy < rc2) return true;
    }
  }
  return false;
}

/** Ideal-gas entropy of the two chambers, in units of k_B (up to a constant). */
function chamberEntropy(s: PistonLabState): number {
  const area = (PISTON_LAB_WIDTH / 2) * s.Y;
  let S = 0;
  for (const side of [-1, 1]) {
    const { k, count } = kinetic(s, 0, s.n, side);
    if (count > 0) S += count * (exact.log(k / count) + exact.log(area / count));
  }
  return S;
}

function kinetic(s: PistonLabState, from = 0, to = s.n, side = 0): { k: number; count: number } {
  const mid = PISTON_LAB_WIDTH / 2;
  let k = 0;
  let count = 0;
  for (let i = from; i < to; i++) {
    if (side < 0 && s.x[i]! >= mid) continue;
    if (side > 0 && s.x[i]! < mid) continue;
    k += 0.5 * s.mass[i]! * (s.vx[i]! * s.vx[i]! + s.vy[i]! * s.vy[i]!);
    count++;
  }
  return { k, count };
}

function gasEnergy(s: PistonLabState): number {
  return kinetic(s).k + s.potential;
}

function recordHit(s: PistonLabState, x: number, y: number, dp: number): void {
  const k = 3 * (s.hitCount % HIT_CAPACITY);
  s.hits[k] = x;
  s.hits[k + 1] = y;
  s.hits[k + 2] = dp;
  s.hitCount++;
}

/** Flux-weighted normal speed leaving a wall at temperature T (see the Particle Lab). */
function emitNormal(rng: Rng, T: number, m: number): number {
  return Math.sqrt((-2 * T * exact.log(1 - rng.next())) / m);
}

/**
 * A particle crossed a fixed wall whose inward normal is +1 or −1 along one axis. Reflect it,
 * or re-emit it at T_w (adding the energy change to the heat tally). Writes the corrected
 * coordinate into `coord[i]`.
 *
 * It writes rather than returns the coordinate: a number returned from a call that V8 does not
 * inline is boxed, and the variable it lands in in `step` then boxed every particle's
 * coordinate, 32 bytes per particle per step. Same arithmetic, same numbers.
 */
function fixedWall(
  s: PistonLabState,
  rng: Rng,
  i: number,
  normal: Float64Array,
  tangential: Float64Array,
  over: number,
  wallPos: number,
  inward: 1 | -1,
  thermal: boolean,
  coord: Float64Array,
): void {
  const m = s.mass[i]!;
  const vin = Math.abs(normal[i]!);
  let vout = vin;
  if (thermal) {
    const before = normal[i]! ** 2 + tangential[i]! ** 2;
    vout = emitNormal(rng, s.Tw, m);
    tangential[i] = Math.sqrt(s.Tw / m) * rng.normal();
    s.heat += 0.5 * m * (vout * vout + tangential[i]! ** 2 - before);
  }
  normal[i] = inward * vout;
  const back = Math.min(over * (vin > 0 ? vout / vin : 0), 0.5);
  coord[i] = wallPos + inward * back;
}

/** Reduced timestep: the Particle Lab's, for the lightest species and hottest temperature. */
function reducedTimestep(p: PistonLabParams): number {
  const hottest = Math.max(
    1,
    reducedT(p.T),
    p.partition !== PARTITION.none ? reducedT(p.T2) : 0,
    p.walls === PISTON_WALLS.thermal ? reducedT(p.Tw) : 0,
  );
  const lightest = Math.min(reducedM(p.m), p.species ? reducedM(p.mB) : Infinity);
  // 0.003 rather than the Particle Lab's 0.004: compression heats the gas above its start.
  return (0.003 * Math.sqrt(lightest)) / Math.sqrt(2 * hottest);
}

function setRegionTemperature(s: PistonLabState, from: number, to: number, Tstar: number): void {
  let k = 0;
  for (let i = from; i < to; i++) k += 0.5 * s.mass[i]! * (s.vx[i]! ** 2 + s.vy[i]! ** 2);
  const count = to - from;
  if (count <= 0 || k <= 0) return;
  const f = Math.sqrt((Tstar * count) / k);
  for (let i = from; i < to; i++) {
    s.vx[i]! *= f;
    s.vy[i]! *= f;
  }
}

/** Place particles [from, to) on a jittered lattice in the rectangle [x0, x1] × [0, Y]. */
function placeLattice(
  s: PistonLabState,
  rng: Rng,
  from: number,
  to: number,
  x0: number,
  x1: number,
  Y: number,
): void {
  const count = to - from;
  if (count <= 0) return;
  const w = x1 - x0 - 1;
  const h = Y - 1;
  const cols = Math.max(1, Math.ceil(Math.sqrt((count * w) / h)));
  const rows = Math.ceil(count / cols);
  const gx = w / cols;
  const gy = h / rows;
  const jx = Math.max(0, (gx - 1.05) / 2);
  const jy = Math.max(0, (gy - 1.05) / 2);
  const slots = Array.from({ length: cols * rows }, (_, k) => k);
  for (let k = slots.length - 1; k > 0; k--) {
    const j = rng.int(k + 1);
    [slots[k], slots[j]] = [slots[j]!, slots[k]!];
  }
  for (let k = 0; k < count; k++) {
    const slot = slots[k]!;
    const i = from + k;
    s.x[i] = x0 + 0.5 + (0.5 + (slot % cols)) * gx + rng.uniform(-jx, jx);
    s.y[i] = 0.5 + (0.5 + Math.floor(slot / cols)) * gy + rng.uniform(-jy, jy);
    s.vx[i] = rng.normal() / Math.sqrt(s.mass[i]!);
    s.vy[i] = rng.normal() / Math.sqrt(s.mass[i]!);
  }
}

/** Set what the inputs control: the piston's target and speed, and the demon's threshold. */
function setControls(s: PistonLabState, H: number, u: number, Td: number): void {
  s.demonE = reducedT(Td);
  s.target = Math.min(H_MAX, Math.max(H_MIN, reducedLen(H)));
  s.speed = reducedV(u);
}

/** The layout `savePistonLab` writes; a change of layout gets a new number. */
const SAVE_LAYOUT = 1;

/**
 * The state as numbers (P4-D3): the piston, the walls and the partition, every particle's
 * position, velocity, force, mass and species, the running totals, the recent wall hits a
 * snapshot has not yet handed over, the ledger's references and the demon's tallies. The cell
 * list is rebuilt: its sizes are fixed, and its contents are scratch that every force
 * evaluation refills.
 */
export function savePistonLab(s: PistonLabState): Float64Array {
  return packState(SAVE_LAYOUT, [
    s.n,
    s.Y,
    s.target,
    s.speed,
    s.U,
    s.walls,
    s.Tw,
    s.partition,
    s.open,
    s.opening,
    s.Ep,
    s.x,
    s.y,
    s.vx,
    s.vy,
    s.fx,
    s.fy,
    s.mass,
    s.species,
    s.potential,
    s.time,
    s.heat,
    s.work,
    s.qLeft,
    s.qRight,
    s.pistonImpulse,
    s.steps,
    s.hits,
    s.hitCount,
    s.E0,
    s.Ep0,
    s.demonE,
    s.bits,
    s.passes,
    s.S0,
  ]);
}

/** A state rebuilt from `savePistonLab`'s numbers, under the params it was saved with. */
export function restorePistonLab(data: Float64Array, p: PistonLabParams): PistonLabState {
  const r = new StateReader(data, SAVE_LAYOUT, 'piston-lab');
  const n = r.integer(1);
  expectSize('piston-lab', 'N', n, Math.round(p.N));
  // The same order of fields as `init`, so V8 gives both states one shape.
  const s: PistonLabState = {
    n,
    Y: r.number(),
    target: r.number(),
    speed: r.number(),
    U: r.number(),
    walls: r.integer(),
    Tw: r.number(),
    partition: r.integer(),
    open: r.boolean(),
    opening: r.boolean(),
    Ep: r.number(),
    x: r.float64(n),
    y: r.float64(n),
    vx: r.float64(n),
    vy: r.float64(n),
    fx: r.float64(n),
    fy: r.float64(n),
    mass: r.float64(n),
    species: r.into(new Uint8Array(n)),
    potential: r.number(),
    time: r.number(),
    heat: r.number(),
    work: r.number(),
    qLeft: r.number(),
    qRight: r.number(),
    pistonImpulse: r.number(),
    steps: r.integer(0),
    cells: buildCells(n),
    hits: r.float64(3 * HIT_CAPACITY),
    hitCount: r.integer(0),
    E0: r.number(),
    Ep0: r.number(),
    demonE: r.number(),
    bits: r.number(),
    passes: r.number(),
    S0: r.number(),
  };
  r.end();
  return s;
}

export const pistonLab: EngineV2<
  PistonLabParams,
  PistonLabInputs,
  PistonLabState,
  PistonLabObservables
> = {
  id: 'piston-lab',
  title: 'Piston Lab',
  params: pistonLabParams,
  manifest: PISTON_LAB_MANIFEST,
  cumulative: ['Q', 'W', 'Qpart', 'pistonImpulse', 'bits', 'passes'],

  init(p, rng) {
    const n = Math.round(p.N);
    const Y = Math.min(H_MAX, Math.max(H_MIN, reducedLen(p.H)));
    const s: PistonLabState = {
      n,
      Y,
      target: Y,
      speed: reducedV(p.u),
      U: 0,
      walls: p.walls,
      Tw: reducedT(p.Tw),
      partition: p.partition,
      open: false,
      opening: false,
      Ep: 0,
      x: new Float64Array(n),
      y: new Float64Array(n),
      vx: new Float64Array(n),
      vy: new Float64Array(n),
      fx: new Float64Array(n),
      fy: new Float64Array(n),
      mass: new Float64Array(n),
      species: new Uint8Array(n),
      potential: 0,
      time: 0,
      heat: 0,
      work: 0,
      qLeft: 0,
      qRight: 0,
      pistonImpulse: 0,
      steps: 0,
      cells: buildCells(n),
      hits: new Float64Array(3 * HIT_CAPACITY),
      hitCount: 0,
      E0: 0,
      Ep0: 0,
      demonE: reducedT(p.Td ?? 300),
      bits: 0,
      passes: 0,
      S0: 0,
    };
    const mid = PISTON_LAB_WIDTH / 2;
    const split = p.partition !== PARTITION.none || p.species === 1 || p.leftOnly === 1;
    const nLeft = p.leftOnly === 1 ? n : split ? Math.round(n / 2) : n;
    const mA = reducedM(p.m);
    const mB = p.species === 1 ? reducedM(p.mB) : mA;
    for (let i = 0; i < n; i++) {
      const b = i >= nLeft && p.species === 1;
      s.species[i] = b ? 1 : 0;
      s.mass[i] = b ? mB : mA;
    }
    if (split) {
      placeLattice(s, rng, 0, nLeft, 0, mid, Y);
      placeLattice(s, rng, nLeft, n, mid, PISTON_LAB_WIDTH, Y);
      setRegionTemperature(s, 0, nLeft, reducedT(p.T));
      const ownT2 = p.partition === PARTITION.adiabatic || p.partition === PARTITION.diathermal;
      const Tright = ownT2 ? p.T2 : p.T;
      setRegionTemperature(s, nLeft, n, reducedT(Tright));
    } else {
      placeLattice(s, rng, 0, n, 0, PISTON_LAB_WIDTH, Y);
      setRegionTemperature(s, 0, n, reducedT(p.T));
    }
    if (p.partition === PARTITION.diathermal) {
      const Tp = nLeft === n ? reducedT(p.T) : (reducedT(p.T) + reducedT(p.T2)) / 2;
      s.Ep = PARTITION_HEAT_CAPACITY * Tp;
    }
    computeForces(s);
    s.Ep0 = s.Ep;
    s.E0 = gasEnergy(s) + s.Ep;
    s.S0 = chamberEntropy(s);
    return s;
  },

  timestep(p) {
    return U.toSI(reducedTimestep(p), DIM.time);
  },

  step(s, _p, dtSI, rng) {
    const dt = U.fromSI(dtSI, DIM.time);
    const { n, x, y, vx, vy, fx, fy, mass } = s;
    const h = 0.5 * dt;
    // Move the piston towards its target.
    const gap = s.target - s.Y;
    const reach = s.speed * dt;
    const move = Math.abs(gap) <= reach ? gap : Math.sign(gap) * reach;
    s.U = dt > 0 ? move / dt : 0;
    // Land exactly on the target (Y + (target − Y) can miss it by a rounding error).
    s.Y = Math.abs(gap) <= reach ? s.target : s.Y + move;
    // A piston moving down sweeps out area: the work it does shows up in the collisions below.
    const Y = s.Y;
    const W = PISTON_LAB_WIDTH;
    const mid = W / 2;
    const split = closed(s);
    const thermal = s.walls === PISTON_WALLS.thermal;
    for (let i = 0; i < n; i++) {
      const invM = 1 / mass[i]!;
      vx[i]! += h * fx[i]! * invM;
      vy[i]! += h * fy[i]! * invM;
      const xOld = x[i]!;
      let xi = xOld + dt * vx[i]!;
      let yi = y[i]! + dt * vy[i]!;
      // Left and right walls.
      if (xi < 0) {
        fixedWall(s, rng, i, vx, vy, -xi, 0, 1, thermal, x);
        xi = x[i]!;
        recordHit(s, 0, yi, mass[i]! * 2 * Math.abs(vx[i]!));
      } else if (xi > W) {
        fixedWall(s, rng, i, vx, vy, xi - W, W, -1, thermal, x);
        xi = x[i]!;
        recordHit(s, W, yi, mass[i]! * 2 * Math.abs(vx[i]!));
      }
      // The partition.
      if (split && xOld < mid !== xi < mid) {
        const fromLeft = xOld < mid;
        if (s.partition === PARTITION.diathermal) {
          const before = 0.5 * mass[i]! * (vx[i]! ** 2 + vy[i]! ** 2);
          const Tp = s.Ep / PARTITION_HEAT_CAPACITY;
          const vout = emitNormal(rng, Tp, mass[i]!);
          const vt = Math.sqrt(Tp / mass[i]!) * rng.normal();
          const after = 0.5 * mass[i]! * (vout * vout + vt * vt);
          const dE = after - before;
          if (dE < s.Ep) {
            s.Ep -= dE;
            if (fromLeft) s.qLeft += dE;
            else s.qRight += dE;
            const over = Math.abs(xi - mid) * (Math.abs(vx[i]!) > 0 ? vout / Math.abs(vx[i]!) : 0);
            vx[i] = fromLeft ? -vout : vout;
            vy[i] = vt;
            xi = fromLeft ? mid - Math.min(over, 0.5) : mid + Math.min(over, 0.5);
          } else {
            vx[i] = -vx[i]!;
            xi = 2 * mid - xi;
          }
        } else if (s.partition === PARTITION.demon) {
          s.bits++;
          const fast = 0.5 * mass[i]! * (vx[i]! ** 2 + vy[i]! ** 2) > s.demonE;
          const open =
            fast === fromLeft &&
            !touches(s, i, xOld, y[i]!, fromLeft) &&
            !touches(s, i, xi, yi, !fromLeft);
          if (open) s.passes++;
          else {
            vx[i] = -vx[i]!;
            xi = 2 * mid - xi;
          }
        } else {
          vx[i] = -vx[i]!;
          xi = 2 * mid - xi;
        }
        recordHit(s, mid, yi, 0);
      }
      // Bottom wall.
      if (yi < 0) {
        fixedWall(s, rng, i, vy, vx, -yi, 0, 1, thermal, y);
        yi = y[i]!;
        recordHit(s, xi, 0, mass[i]! * 2 * Math.abs(vy[i]!));
      }
      // The piston: reflect in its frame. Covers particles it has overtaken on its way down.
      if (yi > Y) {
        const before = vy[i]!;
        const rel = before - s.U;
        const after = s.U - Math.abs(rel);
        vy[i] = after;
        s.work += 0.5 * mass[i]! * (after * after - before * before);
        const dp = mass[i]! * (before - after);
        s.pistonImpulse += dp;
        recordHit(s, xi, Y, dp);
        yi = Math.max(0, Y - Math.min(yi - Y, 0.5));
      }
      x[i] = xi;
      y[i] = yi;
    }
    computeForces(s);
    // A removal waiting for the pairs across the partition to part: with none within the
    // cutoff, opening changes no force and no energy, so the forces just computed stand.
    if (s.opening && !straddles(s)) {
      s.opening = false;
      s.open = true;
    }
    for (let i = 0; i < n; i++) {
      const invM = 1 / mass[i]!;
      vx[i]! += h * fx[i]! * invM;
      vy[i]! += h * fy[i]! * invM;
    }
    s.time += dt;
    s.steps++;
  },

  observe(s) {
    const mid = PISTON_LAB_WIDTH / 2;
    const all = kinetic(s);
    const left = kinetic(s, 0, s.n, -1);
    const right = kinetic(s, 0, s.n, 1);
    let nA = 0;
    let nAL = 0;
    for (let i = 0; i < s.n; i++) {
      if (s.species[i] === 0) {
        nA++;
        if (s.x[i]! < mid) nAL++;
      }
    }
    const E = all.k + s.potential;
    const dE = E + s.Ep - s.E0;
    const Ts = (k: number, c: number) => (c > 0 ? U.toSI(k / c, DIM.temperature) : NaN);
    return {
      t: U.toSI(s.time, DIM.time),
      N: s.n,
      T: Ts(all.k, all.count),
      TL: Ts(left.k, left.count),
      TR: Ts(right.k, right.count),
      NL: left.count,
      fAL: nA > 0 ? nAL / nA : NaN,
      A: U.toSI(PISTON_LAB_WIDTH * s.Y, DIM.area),
      Y: U.toSI(s.Y, DIM.length),
      E: U.toSI(E, DIM.energy),
      Ep: U.toSI(s.Ep - s.Ep0, DIM.energy),
      Q: U.toSI(s.heat, DIM.energy),
      W: U.toSI(s.work, DIM.energy),
      Qpart: U.toSI(-s.qLeft, DIM.energy),
      dE: U.toSI(dE, DIM.energy),
      ledger: U.toSI(dE - s.heat - s.work, DIM.energy),
      pistonImpulse: U.toSI(s.pistonImpulse, MOMENTUM),
      width: U.toSI(PISTON_LAB_WIDTH, DIM.length),
      partition: closed(s) ? s.partition : 0,
      Tp:
        closed(s) && s.partition === PARTITION.diathermal
          ? U.toSI(s.Ep / PARTITION_HEAT_CAPACITY, DIM.temperature)
          : NaN,
      bits: s.bits,
      passes: s.passes,
      dSgas: KB * (chamberEntropy(s) - s.S0),
      Sdemon: KB * s.bits * Math.LN2,
    };
  },

  measure(prev, next): Record<string, number> {
    const dt = next.t - prev.t;
    if (!(dt > 0)) return {};
    return { P2: (next.pistonImpulse - prev.pistonImpulse) / (dt * next.width) };
  },

  reconfigure(s, prev, next) {
    for (const k of ['N', 'T', 'T2', 'partition', 'leftOnly', 'species', 'm', 'mB'] as const) {
      if (prev[k] !== next[k]) return false;
    }
    setControls(s, next.H, next.u, next.Td ?? 300);
    s.walls = next.walls;
    s.Tw = reducedT(next.Tw);
    return true;
  },

  applyInputs(s, inputs) {
    setControls(s, inputs.H, inputs.u, inputs.Td);
  },

  diagnostics(s, p): Diagnostic[] {
    // The inputs in effect, from the state: a host may have changed them since the params.
    return envelopeDiagnostics(PISTON_LAB_MANIFEST, p, {
      H: U.toSI(s.target, DIM.length),
      u: U.toSI(s.speed, DIM.speed),
      Td: U.toSI(s.demonE, DIM.temperature),
    });
  },

  save: (s) => savePistonLab(s),
  restore: (data, p) => restorePistonLab(data, p),

  actions: {
    /**
     * Take the partition away: the gas can now spread through the whole cylinder. If a pair
     * across the partition is within the force cutoff, taking it away now would switch on
     * their interaction, a jump in energy that is neither heat nor work (and can be huge, since
     * the partition lets disks overlap across it). So the partition goes at the end of the
     * first step at which no such pair remains, usually at once.
     */
    removePartition(s) {
      if (s.open || s.partition === PARTITION.none) return;
      if (straddles(s)) {
        s.opening = true;
        return;
      }
      s.open = true;
      computeForces(s);
    },
  },

  snapshot(s) {
    const hits = Math.min(s.hitCount, HIT_CAPACITY);
    const out = new Float32Array(PISTON_SNAPSHOT_HEADER + 5 * s.n + 3 * hits);
    const all = kinetic(s);
    out[0] = PISTON_LAB_WIDTH;
    out[1] = s.Y;
    out[2] = s.n;
    out[3] = s.walls;
    out[4] = closed(s) ? s.partition : 0;
    out[5] = hits;
    out[6] = s.Tw;
    out[7] = H_MAX;
    out[8] = all.k / s.n;
    out[9] = s.target;
    out[10] =
      closed(s) && s.partition === PARTITION.diathermal ? s.Ep / PARTITION_HEAT_CAPACITY : 0;
    out[11] = s.U;
    let o = PISTON_SNAPSHOT_HEADER;
    for (let i = 0; i < s.n; i++) {
      out[o++] = s.x[i]!;
      out[o++] = s.y[i]!;
      out[o++] = s.vx[i]! * Math.sqrt(s.mass[i]!); // scaled so colour shows energy, not speed
      out[o++] = s.vy[i]! * Math.sqrt(s.mass[i]!);
      out[o++] = s.species[i]!;
    }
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

/** [W, Y, n, walls, partition, hits, Tw, Hmax, T, target, Tp, U]. */
export const PISTON_SNAPSHOT_HEADER = 12;

export interface PistonSnapshot {
  width: number;
  Y: number;
  n: number;
  walls: number;
  partition: number;
  Tw: number;
  Hmax: number;
  /** Kinetic temperature T* of the whole gas. */
  T: number;
  target: number;
  /** Partition temperature T* (0 unless conducting). */
  Tp: number;
  /** Piston velocity, reduced (+ up). */
  U: number;
  /** (x, y, √m vx, √m vy, species) per particle. */
  particles: Float32Array;
  hits: Float32Array;
}

export function decodePistonSnapshot(buf: Float32Array): PistonSnapshot {
  const n = buf[2]!;
  const hits = buf[5]!;
  const start = PISTON_SNAPSHOT_HEADER + 5 * n;
  return {
    width: buf[0]!,
    Y: buf[1]!,
    n,
    walls: buf[3]!,
    partition: buf[4]!,
    Tw: buf[6]!,
    Hmax: buf[7]!,
    T: buf[8]!,
    target: buf[9]!,
    Tp: buf[10]!,
    U: buf[11]!,
    particles: buf.subarray(PISTON_SNAPSHOT_HEADER, start),
    hits: buf.subarray(start, start + 3 * hits),
  };
}
