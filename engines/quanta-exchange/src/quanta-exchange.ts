/**
 * Quanta Exchange (architecture §4, curriculum 2.6 and 2.8): entropy as counting.
 *
 * Solids mode: two Einstein solids, A with N_A oscillators and B with N_B, sharing q identical
 * energy quanta. Each step picks an oscillator uniformly; if it holds a quantum, one quantum
 * hops to an oscillator picked uniformly (from both solids when they touch, else from the same
 * solid). The hop i → j and its reverse j → i are equally likely, so the dynamics is symmetric
 * and every microstate is equally likely in the stationary distribution: the fundamental
 * assumption of statistical mechanics, built in and testable (the hop-symmetry claim). The macrostate q_A then wanders towards, and
 * fluctuates about, the value with the most microstates, where ∂ln Ω_A/∂q_A = ∂ln Ω_B/∂q_B:
 * equal temperatures.
 *
 * Urn mode (Ehrenfest): N numbered balls in two urns; each step a random ball changes urn.
 * The same story in its simplest form: N_L drifts to N/2 and stays near it. One ball moves
 * every step, so the chain has period 2: the stationary distribution of N_L is binomial, and
 * it is what a long time average gives, not the distribution at any one fixed time.
 *
 * Time is counted in steps (one hop attempt per step, timestep 1).
 */

import type { EngineV2, ParamSchema } from '@simengr/kernel';
import { lnMultiplicity, sharedQuanta } from '@simengr/equations/models/einstein-solid';
import { StateReader, exact, expectSize, lnBinomial, packState } from '@simengr/kernel';
import { k_B as K_B } from '@simengr/kernel/constants';
import { QUANTA_EXCHANGE_MANIFEST } from './manifest.js';

const k_B = K_B.value;
const EV = 1.602_176_634e-19;

export const QUANTA_MODES = { solids: 0, urn: 1 } as const;
export const CONTACT = { isolated: 0, touching: 1 } as const;

export interface QuantaExchangeParams extends Record<string, number> {
  mode: number;
  NA: number;
  NB: number;
  q: number;
  /** Fraction of the quanta that start in A. */
  startA: number;
  contact: number;
  /** Size of one quantum, J. */
  eps: number;
  /** Urn mode: number of balls. */
  balls: number;
  /** Urn mode: fraction of balls that start in the left urn. */
  startL: number;
}

/** Live inputs (P2-D3): contact and the size of a quantum, which a running system takes in place. */
export interface QuantaExchangeInputs extends Record<string, number> {
  contact: number;
  eps: number;
}

export interface QuantaExchangeState {
  mode: number;
  /** Quanta on each oscillator, A's first (solids) or the urn of each ball, 0 = left (urn). */
  readonly n: Int32Array;
  NA: number;
  NB: number;
  q: number;
  qA: number;
  /** Urn: balls in the left urn. */
  NL: number;
  contact: number;
  eps: number;
  t: number;
  /** Equilibrium probability of each q_A when the solids touch (index q_A). */
  dist: Float64Array;
  mostProbable: number;
  lnOmegaMax: number;
}

export interface QuantaExchangeObservables extends Record<string, number> {
  t: number;
  mode: number;
  qA: number;
  qB: number;
  /** Fraction of the quanta in A (solids) or of the balls on the left (urn). */
  fracA: number;
  /** ln of the number of microstates of A, of B, and of the whole (A and B together). */
  lnOmegaA: number;
  lnOmegaB: number;
  lnOmega: number;
  /** S = k_B ln Ω of the whole, J/K. */
  S: number;
  /** ln Ω at the most probable macrostate minus ln Ω now: how far from the peak (≥ 0). */
  lnOmegaDeficit: number;
  /** Temperatures from each solid's energy per oscillator, K (0 when it holds no quanta). */
  TA: number;
  TB: number;
  /** Equilibrium probability of the present q_A (solids in contact) or N_L (urn). */
  pNow: number;
  mostProbable: number;
  NL: number;
}

const params: ParamSchema<QuantaExchangeParams> = {
  mode: {
    key: 'mode',
    min: 0,
    max: 1,
    default: QUANTA_MODES.solids,
    label: 'System',
    options: [
      { value: QUANTA_MODES.solids, label: 'Two Einstein solids' },
      { value: QUANTA_MODES.urn, label: 'Ehrenfest urn' },
    ],
  },
  NA: {
    key: 'NA',
    quantity: 'N',
    min: 1,
    max: 400,
    default: 40,
    step: 1,
    integer: true,
    label: 'Oscillators in A',
    symbol: 'N_A',
    relevantWhen: { key: 'mode', values: [QUANTA_MODES.solids] },
  },
  NB: {
    key: 'NB',
    quantity: 'N',
    min: 1,
    max: 1000,
    default: 40,
    step: 1,
    integer: true,
    label: 'Oscillators in B',
    symbol: 'N_B',
    relevantWhen: { key: 'mode', values: [QUANTA_MODES.solids] },
  },
  q: {
    key: 'q',
    quantity: 'num',
    min: 0,
    max: 2000,
    default: 80,
    step: 1,
    integer: true,
    label: 'Energy quanta',
    symbol: 'q',
    unit: '1',
    relevantWhen: { key: 'mode', values: [QUANTA_MODES.solids] },
  },
  startA: {
    key: 'startA',
    quantity: 'prob',
    min: 0,
    max: 1,
    default: 1,
    step: 0.05,
    label: 'Share of quanta starting in A',
    symbol: 'q_A/q',
    unit: '1',
    relevantWhen: { key: 'mode', values: [QUANTA_MODES.solids] },
  },
  contact: {
    key: 'contact',
    min: 0,
    max: 1,
    default: CONTACT.touching,
    label: 'Contact',
    options: [
      { value: CONTACT.isolated, label: 'Separated' },
      { value: CONTACT.touching, label: 'Touching' },
    ],
    relevantWhen: { key: 'mode', values: [QUANTA_MODES.solids] },
  },
  eps: {
    key: 'eps',
    quantity: 'E',
    min: 0.001 * EV,
    max: 0.1 * EV,
    default: 0.01 * EV,
    scale: 'log',
    label: 'Size of one quantum',
    symbol: '\\varepsilon',
    unit: 'eV',
    relevantWhen: { key: 'mode', values: [QUANTA_MODES.solids] },
  },
  balls: {
    key: 'balls',
    quantity: 'N',
    min: 2,
    max: 1000,
    default: 100,
    step: 1,
    integer: true,
    label: 'Balls',
    symbol: 'N',
    relevantWhen: { key: 'mode', values: [QUANTA_MODES.urn] },
  },
  startL: {
    key: 'startL',
    quantity: 'prob',
    min: 0,
    max: 1,
    default: 1,
    step: 0.05,
    label: 'Share of balls starting on the left',
    symbol: 'N_L/N',
    unit: '1',
    relevantWhen: { key: 'mode', values: [QUANTA_MODES.urn] },
  },
};

/**
 * The large-solid (Stirling) estimate of an Einstein solid's temperature, k_B T / ε =
 * 1 / ln(1 + N/q). It is not the exact temperature of a finite solid. At q = 0 it returns 0,
 * the formula's limit as q → 0: a convention, since a solid with no quanta has no
 * finite-difference temperature.
 */
export function einsteinTemperature(N: number, q: number, eps: number): number {
  return q > 0 ? eps / (k_B * exact.log1p(N / q)) : 0;
}

function equilibrium(s: QuantaExchangeState) {
  if (s.mode === QUANTA_MODES.urn) {
    const N = s.NA;
    const dist = new Float64Array(N + 1);
    for (let k = 0; k <= N; k++) dist[k] = exact.exp(lnBinomial(N, k) - N * Math.LN2);
    s.dist = dist;
    s.mostProbable = Math.floor(N / 2);
    s.lnOmegaMax = lnBinomial(N, s.mostProbable);
    return;
  }
  const d = sharedQuanta(s.NA, s.NB, s.q);
  s.dist = Float64Array.from(d.probability);
  s.mostProbable = d.mostProbable;
  s.lnOmegaMax = d.lnOmegaTotal[d.mostProbable]!;
}

/** Put k quanta on oscillators [from, from + count), each microstate equally likely. */
function scatter(
  n: Int32Array,
  from: number,
  count: number,
  k: number,
  rng: { int(n: number): number },
) {
  // Stars and bars: choose k star positions among k + count − 1 slots (Floyd's algorithm).
  for (let i = 0; i < count; i++) n[from + i] = 0;
  if (k === 0 || count === 0) return;
  const slots = k + count - 1;
  const chosen = new Set<number>();
  for (let j = slots - k; j < slots; j++) {
    const r = rng.int(j + 1);
    chosen.add(chosen.has(r) ? j : r);
  }
  let osc = 0;
  for (let p = 0; p < slots; p++) {
    if (chosen.has(p)) n[from + osc]!++;
    else osc++;
  }
}

/**
 * Apply live inputs (P2-D3): the changes `reconfigure` makes for contact and eps, so the run is
 * bit-identical to changing the params in place. Contact is either/or, so a value between
 * rounds to the nearer, as clamping a param does.
 */
export function applyQuantaExchangeInputs(
  s: QuantaExchangeState,
  inputs: QuantaExchangeInputs,
): void {
  s.contact = inputs.contact >= 0.5 ? CONTACT.touching : CONTACT.isolated;
  s.eps = inputs.eps;
}

/** The layout `save` writes; a change of layout gets a new number. */
const SAVE_LAYOUT = 1;

export const quantaExchange: EngineV2<
  QuantaExchangeParams,
  QuantaExchangeInputs,
  QuantaExchangeState,
  QuantaExchangeObservables
> = {
  id: 'quanta-exchange',
  title: 'Quanta Exchange',
  params,
  manifest: QUANTA_EXCHANGE_MANIFEST,

  init(p, rng) {
    const urn = p.mode === QUANTA_MODES.urn;
    const NA = urn ? Math.round(p.balls) : Math.round(p.NA);
    const NB = urn ? 0 : Math.round(p.NB);
    const n = new Int32Array(NA + NB);
    const s: QuantaExchangeState = {
      mode: urn ? QUANTA_MODES.urn : QUANTA_MODES.solids,
      n,
      NA,
      NB,
      q: urn ? 0 : Math.round(p.q),
      qA: 0,
      NL: 0,
      contact: p.contact,
      eps: p.eps,
      t: 0,
      dist: new Float64Array(1),
      mostProbable: 0,
      lnOmegaMax: 0,
    };
    if (urn) {
      // Balls 0 … NL−1 start on the left (which ones does not matter: they are shuffled at once).
      const NL = Math.round(p.startL * NA);
      for (let i = 0; i < NA; i++) n[i] = i < NL ? 0 : 1;
      s.NL = NL;
    } else {
      const qA = Math.round(p.startA * s.q);
      scatter(n, 0, NA, qA, rng);
      scatter(n, NA, NB, s.q - qA, rng);
      s.qA = qA;
    }
    equilibrium(s);
    return s;
  },

  timestep: () => 1,

  step(s, _p, dt, rng) {
    const moves = Math.max(1, Math.round(dt));
    const n = s.n;
    if (s.mode === QUANTA_MODES.urn) {
      const N = s.NA;
      for (let m = 0; m < moves; m++) {
        const i = rng.int(N);
        if (n[i] === 0) {
          n[i] = 1;
          s.NL--;
        } else {
          n[i] = 0;
          s.NL++;
        }
      }
      s.t += moves;
      return;
    }
    const NA = s.NA,
      M = s.NA + s.NB;
    const touching = s.contact === CONTACT.touching;
    for (let m = 0; m < moves; m++) {
      const i = rng.int(M);
      if (n[i] === 0) continue;
      let j: number;
      if (touching) j = rng.int(M);
      else j = i < NA ? rng.int(NA) : NA + rng.int(M - NA);
      n[i]!--;
      n[j]!++;
      if (i < NA && j >= NA) s.qA--;
      else if (i >= NA && j < NA) s.qA++;
    }
    s.t += moves;
  },

  observe(s) {
    if (s.mode === QUANTA_MODES.urn) {
      const N = s.NA;
      const lnOmega = lnBinomial(N, s.NL);
      return {
        t: s.t,
        mode: s.mode,
        qA: 0,
        qB: 0,
        fracA: s.NL / N,
        lnOmegaA: lnOmega,
        lnOmegaB: 0,
        lnOmega,
        S: k_B * lnOmega,
        lnOmegaDeficit: Math.max(0, s.lnOmegaMax - lnOmega),
        TA: 0,
        TB: 0,
        pNow: s.dist[s.NL] ?? 0,
        mostProbable: s.mostProbable,
        NL: s.NL,
      };
    }
    const qB = s.q - s.qA;
    const lnOmegaA = lnMultiplicity(s.NA, s.qA);
    const lnOmegaB = lnMultiplicity(s.NB, qB);
    const lnOmega = lnOmegaA + lnOmegaB;
    return {
      t: s.t,
      mode: s.mode,
      qA: s.qA,
      qB,
      fracA: s.q > 0 ? s.qA / s.q : 0,
      lnOmegaA,
      lnOmegaB,
      lnOmega,
      S: k_B * lnOmega,
      lnOmegaDeficit: Math.max(0, s.lnOmegaMax - lnOmega),
      TA: einsteinTemperature(s.NA, s.qA, s.eps),
      TB: einsteinTemperature(s.NB, qB, s.eps),
      pNow: s.dist[s.qA] ?? 0,
      mostProbable: s.mostProbable,
      NL: 0,
    };
  },

  reconfigure(s, prev, next) {
    for (const k of ['mode', 'NA', 'NB', 'q', 'startA', 'balls', 'startL'] as const) {
      if (prev[k] !== next[k]) return false;
    }
    s.contact = next.contact;
    s.eps = next.eps;
    return true;
  },

  applyInputs: (s, inputs) => applyQuantaExchangeInputs(s, inputs),

  /**
   * The state as numbers (P4-D3): the mode and sizes, the quanta on each oscillator (or each
   * ball's urn), the tallies, contact, ε and the time. The equilibrium distribution follows
   * from the sizes, so `restore` recomputes it.
   */
  save(s) {
    return packState(SAVE_LAYOUT, [
      s.mode,
      s.NA,
      s.NB,
      s.q,
      s.qA,
      s.NL,
      s.contact,
      s.eps,
      s.t,
      s.n,
    ]);
  },

  restore(data, p) {
    const r = new StateReader(data, SAVE_LAYOUT, 'quanta-exchange');
    const mode = r.integer(0, 1);
    const urn = mode === QUANTA_MODES.urn;
    expectSize('quanta-exchange', 'mode', mode, p.mode === QUANTA_MODES.urn ? 1 : 0);
    const NA = r.integer(0);
    const NB = r.integer(0);
    const q = r.integer(0);
    expectSize('quanta-exchange', urn ? 'balls' : 'NA', NA, Math.round(urn ? p.balls : p.NA));
    expectSize('quanta-exchange', 'NB', NB, urn ? 0 : Math.round(p.NB));
    expectSize('quanta-exchange', 'q', q, urn ? 0 : Math.round(p.q));
    // The same order of fields as `init`, so V8 gives both states one shape.
    const s: QuantaExchangeState = {
      mode,
      n: new Int32Array(NA + NB),
      NA,
      NB,
      q,
      qA: r.integer(0),
      NL: r.integer(0),
      contact: r.number(),
      eps: r.number(),
      t: r.number(),
      dist: new Float64Array(1),
      mostProbable: 0,
      lnOmegaMax: 0,
    };
    r.into(s.n);
    r.end();
    equilibrium(s);
    return s;
  },

  actions: {
    /** Solids: every quantum back into A. Urn: every ball back into the left urn. */
    gather(s, _p, rng) {
      if (s.mode === QUANTA_MODES.urn) {
        s.n.fill(0);
        s.NL = s.NA;
      } else {
        scatter(s.n, 0, s.NA, s.q, rng);
        scatter(s.n, s.NA, s.NB, 0, rng);
        s.qA = s.q;
      }
    },
  },

  snapshot(s) {
    // [mode, NA, NB, q, qA, NL, mostProbable, 0, ...n]
    const out = new Float32Array(QUANTA_SNAPSHOT_HEADER + s.n.length);
    out.set([s.mode, s.NA, s.NB, s.q, s.qA, s.NL, s.mostProbable, 0]);
    out.set(s.n, QUANTA_SNAPSHOT_HEADER);
    return out;
  },
};

export const QUANTA_SNAPSHOT_HEADER = 8;

export interface QuantaSnapshot {
  mode: number;
  NA: number;
  NB: number;
  q: number;
  qA: number;
  NL: number;
  mostProbable: number;
  /** Quanta per oscillator (solids) or urn per ball, 0 = left (urn). */
  n: Float32Array;
}

export function decodeQuantaSnapshot(buf: Float32Array): QuantaSnapshot {
  return {
    mode: buf[0]!,
    NA: buf[1]!,
    NB: buf[2]!,
    q: buf[3]!,
    qA: buf[4]!,
    NL: buf[5]!,
    mostProbable: buf[6]!,
    n: buf.subarray(QUANTA_SNAPSHOT_HEADER),
  };
}
