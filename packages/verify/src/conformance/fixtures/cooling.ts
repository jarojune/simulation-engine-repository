/**
 * A small, correct v2 engine for the conformance tests: one body cooling towards its
 * surroundings (Newton's law, explicit Euler), with the surroundings' temperature as a param
 * and as a live input (P2-D3), a heater action, two ledgers, a snapshot layout and restorable
 * state (P4-D3). The tests
 * break it in one way at a time.
 */

import { StateReader, envelopeDiagnostics, exact, packState } from '@simengr/kernel';
import type { EngineManifest, EngineV2, ParamSchema } from '@simengr/kernel';

export interface CoolingParams extends Record<string, number> {
  T0: number;
  Tamb: number;
  C: number;
  hA: number;
  mode: number;
}
export interface CoolingInputs extends Record<string, number> {
  Tamb: number;
}
export interface CoolingState {
  T: number;
  Tamb: number;
  t: number;
  /** Heat from the surroundings, J. */
  Q: number;
  /** Heat from the heater, J. */
  Qext: number;
  /** Entropy carried in with the heat, at the body's temperature at the start of each step, J/K. */
  Sin: number;
  readonly T0: number;
  readonly C: number;
  hA: number;
}

const J = { kg: 1, m: 2, s: -2 };
const JK = { kg: 1, m: 2, s: -2, K: -1 };

export const coolingParams: ParamSchema<CoolingParams> = {
  T0: { key: 'T0', quantity: 'T', min: 200, max: 1000, default: 400 },
  Tamb: { key: 'Tamb', quantity: 'T', min: 200, max: 1000, default: 300 },
  C: { key: 'C', min: 1, max: 1e6, default: 1000, scale: 'log' },
  hA: { key: 'hA', min: 0.01, max: 100, default: 1, scale: 'log' },
  mode: {
    key: 'mode',
    min: 0,
    max: 2,
    default: 0,
    options: [
      { value: 0, label: 'a' },
      { value: 1, label: 'b' },
      { value: 2, label: 'c' },
    ],
  },
};

export const coolingManifest: EngineManifest = {
  id: 'cooling',
  version: '0.1.0',
  contract: '2',
  model: "Lumped body, Newton's law of cooling, explicit Euler",
  observables: [
    { key: 't', quantity: 't', kind: 'instant' },
    { key: 'T', quantity: 'T', kind: 'instant' },
    { key: 'Q', dimension: J, kind: 'cumulative' },
    { key: 'Qext', dimension: J, kind: 'cumulative' },
    { key: 'Sin', dimension: JK, kind: 'cumulative' },
    { key: 'U0', dimension: J, kind: 'instant' },
    { key: 'balance', dimension: J, kind: 'instant' },
    { key: 'entropyBalance', dimension: JK, kind: 'instant' },
    { key: 'S', dimension: JK, kind: 'instant' },
  ],
  inputs: [{ key: 'Tamb', quantity: 'T', min: 200, max: 1000, default: 300, param: 'Tamb' }],
  ledgers: [
    {
      id: 'energy',
      equation: 'C(T − T₀) = Q + Q_ext',
      residual: 'balance',
      flows: ['Q', 'Qext'],
      tolerance: { class: 'rounding', bound: 1e-12, scale: 'U0' },
    },
    {
      id: 'entropy',
      equation: 'C ln(T/T₀) = S_in',
      residual: 'entropyBalance',
      flows: ['Sin'],
      tolerance: { class: 'order', order: 1, bound: 0.05, scale: 'S' },
    },
  ],
  snapshot: {
    type: 'float32',
    header: [
      { key: 'T', quantity: 'T' },
      { key: 'Tamb', quantity: 'T' },
    ],
    arrays: [{ key: 'heat', count: 1, fields: ['Q', 'Qext'] }],
  },
  envelope: { params: { hA: { min: 0.01, max: 10 } }, inputs: { Tamb: { min: 250, max: 600 } } },
  cost: { per: 'step', ns: [5, 50], machine: 'any', measured: '2026-12-11' },
  references: [{ key: 'incropera-2007', locator: '§5.2', supports: 'lumped capacitance' }],
};

export const cooling: EngineV2<CoolingParams, CoolingInputs, CoolingState> = {
  id: 'cooling',
  title: 'Cooling',
  params: coolingParams,
  manifest: coolingManifest,
  init: (p) => ({ T: p.T0, Tamb: p.Tamb, t: 0, Q: 0, Qext: 0, Sin: 0, T0: p.T0, C: p.C, hA: p.hA }),
  timestep: (p) => (0.01 * p.C) / p.hA,
  step(s, _p, dt) {
    const q = s.hA * (s.Tamb - s.T) * dt;
    s.Sin += q / s.T;
    s.T += q / s.C;
    s.Q += q;
    s.t += dt;
  },
  observe: (s) => ({
    t: s.t,
    T: s.T,
    Q: s.Q,
    Qext: s.Qext,
    Sin: s.Sin,
    U0: s.C * s.T0,
    balance: s.C * (s.T - s.T0) - s.Q - s.Qext,
    entropyBalance: s.C * exact.log(s.T / s.T0) - s.Sin,
    S: s.C,
  }),
  reconfigure(s, prev, next) {
    if (prev.T0 !== next.T0 || prev.C !== next.C) return false;
    s.Tamb = next.Tamb;
    s.hA = next.hA;
    return true;
  },
  applyInputs(s, inputs) {
    s.Tamb = inputs.Tamb;
  },
  diagnostics: (s, p) => envelopeDiagnostics(coolingManifest, p, { Tamb: s.Tamb }),
  cumulative: ['Q', 'Qext', 'Sin'],
  actions: {
    /** Add heat `args[0]` J (default 1000) from the heater. */
    heat(s, _p, _rng, args) {
      const dQ = args?.[0] ?? 1000;
      const T1 = s.T;
      s.T += dQ / s.C;
      s.Qext += dQ;
      s.Sin += s.C * exact.log(s.T / T1);
    },
  },
  snapshot: (s) => Float32Array.of(s.T, s.Tamb, s.Q, s.Qext),
  save: (s) => packState(1, [s.T, s.Tamb, s.t, s.Q, s.Qext, s.Sin, s.T0, s.C, s.hA]),
  restore(data) {
    const r = new StateReader(data, 1, 'cooling');
    const s: CoolingState = {
      T: r.number(),
      Tamb: r.number(),
      t: r.number(),
      Q: r.number(),
      Qext: r.number(),
      Sin: r.number(),
      T0: r.number(),
      C: r.number(),
      hA: r.number(),
    };
    r.end();
    return s;
  },
};
