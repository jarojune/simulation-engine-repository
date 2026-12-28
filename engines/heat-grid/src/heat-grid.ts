/**
 * Heat Grid (architecture §4, curriculum 5.1 and 5.2): two-dimensional conduction in a plate of
 * painted materials, a slice of a long wall (every heat is per metre of depth).
 *
 * Finite volumes on a square grid of cells of side h. Each cell i holds heat capacity
 * C_i = ρ_i c_i h² (per metre of depth); neighbours exchange heat through the face conductance
 * G = 2k_i k_j/(k_i + k_j) (the harmonic mean, so a face between two materials is the series
 * resistance of the two half cells, and layered walls come out exact):
 *
 *   C_i dT_i/dt = Σ_j G_ij (T_j − T_i)  (+ boundary terms).
 *
 * Integrated explicitly (forward Euler) in flux form: every exchange moves heat from one cell to
 * another, so energy is conserved to rounding error, and the heat delivered by hot cells,
 * absorbed by cold ones and lost through the edges is tallied exactly. A step longer than the
 * stability limit min C_i/ΣG_i is split into substeps automatically (painting copper into a wood
 * plate makes the run slower, never unstable). Truncation error is O(h²) in space and, with the
 * step tied to h², O(h²) overall: the tests check that order.
 *
 * Cells can be painted with materials, held at the hot or cold temperature (an ideal heater or
 * cooler), freed again, or heated to a temperature: action `paint` with args
 * [i, j, radius (cells), tool, value].
 *
 * Edges: insulated, held at the ambient temperature T₀ (through the half cell), or cooled by
 * convection with coefficient h to air at T₀ (half cell and film in series).
 */

import { StateReader, envelopeDiagnostics, exact, expectSize, packState } from '@simengr/kernel';
import type { Diagnostic, EngineV2, ParamSchema } from '@simengr/kernel';
import { HEAT_GRID_MANIFEST, HEAVY_SUBSTEPS } from './manifest.js';

export interface Material {
  readonly id: string;
  readonly name: string;
  /** Thermal conductivity, W/(m·K). */
  readonly k: number;
  /** Density, kg/m³. */
  readonly rho: number;
  /** Specific heat capacity, J/(kg·K). */
  readonly c: number;
}

/** Room-temperature properties (CRC Handbook / Incropera, rounded). */
export const HEAT_MATERIALS: readonly Material[] = [
  { id: 'air', name: 'Still air', k: 0.026, rho: 1.2, c: 1005 },
  { id: 'foam', name: 'Foam insulation', k: 0.03, rho: 30, c: 1400 },
  { id: 'wood', name: 'Pine wood', k: 0.12, rho: 500, c: 1700 },
  { id: 'water', name: 'Water (no stirring)', k: 0.6, rho: 1000, c: 4186 },
  { id: 'brick', name: 'Brick', k: 0.8, rho: 1900, c: 840 },
  { id: 'glass', name: 'Glass', k: 1.0, rho: 2500, c: 840 },
  { id: 'steel', name: 'Carbon steel', k: 45, rho: 7850, c: 470 },
  { id: 'aluminium', name: 'Aluminium', k: 237, rho: 2700, c: 897 },
  { id: 'copper', name: 'Copper', k: 401, rho: 8960, c: 385 },
];

export const MAT = Object.fromEntries(HEAT_MATERIALS.map((m, i) => [m.id, i])) as Record<
  string,
  number
>;

export function diffusivity(m: Material): number {
  return m.k / (m.rho * m.c);
}

export const HEAT_SCENES = {
  pulse: 0,
  slab: 1,
  series: 2,
  parallel: 3,
  block: 4,
  blank: 5,
} as const;

export const HEAT_BOUNDARY = { insulated: 0, held: 1, convection: 2 } as const;

/** Cell kinds. */
export const CELL = { free: 0, hot: 1, cold: 2 } as const;

/** Paint tools (args[3] of the `paint` action). */
export const PAINT = { material: 0, hot: 1, cold: 2, free: 3, temperature: 4 } as const;

export interface HeatGridParams extends Record<string, number> {
  scene: number;
  material: number;
  Thot: number;
  Tcold: number;
  T0: number;
  size: number;
  nx: number;
  boundary: number;
  hconv: number;
}

/**
 * Live inputs (contract v2): the params `reconfigure` already changes in place, which a host
 * may now drive between steps (P2-D3). Each mirrors the param of the same key; while both
 * exist, the input wins.
 */
export interface HeatGridInputs extends Record<string, number> {
  Thot: number;
  Tcold: number;
  /** Ambient temperature for held and convective edges (the starting temperature stays). */
  T0: number;
  hconv: number;
}

export interface HeatGridState {
  readonly nx: number;
  readonly ny: number;
  /** Cell side, m. */
  readonly h: number;
  readonly T: Float64Array;
  readonly mat: Uint8Array;
  readonly kind: Uint8Array;
  /** Heat capacity per metre of depth, J/(K·m). */
  readonly C: Float64Array;
  /** Conductances of the faces between (i, j) and (i+1, j): (nx − 1) × ny, W/(K·m). */
  readonly gx: Float64Array;
  /** Faces between (i, j) and (i, j+1): nx × (ny − 1). */
  readonly gy: Float64Array;
  /** Total conductance from each cell to the outside through its edge faces. */
  readonly gEdge: Float64Array;
  readonly dQ: Float64Array;
  /**
   * Scratch for a substep: heat out of hot cells and into cold cells (W/m), and the entropy
   * produced by every face, F·(1/T_downstream − 1/T_upstream) (W/(K·m)).
   */
  readonly acc: Float64Array;
  /** Stability limit of a single explicit substep, s. */
  dtStable: number;
  /** Substeps used by the last step. */
  substeps: number;
  t: number;
  Thot: number;
  Tcold: number;
  Tamb: number;
  /** Convection coefficient the edge conductances were built with, W/(m²·K). */
  hconv: number;
  /** Heat delivered by hot cells, absorbed by cold cells, lost through the edges (J/m, cumulative). */
  Qhot: number;
  Qcold: number;
  Qbnd: number;
  /** Present rates, W/m. */
  flowHot: number;
  flowCold: number;
  flowBnd: number;
  /** Energy of the free cells minus the net heat they received: constant (J/m). */
  U0: number;
  /** Entropy produced and exported to the reservoirs (heaters, coolers, edges): rates and totals. */
  Sgen: number;
  Sexport: number;
  SgenTotal: number;
  SexpTotal: number;
  /** Entropy of the free cells minus what they made and received: constant (J/(K·m)). */
  S0: number;
}

export interface HeatGridObservables extends Record<string, number> {
  t: number;
  /** Heat-capacity-weighted mean temperature of the free cells. */
  Tmean: number;
  Tmin: number;
  Tmax: number;
  /** Temperature of the centre cell. */
  Tc: number;
  flowHot: number;
  flowCold: number;
  flowBnd: number;
  Qhot: number;
  Qcold: number;
  Qbnd: number;
  /** Energy balance residual of the free cells, J/m (zero up to rounding). */
  balance: number;
  /** Entropy produced per second by heat flowing through the grid, W/(K·m). */
  Sgen: number;
  /** Net entropy per second carried out to coolers and surroundings, less that from heaters. */
  Sexport: number;
  SgenTotal: number;
  SexpTotal: number;
  /**
   * Entropy balance residual of the free cells, ΔS − (S_gen − S_export), J/(K·m). Zero in a
   * steady state; while temperatures change it is slightly negative, because explicit steps
   * move T linearly and ln T is concave. It shrinks in proportion to the substep.
   */
  entropyBalance: number;
  /**
   * Spread of the excess heat (above T₀): its variance along one axis about its centroid, m².
   * For a pulse it grows as σ₀² + 2αt.
   */
  spread2: number;
  substeps: number;
}

const params: ParamSchema<HeatGridParams> = {
  scene: {
    key: 'scene',
    min: 0,
    max: 5,
    default: HEAT_SCENES.slab,
    label: 'Scene',
    options: [
      { value: HEAT_SCENES.pulse, label: 'A hot spot spreads' },
      { value: HEAT_SCENES.slab, label: 'Slab between hot and cold' },
      { value: HEAT_SCENES.series, label: 'Brick and foam in series' },
      { value: HEAT_SCENES.parallel, label: 'Aluminium and steel side by side' },
      { value: HEAT_SCENES.block, label: 'Hot aluminium block in air' },
      { value: HEAT_SCENES.blank, label: 'Blank plate (paint your own)' },
    ],
  },
  material: {
    key: 'material',
    min: 0,
    max: HEAT_MATERIALS.length - 1,
    default: MAT.steel!,
    label: 'Material',
    options: HEAT_MATERIALS.map((m, i) => ({ value: i, label: m.name })),
    relevantWhen: {
      key: 'scene',
      values: [HEAT_SCENES.pulse, HEAT_SCENES.slab, HEAT_SCENES.blank],
    },
  },
  Thot: {
    key: 'Thot',
    quantity: 'T',
    min: 250,
    max: 1500,
    default: 373.15,
    label: 'Hot temperature',
    symbol: 'T_\\text{hot}',
    unit: 'K',
  },
  Tcold: {
    key: 'Tcold',
    quantity: 'T',
    min: 200,
    max: 1000,
    default: 273.15,
    label: 'Cold temperature',
    symbol: 'T_\\text{cold}',
    unit: 'K',
  },
  T0: {
    key: 'T0',
    quantity: 'T',
    min: 200,
    max: 1000,
    default: 293.15,
    label: 'Starting and ambient temperature',
    symbol: 'T_0',
    unit: 'K',
  },
  size: {
    key: 'size',
    quantity: 'L',
    min: 0.01,
    max: 2,
    default: 0.2,
    scale: 'log',
    label: 'Plate width',
    symbol: 'L',
    unit: 'cm',
  },
  nx: {
    key: 'nx',
    min: 16,
    max: 96,
    default: 64,
    integer: true,
    label: 'Grid',
    options: [
      { value: 16, label: '16 × 10 cells' },
      { value: 32, label: '32 × 20 cells' },
      { value: 64, label: '64 × 40 cells' },
      { value: 96, label: '96 × 60 cells' },
    ],
  },
  boundary: {
    key: 'boundary',
    min: 0,
    max: 2,
    default: HEAT_BOUNDARY.insulated,
    label: 'Edges',
    options: [
      { value: HEAT_BOUNDARY.insulated, label: 'Insulated' },
      { value: HEAT_BOUNDARY.held, label: 'Held at T₀' },
      { value: HEAT_BOUNDARY.convection, label: 'Cooled by air at T₀' },
    ],
  },
  hconv: {
    key: 'hconv',
    quantity: 'hconv',
    min: 1,
    max: 1e4,
    default: 25,
    scale: 'log',
    label: 'Heat transfer coefficient',
    symbol: 'h',
    unit: 'W/(m²·K)',
    relevantWhen: { key: 'boundary', values: [HEAT_BOUNDARY.convection] },
  },
};

/** Grid height for a width of nx cells (a 8 : 5 plate). */
export function gridHeight(nx: number): number {
  return Math.max(2, Math.round((nx * 5) / 8));
}

/** Materials a scene starts with (for the timestep). */
function sceneMaterials(p: HeatGridParams): number[] {
  switch (p.scene) {
    case HEAT_SCENES.series:
      return [MAT.brick!, MAT.foam!];
    case HEAT_SCENES.parallel:
      return [MAT.aluminium!, MAT.steel!];
    case HEAT_SCENES.block:
      return [MAT.aluminium!, MAT.air!];
    default:
      return [Math.round(p.material)];
  }
}

function faceG(a: Material, b: Material): number {
  return (2 * a.k * b.k) / (a.k + b.k);
}

/** Conductance from a cell's centre to the outside through one edge face (per metre of depth). */
function edgeG(m: Material, p: HeatGridParams, hconv: number, h: number): number {
  if (p.boundary === HEAT_BOUNDARY.held) return 2 * m.k;
  if (p.boundary === HEAT_BOUNDARY.convection) return 1 / (1 / (2 * m.k) + 1 / (hconv * h));
  return 0;
}

/** Recompute capacities, conductances and the stability limit after materials change. */
export function rebuildGrid(s: HeatGridState, p: HeatGridParams): void {
  const { nx, ny, h } = s;
  for (let c = 0; c < nx * ny; c++) {
    const m = HEAT_MATERIALS[s.mat[c]!]!;
    s.C[c] = m.rho * m.c * h * h;
  }
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      s.gx[j * (nx - 1) + i] = faceG(HEAT_MATERIALS[s.mat[a]!]!, HEAT_MATERIALS[s.mat[a + 1]!]!);
    }
  for (let j = 0; j < ny - 1; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * nx + i;
      s.gy[a] = faceG(HEAT_MATERIALS[s.mat[a]!]!, HEAT_MATERIALS[s.mat[a + nx]!]!);
    }
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const c = j * nx + i;
      const faces =
        (i === 0 ? 1 : 0) + (i === nx - 1 ? 1 : 0) + (j === 0 ? 1 : 0) + (j === ny - 1 ? 1 : 0);
      s.gEdge[c] = faces * edgeG(HEAT_MATERIALS[s.mat[c]!]!, p, s.hconv, h);
    }
  // Positivity (and stability) of forward Euler: dt ΣG_i / C_i ≤ 1 for every free cell.
  let rate = 0;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const c = j * nx + i;
      if (s.kind[c] !== CELL.free) continue;
      let g = s.gEdge[c]!;
      if (i > 0) g += s.gx[j * (nx - 1) + i - 1]!;
      if (i < nx - 1) g += s.gx[j * (nx - 1) + i]!;
      if (j > 0) g += s.gy[c - nx]!;
      if (j < ny - 1) g += s.gy[c]!;
      rate = Math.max(rate, g / s.C[c]!);
    }
  s.dtStable = rate > 0 ? 1 / rate : Infinity;
}

/** Energy of the free cells (J/m above 0 K). */
function freeEnergy(s: HeatGridState): number {
  let U = 0;
  for (let c = 0; c < s.T.length; c++) if (s.kind[c] === CELL.free) U += s.C[c]! * s.T[c]!;
  return U;
}

/** Entropy of the free cells, Σ C ln T (J/(K·m), up to a constant). */
function freeEntropy(s: HeatGridState): number {
  let S = 0;
  for (let c = 0; c < s.T.length; c++)
    if (s.kind[c] === CELL.free) S += s.C[c]! * exact.log(s.T[c]!);
  return S;
}

/** Re-baseline the energy and entropy balances after the system is changed from outside. */
export function rebaseline(s: HeatGridState): void {
  s.U0 = freeEnergy(s) - (s.Qhot - s.Qcold - s.Qbnd);
  s.S0 = freeEntropy(s) - (s.SgenTotal - s.SexpTotal);
}

function setScene(s: HeatGridState, p: HeatGridParams): void {
  const { nx, ny } = s;
  const base = Math.round(p.material);
  s.T.fill(p.T0);
  s.kind.fill(CELL.free);
  s.mat.fill(base);
  const hotCol = () => {
    for (let j = 0; j < ny; j++) {
      s.kind[j * nx] = CELL.hot;
      s.kind[j * nx + nx - 1] = CELL.cold;
    }
  };
  switch (p.scene) {
    case HEAT_SCENES.pulse: {
      const r = Math.max(1, nx / 20);
      const ci = (nx - 1) / 2;
      const cj = (ny - 1) / 2;
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++)
          if ((i - ci) ** 2 + (j - cj) ** 2 <= r * r) s.T[j * nx + i] = p.Thot;
      break;
    }
    case HEAT_SCENES.slab:
      hotCol();
      break;
    case HEAT_SCENES.series:
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) s.mat[j * nx + i] = i < nx / 2 ? MAT.brick! : MAT.foam!;
      hotCol();
      break;
    case HEAT_SCENES.parallel:
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) s.mat[j * nx + i] = j < ny / 2 ? MAT.aluminium! : MAT.steel!;
      hotCol();
      break;
    case HEAT_SCENES.block: {
      s.mat.fill(MAT.air!);
      const w = Math.round(nx / 4);
      const hgt = Math.round(ny / 3);
      const i0 = Math.round((nx - w) / 2);
      const j0 = Math.round((ny - hgt) / 2);
      for (let j = j0; j < j0 + hgt; j++)
        for (let i = i0; i < i0 + w; i++) {
          s.mat[j * nx + i] = MAT.aluminium!;
          s.T[j * nx + i] = p.Thot;
        }
      break;
    }
    default:
      break;
  }
  for (let c = 0; c < nx * ny; c++) {
    if (s.kind[c] === CELL.hot) s.T[c] = p.Thot;
    else if (s.kind[c] === CELL.cold) s.T[c] = p.Tcold;
  }
}

export function createHeatGrid(p: HeatGridParams): HeatGridState {
  const nx = Math.round(p.nx);
  const ny = gridHeight(nx);
  const n = nx * ny;
  const s: HeatGridState = {
    nx,
    ny,
    h: p.size / nx,
    T: new Float64Array(n),
    mat: new Uint8Array(n),
    kind: new Uint8Array(n),
    C: new Float64Array(n),
    gx: new Float64Array((nx - 1) * ny),
    gy: new Float64Array(nx * (ny - 1)),
    gEdge: new Float64Array(n),
    dQ: new Float64Array(n),
    acc: new Float64Array(3),
    dtStable: Infinity,
    substeps: 1,
    t: 0,
    Thot: p.Thot,
    Tcold: p.Tcold,
    Tamb: p.T0,
    hconv: p.hconv,
    Qhot: 0,
    Qcold: 0,
    Qbnd: 0,
    flowHot: 0,
    flowCold: 0,
    flowBnd: 0,
    U0: 0,
    Sgen: 0,
    Sexport: 0,
    SgenTotal: 0,
    SexpTotal: 0,
    S0: 0,
  };
  setScene(s, p);
  rebuildGrid(s, p);
  rebaseline(s);
  return s;
}

/** Move heat between cells a and b through conductance g; tally what fixed cells exchange. */
function exchange(s: HeatGridState, a: number, b: number, g: number): void {
  const { T, dQ, kind, acc } = s;
  const Ta = T[a]!;
  const Tb = T[b]!;
  const f = g * (Ta - Tb); // W/m from a to b
  dQ[a] = dQ[a]! - f;
  dQ[b] = dQ[b]! + f;
  acc[2] = acc[2]! + f * (1 / Tb - 1 / Ta);
  const ka = kind[a]!;
  const kb = kind[b]!;
  if (ka === CELL.hot) acc[0] = acc[0]! + f;
  else if (ka === CELL.cold) acc[1] = acc[1]! - f;
  if (kb === CELL.hot) acc[0] = acc[0]! - f;
  else if (kb === CELL.cold) acc[1] = acc[1]! + f;
}

/** One explicit substep of length dt. */
function substep(s: HeatGridState, dt: number): void {
  const { nx, ny, T, kind, dQ, acc } = s;
  dQ.fill(0);
  acc.fill(0);
  for (let j = 0; j < ny; j++) {
    const row = j * nx;
    for (let i = 0; i < nx - 1; i++) exchange(s, row + i, row + i + 1, s.gx[j * (nx - 1) + i]!);
  }
  for (let j = 0; j < ny - 1; j++) {
    const row = j * nx;
    for (let i = 0; i < nx; i++) exchange(s, row + i, row + i + nx, s.gy[row + i]!);
  }
  const Tamb = s.Tamb;
  let bnd = 0;
  for (let c = 0; c < T.length; c++) {
    const g = s.gEdge[c]!;
    if (g === 0) continue;
    const f = g * (T[c]! - Tamb);
    dQ[c] = dQ[c]! - f;
    bnd += f;
    acc[2] = acc[2]! + f * (1 / Tamb - 1 / T[c]!);
    // Heat a fixed cell sends out through the edge is supplied by its reservoir.
    if (kind[c] === CELL.hot) acc[0] = acc[0]! + f;
    else if (kind[c] === CELL.cold) acc[1] = acc[1]! - f;
  }
  for (let c = 0; c < T.length; c++) {
    if (kind[c] === CELL.free) T[c] = T[c]! + (dt * dQ[c]!) / s.C[c]!;
  }
  s.flowHot = acc[0]!;
  s.flowCold = acc[1]!;
  s.flowBnd = bnd;
  s.Qhot += acc[0]! * dt;
  s.Qcold += acc[1]! * dt;
  s.Qbnd += bnd * dt;
  s.Sgen = acc[2]!;
  s.Sexport = bnd / Tamb + acc[1]! / s.Tcold - acc[0]! / s.Thot;
  s.SgenTotal += s.Sgen * dt;
  s.SexpTotal += s.Sexport * dt;
  s.t += dt;
}

/** Advance by dt, in as many substeps as stability needs. */
export function stepHeatGrid(s: HeatGridState, dt: number): void {
  const m = Math.max(1, Math.ceil(dt / (0.95 * s.dtStable)));
  s.substeps = m;
  const sub = dt / m;
  for (let k = 0; k < m; k++) substep(s, sub);
}

/** Paint a disc of cells: [i, j, radius, tool, value]. */
export function paintHeatGrid(s: HeatGridState, p: HeatGridParams, args: readonly number[]): void {
  const [ci = 0, cj = 0, radius = 0, tool = PAINT.material, value = 0] = args;
  const r2 = radius * radius;
  const { nx, ny } = s;
  for (
    let j = Math.max(0, Math.floor(cj - radius));
    j <= Math.min(ny - 1, Math.ceil(cj + radius));
    j++
  )
    for (
      let i = Math.max(0, Math.floor(ci - radius));
      i <= Math.min(nx - 1, Math.ceil(ci + radius));
      i++
    ) {
      if ((i - ci) ** 2 + (j - cj) ** 2 > r2 + 1e-9) continue;
      const c = j * nx + i;
      switch (tool) {
        case PAINT.material:
          s.mat[c] = Math.min(HEAT_MATERIALS.length - 1, Math.max(0, Math.round(value)));
          break;
        case PAINT.hot:
          s.kind[c] = CELL.hot;
          s.T[c] = s.Thot;
          break;
        case PAINT.cold:
          s.kind[c] = CELL.cold;
          s.T[c] = s.Tcold;
          break;
        case PAINT.free:
          s.kind[c] = CELL.free;
          break;
        case PAINT.temperature:
          s.kind[c] = CELL.free;
          s.T[c] = value;
          break;
        default:
          break;
      }
    }
  rebuildGrid(s, p);
  rebaseline(s);
}

export function observeHeatGrid(s: HeatGridState): HeatGridObservables {
  const { nx, ny, h, T, kind, C } = s;
  let U = 0;
  let Csum = 0;
  let Tmin = Infinity;
  let Tmax = -Infinity;
  let w = 0;
  let wx = 0;
  let wy = 0;
  let wxx = 0;
  let wyy = 0;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const c = j * nx + i;
      const Tc = T[c]!;
      if (Tc < Tmin) Tmin = Tc;
      if (Tc > Tmax) Tmax = Tc;
      if (kind[c] !== CELL.free) continue;
      U += C[c]! * Tc;
      Csum += C[c]!;
      const e = C[c]! * (Tc - s.Tamb);
      const x = (i + 0.5) * h;
      const y = (j + 0.5) * h;
      w += e;
      wx += e * x;
      wy += e * y;
      wxx += e * x * x;
      wyy += e * y * y;
    }
  let spread2 = NaN;
  if (Math.abs(w) > 0) {
    const mx = wx / w;
    const my = wy / w;
    spread2 = (wxx / w - mx * mx + (wyy / w - my * my)) / 2;
  }
  const centre = Math.floor(ny / 2) * nx + Math.floor(nx / 2);
  return {
    t: s.t,
    Tmean: Csum > 0 ? U / Csum : NaN,
    Tmin,
    Tmax,
    Tc: T[centre]!,
    flowHot: s.flowHot,
    flowCold: s.flowCold,
    flowBnd: s.flowBnd,
    Qhot: s.Qhot,
    Qcold: s.Qcold,
    Qbnd: s.Qbnd,
    balance: U - s.U0 - (s.Qhot - s.Qcold - s.Qbnd),
    Sgen: s.Sgen,
    Sexport: s.Sexport,
    SgenTotal: s.SgenTotal,
    SexpTotal: s.SexpTotal,
    entropyBalance: freeEntropy(s) - s.S0 - (s.SgenTotal - s.SexpTotal),
    spread2,
    substeps: s.substeps,
  };
}

export const HEAT_SNAPSHOT_HEADER = 8;

/**
 * Apply live inputs (P2-D3): the same changes `reconfigure` makes for these params, so the run
 * is bit-identical to changing the params in place. Unchanged values cost nothing, and nothing
 * is allocated.
 */
export function applyHeatGridInputs(
  s: HeatGridState,
  inputs: HeatGridInputs,
  p: HeatGridParams,
): void {
  if (inputs.Thot !== s.Thot || inputs.Tcold !== s.Tcold) {
    s.Thot = inputs.Thot;
    s.Tcold = inputs.Tcold;
    for (let c = 0; c < s.T.length; c++) {
      if (s.kind[c] === CELL.hot) s.T[c] = inputs.Thot;
      else if (s.kind[c] === CELL.cold) s.T[c] = inputs.Tcold;
    }
  }
  s.Tamb = inputs.T0;
  if (inputs.hconv !== s.hconv) {
    s.hconv = inputs.hconv;
    rebuildGrid(s, p);
  }
}

/**
 * What a host should know (contract v2): temperatures outside the verified envelope (from the
 * values in effect, so inputs and params alike), heavy substepping, and a ledger past its bound.
 */
export function heatGridDiagnostics(s: HeatGridState, p: HeatGridParams): Diagnostic[] {
  const out = envelopeDiagnostics(HEAT_GRID_MANIFEST, p, {
    Thot: s.Thot,
    Tcold: s.Tcold,
    T0: s.Tamb,
    hconv: s.hconv,
  });
  if (s.substeps > HEAVY_SUBSTEPS)
    out.push({
      code: 'heavy-substepping',
      severity: 'info',
      key: 'substeps',
      message: `each step takes ${s.substeps} substeps: a painted material conducts heat much faster than the scene's, so the stable substep is short. Results stay accurate; steps are ${s.substeps} times slower.`,
    });
  const o = observeHeatGrid(s);
  for (const l of HEAT_GRID_MANIFEST.ledgers ?? []) {
    const scale = l.tolerance.scale ? Math.abs(o[l.tolerance.scale]!) : 1;
    const residual = Math.abs(o[l.residual]!);
    if (residual > l.tolerance.bound * scale)
      out.push({
        code: 'ledger-drift',
        severity: 'warning',
        key: l.residual,
        message: `the ${l.id} ledger is open by ${residual.toPrecision(3)}, past its bound of ${(l.tolerance.bound * scale).toPrecision(3)}`,
      });
  }
  return out;
}

/** The layout `saveHeatGrid` writes; a change of layout gets a new number. */
const SAVE_LAYOUT = 1;

/**
 * The state as numbers (P4-D3): the grid's size, each cell's temperature, material and kind,
 * and the scalars. Capacities, conductances and the stability limit follow from those and the
 * params, so `restoreHeatGrid` rebuilds them; the substep scratch is not saved.
 */
export function saveHeatGrid(s: HeatGridState): Float64Array {
  return packState(SAVE_LAYOUT, [
    s.nx,
    s.ny,
    s.T,
    s.mat,
    s.kind,
    s.substeps,
    s.t,
    s.Thot,
    s.Tcold,
    s.Tamb,
    s.hconv,
    s.Qhot,
    s.Qcold,
    s.Qbnd,
    s.flowHot,
    s.flowCold,
    s.flowBnd,
    s.U0,
    s.Sgen,
    s.Sexport,
    s.SgenTotal,
    s.SexpTotal,
    s.S0,
  ]);
}

/** A state rebuilt from `saveHeatGrid`'s numbers, under the params it was saved with. */
export function restoreHeatGrid(data: Float64Array, p: HeatGridParams): HeatGridState {
  const r = new StateReader(data, SAVE_LAYOUT, 'heat-grid');
  const nx = r.integer(2);
  const ny = r.integer(2);
  expectSize('heat-grid', 'nx', nx, Math.round(p.nx));
  expectSize('heat-grid', 'ny', ny, gridHeight(nx));
  const n = nx * ny;
  const s: HeatGridState = {
    nx,
    ny,
    h: p.size / nx,
    T: r.float64(n),
    mat: r.into(new Uint8Array(n)),
    kind: r.into(new Uint8Array(n)),
    C: new Float64Array(n),
    gx: new Float64Array((nx - 1) * ny),
    gy: new Float64Array(nx * (ny - 1)),
    gEdge: new Float64Array(n),
    dQ: new Float64Array(n),
    acc: new Float64Array(3),
    dtStable: Infinity,
    substeps: r.integer(1),
    t: r.number(),
    Thot: r.number(),
    Tcold: r.number(),
    Tamb: r.number(),
    hconv: r.number(),
    Qhot: r.number(),
    Qcold: r.number(),
    Qbnd: r.number(),
    flowHot: r.number(),
    flowCold: r.number(),
    flowBnd: r.number(),
    U0: r.number(),
    Sgen: r.number(),
    Sexport: r.number(),
    SgenTotal: r.number(),
    SexpTotal: r.number(),
    S0: r.number(),
  };
  r.end();
  rebuildGrid(s, p);
  return s;
}

export const heatGrid: EngineV2<
  HeatGridParams,
  HeatGridInputs,
  HeatGridState,
  HeatGridObservables
> = {
  id: 'heat-grid',
  title: 'Heat Grid',
  params,
  manifest: HEAT_GRID_MANIFEST,
  init: (p) => createHeatGrid(p),
  timestep(p) {
    const h = p.size / Math.round(p.nx);
    const alpha = Math.max(...sceneMaterials(p).map((m) => diffusivity(HEAT_MATERIALS[m]!)));
    // 0.15 h²/α keeps even a corner cell with two held edges (6k) inside the limit.
    return (0.15 * h * h) / alpha;
  },
  step: (s, _p, dt) => stepHeatGrid(s, dt),
  observe: (s) => observeHeatGrid(s),
  reconfigure(s, prev, next) {
    if (
      prev.scene !== next.scene ||
      prev.material !== next.material ||
      prev.size !== next.size ||
      prev.nx !== next.nx
    )
      return false;
    s.Thot = next.Thot;
    s.Tcold = next.Tcold;
    s.Tamb = next.T0;
    s.hconv = next.hconv;
    for (let c = 0; c < s.T.length; c++) {
      if (s.kind[c] === CELL.hot) s.T[c] = next.Thot;
      else if (s.kind[c] === CELL.cold) s.T[c] = next.Tcold;
    }
    rebuildGrid(s, next);
    return true;
  },
  applyInputs: (s, inputs, p) => applyHeatGridInputs(s, inputs, p),
  diagnostics: (s, p) => heatGridDiagnostics(s, p),
  save: (s) => saveHeatGrid(s),
  restore: (data, p) => restoreHeatGrid(data, p),
  cumulative: ['Qhot', 'Qcold', 'Qbnd', 'SgenTotal', 'SexpTotal'],
  actions: {
    paint: (s, p, _rng, args) => paintHeatGrid(s, p, args ?? []),
    /** Return every free cell to T₀ (keeps materials and heaters). */
    equalize: (s, p) => {
      for (let c = 0; c < s.T.length; c++) if (s.kind[c] === CELL.free) s.T[c] = p.T0;
      rebaseline(s);
    },
  },
  snapshot(s) {
    const n = s.nx * s.ny;
    const out = new Float32Array(HEAT_SNAPSHOT_HEADER + 2 * n);
    out[0] = s.nx;
    out[1] = s.ny;
    out[2] = s.h;
    out[3] = s.t;
    out[4] = s.Thot;
    out[5] = s.Tcold;
    out[6] = s.Tamb;
    out[7] = s.substeps;
    for (let c = 0; c < n; c++) {
      out[HEAT_SNAPSHOT_HEADER + c] = s.T[c]!;
      out[HEAT_SNAPSHOT_HEADER + n + c] = s.mat[c]! + 16 * s.kind[c]!;
    }
    return out;
  },
};

export interface HeatGridSnapshot {
  readonly nx: number;
  readonly ny: number;
  readonly h: number;
  readonly t: number;
  readonly Thot: number;
  readonly Tcold: number;
  readonly Tamb: number;
  readonly substeps: number;
  readonly T: Float32Array;
  /** Material index + 16 × cell kind, per cell. */
  readonly codes: Float32Array;
}

/** Read a buffer produced by `heatGrid.snapshot`. */
export function decodeHeatGridSnapshot(buf: Float32Array): HeatGridSnapshot {
  const nx = buf[0]!;
  const ny = buf[1]!;
  const n = nx * ny;
  return {
    nx,
    ny,
    h: buf[2]!,
    t: buf[3]!,
    Thot: buf[4]!,
    Tcold: buf[5]!,
    Tamb: buf[6]!,
    substeps: buf[7]!,
    T: buf.subarray(HEAT_SNAPSHOT_HEADER, HEAT_SNAPSHOT_HEADER + n),
    codes: buf.subarray(HEAT_SNAPSHOT_HEADER + n, HEAT_SNAPSHOT_HEADER + 2 * n),
  };
}

/**
 * Local entropy production per unit volume (W/(K·m³)) in each cell of a snapshot, from the
 * faces between cells: each face's F·(1/T_b − 1/T_a) is shared equally by its two cells.
 * Edge faces are left out (the snapshot does not carry the boundary), so with cooled edges
 * the map misses what the boundary layer produces; `Sgen` includes it.
 */
export function entropyProductionMap(snap: HeatGridSnapshot): Float64Array {
  const { nx, ny, h, T, codes } = snap;
  const out = new Float64Array(nx * ny);
  const k = (c: number) => HEAT_MATERIALS[codes[c]! % 16]!;
  const face = (a: number, b: number) => {
    const g = faceG(k(a), k(b));
    const Ta = T[a]!;
    const Tb = T[b]!;
    const sigma = g * (Ta - Tb) * (1 / Tb - 1 / Ta);
    out[a] = out[a]! + sigma / 2;
    out[b] = out[b]! + sigma / 2;
  };
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const c = j * nx + i;
      if (i < nx - 1) face(c, c + 1);
      if (j < ny - 1) face(c, c + nx);
    }
  for (let c = 0; c < out.length; c++) out[c] = out[c]! / (h * h);
  return out;
}
