/**
 * Monte Carlo (architecture §4, curriculum 3.4 and 3.5): spins on an L × L square lattice
 * with periodic boundaries, sampled by the Metropolis algorithm.
 *
 *   E = −J Σ_⟨ij⟩ s_i s_j − h Σ_i s_i,  s_i = ±1,
 *
 * the sum ⟨ij⟩ running over nearest-neighbour pairs (2N bonds). With J = 0 the spins ignore
 * each other: an ideal two-state paramagnet. With J = 1 it is the Ising model.
 *
 * Reduced units: energies, the field h (standing for μB) and k_BT are all in units of one
 * simulation energy scale ε. In the Ising model the coupling is that scale, J = ε; in the
 * paramagnet J = 0 and ε is only the unit of h and k_BT. One step is one sweep: N attempted flips of
 * randomly chosen spins. A flip that changes the energy by ΔE is accepted with probability
 * min(1, e^{−ΔE/k_BT}); with the reverse move proposed equally often, this satisfies detailed
 * balance, so the chain samples the Boltzmann distribution e^{−E/k_BT}/Z.
 */

import { StateReader, envelopeDiagnostics, exact, expectSize, packState } from '@simengr/kernel';
import type { Diagnostic, EngineV2, ParamSchema } from '@simengr/kernel';
import type { Rng } from '@simengr/kernel';
import { MONTE_CARLO_MANIFEST } from './manifest.js';

export const MC_MODELS = { paramagnet: 0, ising: 1 } as const;
export const MC_START = { random: 0, up: 1 } as const;

export interface MonteCarloParams extends Record<string, number> {
  /** Coupling J: 0 (ideal paramagnet) or 1 (Ising). */
  model: number;
  /** Lattice side. */
  L: number;
  /** k_BT in units of the energy scale ε (= J in the Ising model). */
  kT: number;
  /** Field term h (μB), in units of ε. */
  h: number;
  /**
   * Starting configuration: random (the k_BT → ∞ state) or all up (ordered). All up is a ground
   * state when h ≥ 0 (one of two at h = 0); when h < 0 the ground state is all down.
   */
  start: number;
}

/** Live inputs (P2-D3): temperature and field, which a running lattice takes in place. */
export interface MonteCarloInputs extends Record<string, number> {
  kT: number;
  h: number;
}

export interface MonteCarloState {
  L: number;
  N: number;
  readonly s: Int8Array;
  J: number;
  kT: number;
  h: number;
  /** Total energy and magnetization, kept up to date flip by flip. */
  E: number;
  M: number;
  /** Acceptance probability indexed by (s_i + 1)/2 × 5 + (neighbour sum + 4)/2. */
  readonly accept: Float64Array;
  /** Sweeps done. */
  t: number;
  /** Flips accepted in the most recent sweep, as a fraction of attempts. */
  acceptRate: number;
}

export interface MonteCarloObservables extends Record<string, number> {
  t: number;
  /** Magnetization per spin M/N, its absolute value and square. */
  m: number;
  absM: number;
  m2: number;
  /** Energy per spin E/N (including the field term) and its square. */
  e: number;
  e2: number;
  /** Fraction of attempted flips accepted in the last sweep. */
  acceptRate: number;
  /** Fraction of spins pointing up. */
  upFraction: number;
}

const params: ParamSchema<MonteCarloParams> = {
  model: {
    key: 'model',
    min: 0,
    max: 1,
    default: MC_MODELS.ising,
    label: 'Spins',
    options: [
      { value: MC_MODELS.paramagnet, label: 'Independent (paramagnet)' },
      { value: MC_MODELS.ising, label: 'Coupled to neighbours (Ising)' },
    ],
  },
  L: {
    key: 'L',
    quantity: 'num',
    min: 8,
    max: 128,
    default: 64,
    step: 8,
    integer: true,
    label: 'Lattice side',
    symbol: 'L',
    unit: '1',
  },
  kT: {
    key: 'kT',
    quantity: 'num',
    min: 0.1,
    max: 8,
    default: 2,
    step: 0.01,
    label: 'Temperature',
    symbol: 'k_BT/\\varepsilon',
    unit: '1',
  },
  h: {
    key: 'h',
    quantity: 'num',
    min: -2,
    max: 2,
    default: 0,
    step: 0.01,
    label: 'Field',
    symbol: 'h = \\mu B/\\varepsilon',
    unit: '1',
  },
  start: {
    key: 'start',
    min: 0,
    max: 1,
    default: MC_START.random,
    label: 'Start',
    options: [
      { value: MC_START.random, label: 'Random (infinitely hot)' },
      { value: MC_START.up, label: 'All up (ordered)' },
    ],
  },
};

/** Metropolis acceptance probability for an energy change ΔE at temperature kT. */
export function metropolisAcceptance(dE: number, kT: number): number {
  return dE <= 0 ? 1 : exact.exp(-dE / kT);
}

function fillAcceptance(s: MonteCarloState): void {
  for (let up = 0; up < 2; up++) {
    const si = up ? 1 : -1;
    for (let k = 0; k < 5; k++) {
      const nsum = 2 * k - 4;
      const dE = 2 * si * (s.J * nsum + s.h);
      s.accept[up * 5 + k] = metropolisAcceptance(dE, s.kT);
    }
  }
}

function neighbourSum(s: MonteCarloState, i: number): number {
  const L = s.L;
  const x = i % L;
  const y = (i - x) / L;
  const sp = s.s;
  return (
    sp[y * L + ((x + 1) % L)]! +
    sp[y * L + ((x + L - 1) % L)]! +
    sp[((y + 1) % L) * L + x]! +
    sp[((y + L - 1) % L) * L + x]!
  );
}

/** Recompute E and M from scratch. */
export function totals(s: MonteCarloState): { E: number; M: number } {
  const L = s.L;
  let bonds = 0;
  let M = 0;
  for (let i = 0; i < s.N; i++) {
    const x = i % L;
    const y = (i - x) / L;
    const si = s.s[i]!;
    M += si;
    bonds += si * (s.s[y * L + ((x + 1) % L)]! + s.s[((y + 1) % L) * L + x]!);
  }
  return { E: -s.J * bonds - s.h * M, M };
}

/** A fresh lattice. */
export function createLattice(
  L: number,
  J: number,
  kT: number,
  h: number,
  start: number,
  rng: Rng,
): MonteCarloState {
  const N = L * L;
  const spins = new Int8Array(N);
  for (let i = 0; i < N; i++) spins[i] = start === MC_START.up ? 1 : rng.next() < 0.5 ? 1 : -1;
  const s: MonteCarloState = {
    L,
    N,
    s: spins,
    J,
    kT,
    h,
    E: 0,
    M: 0,
    accept: new Float64Array(10),
    t: 0,
    acceptRate: 0,
  };
  fillAcceptance(s);
  const t = totals(s);
  s.E = t.E;
  s.M = t.M;
  return s;
}

/**
 * Change temperature, field or coupling of a running lattice. The energy depends on J and h,
 * not on the temperature, so it is recounted only when one of them changes: a recount is exact,
 * while the running total carries the rounding of its flip-by-flip sum, so recounting when
 * nothing changed would move its last bits (docs/spikes/phase3-contract-review.md).
 */
export function setConditions(s: MonteCarloState, J: number, kT: number, h: number): void {
  const recount = J !== s.J || h !== s.h;
  s.J = J;
  s.kT = kT;
  s.h = h;
  fillAcceptance(s);
  if (recount) s.E = totals(s).E;
}

/** One Metropolis sweep: N attempted flips at random sites. */
export function sweep(s: MonteCarloState, rng: Rng): void {
  const N = s.N;
  const sp = s.s;
  let accepted = 0;
  for (let k = 0; k < N; k++) {
    const i = rng.int(N);
    const si = sp[i]!;
    const nsum = neighbourSum(s, i);
    const p = s.accept[(si > 0 ? 5 : 0) + ((nsum + 4) >> 1)]!;
    if (p >= 1 || rng.next() < p) {
      sp[i] = -si as -1 | 1;
      s.E += 2 * si * (s.J * nsum + s.h);
      s.M -= 2 * si;
      accepted++;
    }
  }
  s.t++;
  s.acceptRate = accepted / N;
}

export interface ScanPoint {
  readonly kT: number;
  /** ⟨|m|⟩, ⟨m⟩, ⟨e⟩ per spin. */
  readonly absM: number;
  readonly m: number;
  readonly e: number;
  /** C/(N k_B) = N(⟨e²⟩ − ⟨e⟩²)/(k_BT)². */
  readonly heatCapacity: number;
  /**
   * The modified (absolute-magnetisation) susceptibility per spin, χ′ = N(⟨m²⟩ − ⟨|m|⟩²)/k_BT.
   * It locates the transition peak on a finite lattice in zero field, where ⟨m⟩ averages to
   * zero as the sign wanders. It is not the linear-response χ = N(⟨m²⟩ − ⟨m⟩²)/k_BT.
   */
  readonly susceptibility: number;
}

/**
 * Equilibrate a lattice at kT for `equilibrate` sweeps, then average over `measure` sweeps.
 * The lattice is updated in place, so a scan can carry one lattice from temperature to
 * temperature (cooling or heating gradually equilibrates far faster than starting afresh).
 */
export function measureAt(
  s: MonteCarloState,
  kT: number,
  h: number,
  equilibrate: number,
  measure: number,
  rng: Rng,
): ScanPoint {
  setConditions(s, s.J, kT, h);
  for (let k = 0; k < equilibrate; k++) sweep(s, rng);
  const N = s.N;
  let sm = 0,
    sam = 0,
    sm2 = 0,
    se = 0,
    se2 = 0;
  for (let k = 0; k < measure; k++) {
    sweep(s, rng);
    const m = s.M / N;
    const e = s.E / N;
    sm += m;
    sam += Math.abs(m);
    sm2 += m * m;
    se += e;
    se2 += e * e;
  }
  sm /= measure;
  sam /= measure;
  sm2 /= measure;
  se /= measure;
  se2 /= measure;
  return {
    kT,
    absM: sam,
    m: sm,
    e: se,
    heatCapacity: (N * Math.max(0, se2 - se * se)) / (kT * kT),
    susceptibility: (N * Math.max(0, sm2 - sam * sam)) / kT,
  };
}

/**
 * Apply live inputs (P2-D3): the change `reconfigure` makes for kT and h, so the run is
 * bit-identical to changing the params in place. Values already in effect change nothing, and
 * cost nothing.
 */
export function applyMonteCarloInputs(s: MonteCarloState, inputs: MonteCarloInputs): void {
  if (inputs.kT !== s.kT || inputs.h !== s.h) setConditions(s, s.J, inputs.kT, inputs.h);
}

/** What a host should know (contract v2): a temperature in effect outside the envelope. */
export function monteCarloDiagnostics(s: MonteCarloState, p: MonteCarloParams): Diagnostic[] {
  return envelopeDiagnostics(MONTE_CARLO_MANIFEST, p, { kT: s.kT, h: s.h });
}

/** The layout `saveMonteCarlo` writes; a change of layout gets a new number. */
const SAVE_LAYOUT = 1;

/**
 * The state as numbers (P4-D3): the lattice's side, the spins, the coupling, temperature and
 * field in effect, the running energy and magnetisation (saved, not recounted: a recount can
 * differ in its last bits), the sweeps done and the last acceptance rate. The acceptance
 * table follows from J, kT and h, so `restoreMonteCarlo` refills it.
 */
export function saveMonteCarlo(s: MonteCarloState): Float64Array {
  return packState(SAVE_LAYOUT, [s.L, s.s, s.J, s.kT, s.h, s.E, s.M, s.t, s.acceptRate]);
}

/** A state rebuilt from `saveMonteCarlo`'s numbers, under the params it was saved with. */
export function restoreMonteCarlo(data: Float64Array, p: MonteCarloParams): MonteCarloState {
  const r = new StateReader(data, SAVE_LAYOUT, 'monte-carlo');
  const L = r.integer(1);
  expectSize('monte-carlo', 'L', L, Math.round(p.L));
  const N = L * L;
  // The same order of fields as `createLattice`, so V8 gives both states one shape.
  const s: MonteCarloState = {
    L,
    N,
    s: r.into(new Int8Array(N)),
    J: r.number(),
    kT: r.number(),
    h: r.number(),
    E: r.number(),
    M: r.number(),
    accept: new Float64Array(10),
    t: r.number(),
    acceptRate: r.number(),
  };
  r.end();
  fillAcceptance(s);
  return s;
}

export const monteCarlo: EngineV2<
  MonteCarloParams,
  MonteCarloInputs,
  MonteCarloState,
  MonteCarloObservables
> = {
  id: 'monte-carlo',
  title: 'Monte Carlo spins',
  params,
  manifest: MONTE_CARLO_MANIFEST,

  init(p, rng) {
    return createLattice(
      Math.round(p.L),
      p.model === MC_MODELS.ising ? 1 : 0,
      p.kT,
      p.h,
      p.start,
      rng,
    );
  },

  timestep: () => 1,

  step(s, _p, dt, rng) {
    const sweeps = Math.max(1, Math.round(dt));
    for (let k = 0; k < sweeps; k++) sweep(s, rng);
  },

  observe(s) {
    const m = s.M / s.N;
    const e = s.E / s.N;
    return {
      t: s.t,
      m,
      absM: Math.abs(m),
      m2: m * m,
      e,
      e2: e * e,
      acceptRate: s.acceptRate,
      upFraction: (1 + m) / 2,
    };
  },

  reconfigure(s, prev, next) {
    if (Math.round(next.L) !== s.L || next.start !== prev.start) return false;
    setConditions(s, next.model === MC_MODELS.ising ? 1 : 0, next.kT, next.h);
    return true;
  },

  applyInputs: (s, inputs) => applyMonteCarloInputs(s, inputs),
  diagnostics: (s, p) => monteCarloDiagnostics(s, p),

  save: (s) => saveMonteCarlo(s),
  restore: (data, p) => restoreMonteCarlo(data, p),

  actions: {
    /** Every spin up: ordered, and a ground state when h ≥ 0 (all down is one when h ≤ 0). */
    allUp(s) {
      s.s.fill(1);
      const t = totals(s);
      s.E = t.E;
      s.M = t.M;
    },
    /** Every spin random: the infinite-temperature state. */
    randomize(s, _p, rng) {
      for (let i = 0; i < s.N; i++) s.s[i] = rng.next() < 0.5 ? 1 : -1;
      const t = totals(s);
      s.E = t.E;
      s.M = t.M;
    },
    /** Flip every spin: in zero field the energy is unchanged, the magnetization reversed. */
    flipAll(s) {
      for (let i = 0; i < s.N; i++) s.s[i] = -s.s[i]! as -1 | 1;
      const t = totals(s);
      s.E = t.E;
      s.M = t.M;
    },
  },

  snapshot(s) {
    const out = new Float32Array(MC_SNAPSHOT_HEADER + s.N);
    out[0] = s.L;
    out[1] = s.J;
    out[2] = s.kT;
    out[3] = s.h;
    out[4] = s.M / s.N;
    out[5] = s.E / s.N;
    out[6] = s.t;
    out[7] = s.acceptRate;
    for (let i = 0; i < s.N; i++) out[MC_SNAPSHOT_HEADER + i] = s.s[i]!;
    return out;
  },
};

export const MC_SNAPSHOT_HEADER = 8;

export interface MonteCarloSnapshot {
  L: number;
  J: number;
  kT: number;
  h: number;
  m: number;
  e: number;
  t: number;
  acceptRate: number;
  /** ±1 per site, row by row. */
  spins: Float32Array;
}

/** Read a buffer produced by `monteCarlo.snapshot`. */
export function decodeMonteCarloSnapshot(buf: Float32Array): MonteCarloSnapshot {
  return {
    L: buf[0]!,
    J: buf[1]!,
    kT: buf[2]!,
    h: buf[3]!,
    m: buf[4]!,
    e: buf[5]!,
    t: buf[6]!,
    acceptRate: buf[7]!,
    spins: buf.subarray(MC_SNAPSHOT_HEADER),
  };
}
