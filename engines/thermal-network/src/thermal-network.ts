/**
 * Thermal Network (architecture §4, curriculum 2.1 and 2.5): up to three bodies, each with a
 * constant heat capacity C_i, exchanging heat through contacts of conductance G:
 *
 *   C_i dT_i/dt = Σ_j G (T_j − T_i).
 *
 * Integrated with classical RK4. Every stage moves heat between pairs of bodies, so the total
 * energy Σ C_i T_i is conserved to rounding error, and the heat through each contact is tallied
 * with the same RK4 weights (so Σ Q matches the bodies' energy changes exactly).
 *
 * Bodies A and B are always present. Body C's role depends on the layout:
 * - pair: absent (isolated, hidden by the view);
 * - chain: A–B–C in a row;
 * - thermometer: a small body that touches A or B, never both (action `moveThermometer`);
 * - triangle: every body touches every other.
 *
 * Entropy needs no tally: with constant C, ΔS_i = C_i ln(T_i / T_i0) exactly.
 */

import { StateReader, exact, packState } from '@simengr/kernel';
import type { Diagnostic, EngineV2, ParamSchema } from '@simengr/kernel';
import { THERMAL_NETWORK_MANIFEST } from './manifest.js';

export const LAYOUTS = { pair: 0, chain: 1, thermometer: 2, triangle: 3 } as const;

/** Contacts by index: 0 = A–B, 1 = B–C, 2 = A–C. */
const LINKS: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 2],
  [0, 2],
];

export interface ThermalNetworkParams extends Record<string, number> {
  layout: number;
  TA: number;
  TB: number;
  TC: number;
  CA: number;
  CB: number;
  CC: number;
  G: number;
}

export interface ThermalNetworkState {
  readonly T: Float64Array;
  readonly T0: Float64Array;
  readonly C: Float64Array;
  /** Which contacts conduct (1) or not (0), by link index. */
  readonly active: Float64Array;
  /** Heat through each contact since the start, J, positive from its first body to its second. */
  readonly Q: Float64Array;
  /** Present heat flow through each contact, W (same sign convention). */
  readonly flow: Float64Array;
  /** Body the thermometer touches in the thermometer layout: 0 = A, 1 = B. */
  thermoAt: number;
  layout: number;
  t: number;
  // RK4 scratch (no allocation in step)
  readonly k: Float64Array;
  readonly tmp: Float64Array;
  readonly qk: Float64Array;
  /** Views into `k` and `qk`, one per RK4 stage, made once so `step` allocates nothing. */
  readonly dT: readonly [Float64Array, Float64Array, Float64Array, Float64Array];
  readonly q: readonly [Float64Array, Float64Array, Float64Array, Float64Array];
}

/** The four 3-element stage views into a 12-element scratch array. */
function stages(a: Float64Array): [Float64Array, Float64Array, Float64Array, Float64Array] {
  return [a.subarray(0, 3), a.subarray(3, 6), a.subarray(6, 9), a.subarray(9, 12)];
}

export interface ThermalNetworkObservables extends Record<string, number> {
  t: number;
  TA: number;
  TB: number;
  TC: number;
  /** Temperature the bodies touching A would settle at if left alone (from their energy). */
  Tf: number;
  QAB: number;
  QBC: number;
  QAC: number;
  /** Heat flow rates, W. */
  flowAB: number;
  flowBC: number;
  flowAC: number;
  dSA: number;
  dSB: number;
  dSC: number;
  /** Total entropy change of the bodies, J/K (never negative). */
  dS: number;
  /** Rate of entropy production, W/K. */
  Sdot: number;
  /** Σ C_i (T_i − T_i0): zero up to rounding (energy is conserved). */
  dU: number;
  layout: number;
  thermoAt: number;
}

const params: ParamSchema<ThermalNetworkParams> = {
  layout: {
    key: 'layout',
    min: 0,
    max: 3,
    default: LAYOUTS.pair,
    label: 'Arrangement',
    options: [
      { value: LAYOUTS.pair, label: 'Two bodies' },
      { value: LAYOUTS.chain, label: 'Three in a row' },
      { value: LAYOUTS.thermometer, label: 'Two bodies and a thermometer' },
      { value: LAYOUTS.triangle, label: 'Three, all touching' },
    ],
  },
  TA: {
    key: 'TA',
    quantity: 'T',
    min: 100,
    max: 1000,
    default: 360,
    label: 'Start temperature of A',
    symbol: 'T_A',
    unit: 'K',
  },
  TB: {
    key: 'TB',
    quantity: 'T',
    min: 100,
    max: 1000,
    default: 280,
    label: 'Start temperature of B',
    symbol: 'T_B',
    unit: 'K',
  },
  TC: {
    key: 'TC',
    quantity: 'T',
    min: 100,
    max: 1000,
    default: 300,
    label: 'Start temperature of C',
    symbol: 'T_C',
    unit: 'K',
    relevantWhen: { key: 'layout', values: [LAYOUTS.chain, LAYOUTS.thermometer, LAYOUTS.triangle] },
  },
  CA: {
    key: 'CA',
    quantity: 'C',
    min: 10,
    max: 1e6,
    default: 4184,
    scale: 'log',
    label: 'Heat capacity of A',
    symbol: 'C_A',
    unit: 'J/K',
  },
  CB: {
    key: 'CB',
    quantity: 'C',
    min: 10,
    max: 1e6,
    default: 4184,
    scale: 'log',
    label: 'Heat capacity of B',
    symbol: 'C_B',
    unit: 'J/K',
  },
  CC: {
    key: 'CC',
    quantity: 'C',
    min: 10,
    max: 1e6,
    default: 4184,
    scale: 'log',
    label: 'Heat capacity of C',
    symbol: 'C_C',
    unit: 'J/K',
    relevantWhen: { key: 'layout', values: [LAYOUTS.chain, LAYOUTS.thermometer, LAYOUTS.triangle] },
  },
  G: {
    key: 'G',
    quantity: 'G',
    min: 0.1,
    max: 1000,
    default: 10,
    scale: 'log',
    label: 'Contact conductance',
    unit: 'W/K',
  },
};

function setLinks(s: ThermalNetworkState): void {
  const a = s.active;
  a.fill(0);
  switch (s.layout) {
    case LAYOUTS.pair:
      a[0] = 1;
      break;
    case LAYOUTS.chain:
      a[0] = 1;
      a[1] = 1;
      break;
    case LAYOUTS.thermometer:
      if (s.thermoAt === 0) a[2] = 1;
      else a[1] = 1;
      break;
    default:
      a.fill(1);
  }
}

/** Heat flow through each active link at temperatures T, into `out` (W). */
function flows(s: ThermalNetworkState, G: number, T: Float64Array, out: Float64Array): void {
  for (let l = 0; l < 3; l++) {
    const i = LINKS[l]![0];
    const j = LINKS[l]![1];
    out[l] = s.active[l] ? G * (T[i]! - T[j]!) : 0;
  }
}

/** dT/dt into `dT`, and the link flows into `q`. */
function derivative(
  s: ThermalNetworkState,
  G: number,
  T: Float64Array,
  dT: Float64Array,
  q: Float64Array,
): void {
  flows(s, G, T, q);
  dT.fill(0);
  for (let l = 0; l < 3; l++) {
    const i = LINKS[l]![0];
    const j = LINKS[l]![1];
    dT[i]! -= q[l]! / s.C[i]!;
    dT[j]! += q[l]! / s.C[j]!;
  }
}

/** The bodies connected to body 0 (A) through active links, as a bit mask. */
function componentOfA(s: ThermalNetworkState): number {
  let mask = 1;
  for (let pass = 0; pass < 3; pass++) {
    for (let l = 0; l < 3; l++) {
      if (!s.active[l]) continue;
      const [i, j] = LINKS[l]!;
      if (mask & (1 << i) || mask & (1 << j)) mask |= (1 << i) | (1 << j);
    }
  }
  return mask;
}

/** What a host should know (contract v2): the energy ledger past its bound. */
export function thermalNetworkDiagnostics(s: ThermalNetworkState): Diagnostic[] {
  let dU = 0;
  for (let i = 0; i < 3; i++) dU += s.C[i]! * (s.T[i]! - s.T0[i]!);
  const bound = THERMAL_NETWORK_MANIFEST.ledgers![0]!.tolerance.bound;
  if (!(Math.abs(dU) > bound)) return [];
  return [
    {
      code: 'ledger-drift',
      severity: 'warning',
      key: 'dU',
      message: `the energy ledger is open by ${Math.abs(dU).toPrecision(3)} J, past its bound of ${bound} J`,
    },
  ];
}

/** No inputs in phase 2 (P2-D3): G is the only candidate, and the timestep depends on it. */
export type ThermalNetworkInputs = Record<string, never>;

/** The layout `save` writes; a change of layout gets a new number. */
const SAVE_LAYOUT = 1;

export const thermalNetwork: EngineV2<
  ThermalNetworkParams,
  ThermalNetworkInputs,
  ThermalNetworkState,
  ThermalNetworkObservables
> = {
  id: 'thermal-network',
  title: 'Thermal Network',
  params,
  manifest: THERMAL_NETWORK_MANIFEST,
  diagnostics: (s) => thermalNetworkDiagnostics(s),

  init(p) {
    const k = new Float64Array(12);
    const qk = new Float64Array(12);
    const s: ThermalNetworkState = {
      T: Float64Array.of(p.TA, p.TB, p.TC),
      T0: Float64Array.of(p.TA, p.TB, p.TC),
      C: Float64Array.of(p.CA, p.CB, p.CC),
      active: new Float64Array(3),
      Q: new Float64Array(3),
      flow: new Float64Array(3),
      thermoAt: 0,
      layout: p.layout,
      t: 0,
      k,
      tmp: new Float64Array(3),
      qk,
      dT: stages(k),
      q: stages(qk),
    };
    setLinks(s);
    flows(s, p.G, s.T, s.flow);
    return s;
  },

  timestep(p) {
    // Pace: about 0.005 time constants per frame at the default 120 steps per frame, where the
    // time constant is set by A and B. Never more than 1/20 of the fastest body's own time
    // constant (RK4 is then accurate to ~1e-9 per step).
    const typical = Math.sqrt(p.CA * p.CB) / p.G;
    const fastest = Math.min(p.CA, p.CB, p.CC) / (2 * p.G);
    return Math.min(typical / 25_000, fastest / 20);
  },

  step(s, p, dt) {
    const { T, tmp } = s;
    const G = p.G;
    // Indexing, not destructuring: destructuring an array allocates an iterator.
    const dT1 = s.dT[0],
      dT2 = s.dT[1],
      dT3 = s.dT[2],
      dT4 = s.dT[3];
    const q1 = s.q[0],
      q2 = s.q[1],
      q3 = s.q[2],
      q4 = s.q[3];
    derivative(s, G, T, dT1, q1);
    for (let i = 0; i < 3; i++) tmp[i] = T[i]! + 0.5 * dt * dT1[i]!;
    derivative(s, G, tmp, dT2, q2);
    for (let i = 0; i < 3; i++) tmp[i] = T[i]! + 0.5 * dt * dT2[i]!;
    derivative(s, G, tmp, dT3, q3);
    for (let i = 0; i < 3; i++) tmp[i] = T[i]! + dt * dT3[i]!;
    derivative(s, G, tmp, dT4, q4);
    // Update through the link heats, so each body's energy change is exactly the heat it got.
    for (let l = 0; l < 3; l++) {
      const dq = (dt / 6) * (q1[l]! + 2 * q2[l]! + 2 * q3[l]! + q4[l]!);
      s.Q[l]! += dq;
      const i = LINKS[l]![0];
      const j = LINKS[l]![1];
      T[i]! -= dq / s.C[i]!;
      T[j]! += dq / s.C[j]!;
    }
    s.t += dt;
    flows(s, G, T, s.flow);
  },

  observe(s) {
    const { T, T0, C } = s;
    const dSA = C[0]! * exact.log(T[0]! / T0[0]!);
    const dSB = C[1]! * exact.log(T[1]! / T0[1]!);
    const dSC = C[2]! * exact.log(T[2]! / T0[2]!);
    const mask = componentOfA(s);
    let cT = 0,
      cSum = 0;
    for (let i = 0; i < 3; i++) {
      if (mask & (1 << i)) {
        cT += C[i]! * T[i]!;
        cSum += C[i]!;
      }
    }
    let Sdot = 0;
    for (let l = 0; l < 3; l++) {
      const [i, j] = LINKS[l]!;
      Sdot += s.flow[l]! * (1 / T[j]! - 1 / T[i]!);
    }
    let dU = 0;
    for (let i = 0; i < 3; i++) dU += C[i]! * (T[i]! - T0[i]!);
    return {
      t: s.t,
      TA: T[0]!,
      TB: T[1]!,
      TC: T[2]!,
      Tf: cT / cSum,
      QAB: s.Q[0]!,
      QBC: s.Q[1]!,
      QAC: s.Q[2]!,
      flowAB: s.flow[0]!,
      flowBC: s.flow[1]!,
      flowAC: s.flow[2]!,
      dSA,
      dSB,
      dSC,
      dS: dSA + dSB + dSC,
      Sdot,
      dU,
      layout: s.layout,
      thermoAt: s.thermoAt,
    };
  },

  reconfigure(s, prev, next) {
    for (const k of ['TA', 'TB', 'TC', 'CA', 'CB', 'CC'] as const) {
      if (prev[k] !== next[k]) return false;
    }
    if (prev.layout !== next.layout) {
      s.layout = next.layout;
      s.thermoAt = 0;
      setLinks(s);
    }
    flows(s, next.G, s.T, s.flow);
    return true;
  },

  /**
   * The state as numbers (P4-D3): temperatures, start temperatures, capacities, contacts,
   * heats, flows, the thermometer's place, the layout and the time. The RK4 scratch is not
   * saved.
   */
  save(s) {
    return packState(SAVE_LAYOUT, [
      s.T,
      s.T0,
      s.C,
      s.active,
      s.Q,
      s.flow,
      s.thermoAt,
      s.layout,
      s.t,
    ]);
  },

  restore(data) {
    const r = new StateReader(data, SAVE_LAYOUT, 'thermal-network');
    const k = new Float64Array(12);
    const qk = new Float64Array(12);
    const s: ThermalNetworkState = {
      T: r.float64(3),
      T0: r.float64(3),
      C: r.float64(3),
      active: r.float64(3),
      Q: r.float64(3),
      flow: r.float64(3),
      thermoAt: r.integer(0, 1),
      layout: r.integer(0, 3),
      t: r.number(),
      k,
      tmp: new Float64Array(3),
      qk,
      dT: stages(k),
      q: stages(qk),
    };
    r.end();
    return s;
  },

  cumulative: ['QAB', 'QBC', 'QAC'],

  actions: {
    /** Thermometer layout: lift the thermometer off one body and put it on the other. */
    moveThermometer(s, p) {
      if (s.layout !== LAYOUTS.thermometer) return;
      s.thermoAt = 1 - s.thermoAt;
      setLinks(s);
      flows(s, p.G, s.T, s.flow);
    },
  },

  snapshot(s) {
    return Float32Array.of(
      s.layout,
      s.thermoAt,
      s.T[0]!,
      s.T[1]!,
      s.T[2]!,
      s.C[0]!,
      s.C[1]!,
      s.C[2]!,
      s.flow[0]!,
      s.flow[1]!,
      s.flow[2]!,
      s.T0[0]!,
      s.T0[1]!,
      s.T0[2]!,
    );
  },
};

export interface NetworkSnapshot {
  layout: number;
  thermoAt: number;
  /** Temperatures of A, B, C, K. */
  T: [number, number, number];
  T0: [number, number, number];
  C: [number, number, number];
  /** Heat flow through A–B, B–C, A–C, W (positive from the first body to the second). */
  flow: [number, number, number];
}

/** Read a buffer produced by `thermalNetwork.snapshot`. */
export function decodeNetworkSnapshot(buf: ArrayLike<number>): NetworkSnapshot {
  return {
    layout: buf[0]!,
    thermoAt: buf[1]!,
    T: [buf[2]!, buf[3]!, buf[4]!],
    C: [buf[5]!, buf[6]!, buf[7]!],
    flow: [buf[8]!, buf[9]!, buf[10]!],
    T0: [buf[11]!, buf[12]!, buf[13]!],
  };
}
