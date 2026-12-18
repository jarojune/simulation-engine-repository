/**
 * A small engine with a structured model (ADR 0027), for the protocol's tests (a copy of the
 * runtime's fixture, served with `--engine`): tanks that drain
 * at a rate set by a param and fill from a live input, each from the level the model gives it.
 * Results: the level in each tank. Restorable (P4-D3), with the model given back to `restore`.
 */

import { StateReader, packState } from '@simengr/kernel';
import type { EngineManifest, EngineV2, Observables, ParamSchema } from '@simengr/kernel';

export interface TankParams extends Record<string, number> {
  rate: number;
}
export interface TankInputs extends Record<string, number> {
  inflow: number;
}
export interface TankModel {
  readonly tanks: readonly { readonly id: string; readonly level: number }[];
}
interface TankState {
  readonly levels: Float64Array;
  readonly out: Readonly<Record<string, Float64Array>>;
  inflow: number;
  t: number;
}

const params: ParamSchema<TankParams> = {
  rate: { key: 'rate', min: 0, max: 1, default: 0.1 },
};

export const tanksManifest: EngineManifest = {
  id: 'tanks',
  version: '0.0.0',
  contract: '2',
  model: 'Tanks draining exponentially and filling from one inflow',
  observables: [
    { key: 't', quantity: 't', kind: 'instant' },
    { key: 'total', dimension: { m: 1 }, kind: 'instant' },
  ],
  inputs: [{ key: 'inflow', dimension: { m: 1, s: -1 }, min: 0, max: 1, default: 0 }],
  envelope: {},
  cost: { per: 'tank × step', ns: [1, 10], machine: 'any', measured: '2026-12-18' },
  references: [],
  modelInput: {
    description: 'Tanks, each with its starting level',
    schema: {
      type: 'object',
      required: ['tanks'],
      additionalProperties: false,
      properties: {
        tanks: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['id', 'level'],
            additionalProperties: false,
            properties: { id: { type: 'string' }, level: { type: 'number', minimum: 0 } },
          },
        },
      },
    },
    examples: [
      { id: 'one', label: 'One tank', model: { tanks: [{ id: 'a', level: 10 }] } },
      {
        id: 'three',
        label: 'Three tanks',
        model: {
          tanks: [
            { id: 'a', level: 1 },
            { id: 'b', level: 2 },
            { id: 'c', level: 3 },
          ],
        },
      },
    ],
  },
  results: [{ key: 'levels', of: '/tanks', dimension: { m: 1 } }],
};

function fresh(model: TankModel): TankState {
  const levels = Float64Array.from(model.tanks, (t) => t.level);
  return { levels, out: { levels }, inflow: 0, t: 0 };
}

export const tanks: EngineV2<TankParams, TankInputs, TankState, Observables, TankModel> = {
  id: 'tanks',
  title: 'Tanks',
  params,
  manifest: tanksManifest,
  init: (_p, _rng, model) => fresh(model!),
  timestep: () => 0.1,
  step(s, p, dt) {
    for (let i = 0; i < s.levels.length; i++)
      s.levels[i] = s.levels[i]! + (s.inflow - p.rate * s.levels[i]!) * dt;
    s.t += dt;
  },
  observe(s) {
    let total = 0;
    for (const l of s.levels) total += l;
    return { t: s.t, total };
  },
  results: (s) => s.out,
  reconfigure: () => true,
  applyInputs(s, inputs) {
    s.inflow = inputs.inflow;
  },
  save: (s) => packState(1, [s.levels.length, s.levels, s.inflow, s.t]),
  restore(data, _p, model) {
    const r = new StateReader(data, 1, 'tanks');
    const s = fresh(model!);
    const n = r.integer(1);
    if (n !== s.levels.length)
      throw new Error(`tanks: saved state has ${n} tanks, but the model has ${s.levels.length}`);
    r.into(s.levels);
    s.inflow = r.number();
    s.t = r.number();
    r.end();
    return s;
  },
};
