/**
 * A small, correct v2 engine with a structured model (ADR 0027), for the conformance tests:
 * junctions in a line between an upstream reservoir, whose head is a live input, and a
 * downstream one at head 0, joined by linear links (flow = g × head difference). Each step
 * solves the junction heads by Gauss–Seidel to a tolerance set by a param, so its flow
 * balance is a ledger of class `solver` (ADR 0028). Results: the head at each junction and the
 * flow into it. The tests break it in one way at a time.
 */

import { StateReader, envelopeDiagnostics, packState } from '@simengr/kernel';
import type {
  Diagnostic,
  EngineManifest,
  EngineV2,
  Observables,
  ParamSchema,
} from '@simengr/kernel';

export interface LineParams extends Record<string, number> {
  /** Largest flow imbalance at any junction when the solve stops, m³/s. */
  tol: number;
  /** Conductance of the last link, into the downstream reservoir, m²/s. */
  gOut: number;
}
export interface LineInputs extends Record<string, number> {
  Hup: number;
}
export interface LineModel {
  readonly junctions: readonly {
    readonly id: string;
    readonly demand: number;
    readonly g: number;
  }[];
}
export interface LineState {
  readonly n: number;
  readonly demand: Float64Array;
  /** Conductance of the link upstream of each junction. */
  readonly g: Float64Array;
  readonly heads: Float64Array;
  readonly flows: Float64Array;
  readonly out: Readonly<Record<string, Float64Array>>;
  Hup: number;
  t: number;
  imbalance: number;
  iterations: number;
}

export const lineParams: ParamSchema<LineParams> = {
  tol: { key: 'tol', min: 1e-12, max: 1e-6, default: 1e-10, scale: 'log' },
  gOut: { key: 'gOut', min: 0.1, max: 10, default: 1, scale: 'log' },
};

const MAX_ITERATIONS = 100_000;

export const lineManifest: EngineManifest = {
  id: 'line',
  version: '0.1.0',
  contract: '2',
  model: 'Junctions in a line between two reservoirs, linear links, Gauss–Seidel solve',
  observables: [
    { key: 't', quantity: 't', kind: 'instant' },
    { key: 'inflow', dimension: { m: 3, s: -1 }, kind: 'instant', label: 'Flow in' },
    { key: 'imbalance', dimension: { m: 3, s: -1 }, kind: 'instant' },
  ],
  inputs: [{ key: 'Hup', dimension: { m: 1 }, min: 0, max: 100, default: 10 }],
  ledgers: [
    {
      id: 'flow-balance',
      equation: 'Σ flows in − demand = 0 at every junction',
      residual: 'imbalance',
      flows: [],
      tolerance: { class: 'solver', bound: 1, param: 'tol' },
    },
  ],
  envelope: { model: { '/junctions/*/g': { min: 0.1, max: 10 } } },
  cost: { per: 'junction × iteration', ns: [1, 50], machine: 'any', measured: '2026-12-18' },
  references: [],
  presets: [
    { id: 'short', label: 'Two junctions', params: {}, model: 'two' },
    { id: 'long', label: 'Five junctions', params: { gOut: 2 }, model: 'five' },
  ],
  modelInput: {
    description: 'Junctions in order from upstream, each with its demand and its upstream link',
    schema: {
      type: 'object',
      required: ['junctions'],
      additionalProperties: false,
      properties: {
        junctions: {
          type: 'array',
          minItems: 1,
          maxItems: 50,
          items: {
            type: 'object',
            required: ['id', 'demand', 'g'],
            additionalProperties: false,
            properties: {
              id: { type: 'string', minLength: 1 },
              demand: { type: 'number', minimum: 0, maximum: 1 },
              g: { type: 'number', exclusiveMinimum: 0, maximum: 100 },
            },
          },
        },
      },
    },
    examples: [
      {
        id: 'two',
        label: 'Two junctions',
        model: {
          junctions: [
            { id: 'a', demand: 0.5, g: 1 },
            { id: 'b', demand: 0.25, g: 2 },
          ],
        },
      },
      {
        id: 'five',
        label: 'Five junctions',
        model: {
          junctions: ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({ id, demand: 0.1 * i, g: 1 + i })),
        },
      },
      { id: 'one', label: 'One junction', model: { junctions: [{ id: 'x', demand: 0, g: 0.5 }] } },
    ],
  },
  results: [
    { key: 'heads', of: '/junctions', dimension: { m: 1 }, label: 'Head' },
    { key: 'flows', of: '/junctions', dimension: { m: 3, s: -1 }, label: 'Flow in' },
  ],
};

/** Solve the heads in place, warm-started from the last solve. */
function solve(s: LineState, gOut: number, tol: number): void {
  const { n, g, heads, demand, flows } = s;
  let worst = Infinity;
  let it = 0;
  while (it < MAX_ITERATIONS) {
    for (let i = 0; i < n; i++) {
      const up = i === 0 ? s.Hup : heads[i - 1]!;
      const gDown = i === n - 1 ? gOut : g[i + 1]!;
      const down = i === n - 1 ? 0 : heads[i + 1]!;
      heads[i] = (g[i]! * up + gDown * down - demand[i]!) / (g[i]! + gDown);
    }
    it++;
    worst = 0;
    for (let i = 0; i < n; i++) {
      const up = i === 0 ? s.Hup : heads[i - 1]!;
      const gDown = i === n - 1 ? gOut : g[i + 1]!;
      const down = i === n - 1 ? 0 : heads[i + 1]!;
      flows[i] = g[i]! * (up - heads[i]!);
      const r = Math.abs(flows[i]! - gDown * (heads[i]! - down) - demand[i]!);
      if (r > worst) worst = r;
    }
    if (worst <= tol) break;
  }
  s.imbalance = worst;
  s.iterations = it;
}

function fresh(model: LineModel, Hup: number): LineState {
  const n = model.junctions.length;
  const heads = new Float64Array(n);
  const flows = new Float64Array(n);
  return {
    n,
    demand: Float64Array.from(model.junctions, (j) => j.demand),
    g: Float64Array.from(model.junctions, (j) => j.g),
    heads,
    flows,
    out: { heads, flows },
    Hup,
    t: 0,
    imbalance: 0,
    iterations: 0,
  };
}

export const line: EngineV2<LineParams, LineInputs, LineState, Observables, LineModel> = {
  id: 'line',
  title: 'Line',
  params: lineParams,
  manifest: lineManifest,
  init(p, _rng, model) {
    const s = fresh(model!, 10);
    solve(s, p.gOut, p.tol);
    return s;
  },
  timestep: () => 1,
  step(s, p, dt) {
    solve(s, p.gOut, p.tol);
    s.t += dt;
  },
  observe: (s) => ({ t: s.t, inflow: s.flows[0]!, imbalance: s.imbalance }),
  results: (s) => s.out,
  reconfigure: () => true,
  applyInputs(s, inputs) {
    s.Hup = inputs.Hup;
  },
  diagnostics(s, p) {
    const out: Diagnostic[] = envelopeDiagnostics(lineManifest, p, { Hup: s.Hup });
    if (s.imbalance > p.tol)
      out.push({
        code: 'not-converged',
        severity: 'error',
        message: `the solve stopped after ${s.iterations} iterations with imbalance ${s.imbalance}`,
      });
    return out;
  },
  save: (s) => packState(1, [s.n, s.heads, s.flows, s.Hup, s.t, s.imbalance, s.iterations]),
  restore(data, _p, model) {
    const r = new StateReader(data, 1, 'line');
    const s = fresh(model!, 0);
    const n = r.integer(1);
    if (n !== s.n)
      throw new Error(`line: saved state has ${n} junctions, but the model has ${s.n}`);
    r.into(s.heads);
    r.into(s.flows);
    s.Hup = r.number();
    s.t = r.number();
    s.imbalance = r.number();
    s.iterations = r.number();
    r.end();
    return s;
  },
};
