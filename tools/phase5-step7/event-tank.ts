/**
 * Phase 5, step 7 spike: a toy engine whose steps vary in length. A tank is filled by a pump
 * that a level switch turns on and off, and drained by a demand that follows a repeating
 * pattern and, optionally, by an orifice whose flow goes as the square root of the level. It
 * has the kinds of event EPANET stage 2 needs: a level reached, a control fired and a pattern
 * change.
 *
 * Flows are held between events, as EPANET holds them over a hydraulic step. Without the
 * orifice they are constant there, so the run is exact; with it, the method is first order in
 * the step.
 */

import { StateReader, packState } from '../../packages/kernel/src/index.js';
import type { EngineManifest, EngineV2, ParamSchema } from '../../packages/kernel/src/index.js';

export interface TankParams extends Record<string, number> {
  area: number;
  pump: number;
  demand: number;
  low: number;
  high: number;
  level0: number;
  leak: number;
  period: number;
  dt: number;
}
export interface TankInputs extends Record<string, number> {
  demandMultiplier: number;
}
export interface TankState {
  level: number;
  on: number;
  t: number;
  /** Whole pattern periods passed. */
  k: number;
  multiplier: number;
  events: number;
  /** When the last event happened, s. */
  tEvent: number;
  inflow: number;
  outflow: number;
}

const PATTERN = [0.5, 1.5, 1, 0.25];
const M3 = { m: 3 };

const params: ParamSchema<TankParams> = {
  area: { key: 'area', min: 1, max: 1000, default: 50 },
  pump: { key: 'pump', min: 0, max: 1, default: 0.03 },
  demand: { key: 'demand', min: 0, max: 1, default: 0.013 },
  low: { key: 'low', quantity: 'L', min: 0, max: 100, default: 1 },
  high: { key: 'high', quantity: 'L', min: 0, max: 100, default: 4 },
  level0: { key: 'level0', quantity: 'L', min: 0, max: 100, default: 2 },
  leak: { key: 'leak', min: 0, max: 0.01, default: 0 },
  period: { key: 'period', quantity: 't', min: 60, max: 86400, default: 7200 },
  dt: { key: 'dt', quantity: 't', min: 1, max: 7200, default: 3600 },
};

const manifest: EngineManifest = {
  id: 'event-tank',
  version: '0.0.0',
  contract: '2',
  model: 'Toy: a tank with a switched pump and a demand pattern',
  observables: [
    { key: 't', quantity: 't', kind: 'instant' },
    { key: 'level', quantity: 'L', kind: 'instant' },
    { key: 'on', dimension: {}, kind: 'instant' },
    { key: 'events', dimension: {}, kind: 'instant' },
    { key: 'tEvent', quantity: 't', kind: 'instant' },
    { key: 'inflow', dimension: M3, kind: 'cumulative' },
    { key: 'outflow', dimension: M3, kind: 'cumulative' },
    { key: 'balance', dimension: M3, kind: 'instant' },
  ],
  inputs: [{ key: 'demandMultiplier', dimension: {}, min: 0, max: 2, default: 1 }],
  ledgers: [
    {
      id: 'volume',
      equation: 'A (h − h₀) = V_in − V_out',
      residual: 'balance',
      flows: ['inflow', 'outflow'],
      tolerance: { class: 'rounding', bound: 1e-9 },
    },
  ],
  envelope: {},
  cost: { per: 'step', ns: [1, 1000], machine: 'any', measured: '2026-12-22' },
  references: [{ key: 'rossman-epanet-2-2' }],
};

const outflow = (s: TankState, p: TankParams) =>
  p.demand * PATTERN[s.k % PATTERN.length]! * s.multiplier +
  p.leak * Math.sqrt(Math.max(0, s.level));

/** Time to the next event with the present flows held, s. Reads the state, changes nothing. */
export function timeToEvent(s: TankState, p: TankParams): number {
  const net = s.on * p.pump - outflow(s, p);
  let tau = (s.k + 1) * p.period - s.t;
  if (s.on && net > 0) tau = Math.min(tau, ((p.high - s.level) * p.area) / net);
  if (!s.on && net < 0) tau = Math.min(tau, ((p.low - s.level) * p.area) / net);
  return Math.max(0, tau);
}

export type TankEngine = EngineV2<TankParams, TankInputs, TankState> & {
  /** The proposed member: the longest step that lands on the next event. */
  maxStep(state: TankState, params: TankParams): number;
};

export const eventTank: TankEngine = {
  id: 'event-tank',
  title: 'Event tank (spike)',
  params,
  manifest,
  cumulative: ['inflow', 'outflow'],
  init: (p) => ({
    level: p.level0,
    on: 1,
    t: 0,
    k: 0,
    multiplier: 1,
    events: 0,
    tEvent: 0,
    inflow: 0,
    outflow: 0,
  }),
  timestep: (p) => p.dt,
  maxStep: timeToEvent,
  step(s, p, dt) {
    // Covers dt whatever happens inside it: split at each event, at the time it falls due.
    let left = dt;
    while (left > 0) {
      const tau = timeToEvent(s, p);
      const h = Math.min(tau, left);
      const out = outflow(s, p);
      const net = s.on * p.pump - out;
      s.level += (net * h) / p.area;
      s.inflow += s.on * p.pump * h;
      s.outflow += out * h;
      s.t += h;
      left -= h;
      if (tau > h) break;
      if (s.t >= (s.k + 1) * p.period * (1 - 1e-15)) s.k++;
      else s.on = 1 - s.on;
      s.events++;
      s.tEvent = s.t;
    }
  },
  observe: (s, p) => ({
    t: s.t,
    level: s.level,
    on: s.on,
    events: s.events,
    tEvent: s.tEvent,
    inflow: s.inflow,
    outflow: s.outflow,
    balance: p.area * (s.level - p.level0) - s.inflow + s.outflow,
  }),
  applyInputs(s, inputs) {
    s.multiplier = inputs.demandMultiplier;
  },
  save: (s) =>
    packState(1, [s.level, s.on, s.t, s.k, s.multiplier, s.events, s.tEvent, s.inflow, s.outflow]),
  restore(data) {
    const r = new StateReader(data, 1, 'event-tank');
    const s = {
      level: r.number(),
      on: r.integer(0, 1),
      t: r.number(),
      k: r.integer(0),
      multiplier: r.number(),
      events: r.integer(0),
      tEvent: r.number(),
      inflow: r.number(),
      outflow: r.number(),
    };
    r.end();
    return s;
  },
};
