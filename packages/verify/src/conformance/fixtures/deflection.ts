/**
 * A small, correct steady engine (ADR 0031), for the conformance tests: a cantilever's tip
 * deflection under a live load, F L³ / 3EI. A step evaluates it for the load in effect; only
 * `t`, which is in the snapshot's header too, records that a step was taken.
 */

import { StateReader, envelopeDiagnostics, exact, packState } from '@simengr/kernel';
import type { EngineManifest, EngineV2, ParamSchema } from '@simengr/kernel';

export interface DeflectionParams extends Record<string, number> {
  EI: number;
  L: number;
}
export interface DeflectionInputs extends Record<string, number> {
  F: number;
}
export interface DeflectionState {
  F: number;
  tip: number;
  t: number;
}

export const deflectionParams: ParamSchema<DeflectionParams> = {
  EI: { key: 'EI', quantity: 'EI', min: 1, max: 1e6, default: 100, scale: 'log' },
  L: { key: 'L', quantity: 'L', min: 0.1, max: 10, default: 1 },
};

export const deflectionManifest: EngineManifest = {
  id: 'deflection',
  version: '0.1.0',
  contract: '2',
  model: 'Tip deflection of a cantilever under a point load',
  steady: true,
  observables: [
    { key: 't', quantity: 't', kind: 'instant' },
    { key: 'tip', quantity: 'L', kind: 'instant', label: 'Tip deflection' },
  ],
  inputs: [{ key: 'F', quantity: 'F', min: -100, max: 100, default: 10 }],
  snapshot: { type: 'float32', header: [{ key: 'tip' }, { key: 't' }], arrays: [] },
  envelope: {},
  cost: { per: 'step', ns: [1, 50], machine: 'any', measured: '2026-12-22' },
  references: [],
};

export const deflection: EngineV2<DeflectionParams, DeflectionInputs, DeflectionState> = {
  id: 'deflection',
  title: 'Deflection',
  params: deflectionParams,
  manifest: deflectionManifest,
  init: (p) => ({ F: 10, tip: (10 * exact.pow(p.L, 3)) / (3 * p.EI), t: 0 }),
  timestep: () => 1,
  step(s, p, dt) {
    s.tip = (s.F * exact.pow(p.L, 3)) / (3 * p.EI);
    s.t += dt;
  },
  observe: (s) => ({ t: s.t, tip: s.tip }),
  snapshot: (s) => Float32Array.of(s.tip, s.t),
  reconfigure(s, _prev, next) {
    s.tip = (s.F * exact.pow(next.L, 3)) / (3 * next.EI);
    return true;
  },
  applyInputs(s, inputs) {
    s.F = inputs.F;
  },
  diagnostics: (s, p) => envelopeDiagnostics(deflectionManifest, p, { F: s.F }),
  save: (s) => packState(1, [s.F, s.tip, s.t]),
  restore(data) {
    const r = new StateReader(data, 1, 'deflection');
    const s = { F: r.number(), tip: r.number(), t: r.number() };
    r.end();
    return s;
  },
};
