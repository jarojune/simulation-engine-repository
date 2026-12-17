/**
 * A small stochastic contract v2 engine for the runtime's tests: random walkers on a line
 * between two reflecting walls. It has what the driver and SimHost handle: a seeded
 * generator, a param changed in place and params that re-initialise, a mirrored and a plain
 * input, an action, an interval measurement declared `se: true`, a cumulative total, a
 * snapshot layout and diagnostics. thermo-explore's runtime tests used Particle Lab, which
 * arrives in step 4.
 */

import { StateReader, envelopeDiagnostics, expectSize, packState } from '@simengr/kernel';
import type { EngineManifest, EngineV2, ParamSchema } from '@simengr/kernel';

export interface WalkersParams extends Record<string, number> {
  N: number;
  L: number;
  D: number;
}
export interface WalkersInputs extends Record<string, number> {
  D: number;
  bias: number;
}
export interface WalkersState {
  readonly x: Float64Array;
  readonly L: number;
  D: number;
  bias: number;
  t: number;
  /** Wall hits so far. */
  hits: number;
}

export const walkersParams: ParamSchema<WalkersParams> = {
  N: { key: 'N', min: 1, max: 1000, default: 60, integer: true },
  L: { key: 'L', unit: 'm', min: 1, max: 100, default: 10 },
  D: { key: 'D', unit: 'm²/s', min: 0.01, max: 10, default: 1, scale: 'log' },
};

export const walkersManifest: EngineManifest = {
  id: 'walkers',
  version: '0.0.0',
  contract: '2',
  model: 'Brownian walkers between reflecting walls, Euler–Maruyama',
  observables: [
    { key: 't', quantity: 't', kind: 'instant' },
    { key: 'xMean', dimension: { m: 1 }, kind: 'instant', se: true },
    { key: 'x2', dimension: { m: 2 }, kind: 'instant' },
    { key: 'D', dimension: { m: 2, s: -1 }, kind: 'instant' },
    { key: 'hits', dimension: {}, kind: 'cumulative' },
    { key: 'rate', dimension: { s: -1 }, kind: 'interval', se: true },
  ],
  inputs: [
    {
      key: 'D',
      dimension: { m: 2, s: -1 },
      min: 0.01,
      max: 10,
      default: 1,
      param: 'D',
    },
    { key: 'bias', dimension: { m: 1, s: -1 }, min: -1, max: 1, default: 0 },
  ],
  snapshot: {
    type: 'float32',
    header: [{ key: 'N' }, { key: 'L', dimension: { m: 1 } }],
    arrays: [{ key: 'x', count: ['N'] }],
  },
  envelope: { inputs: { bias: { min: -0.5, max: 0.5 } } },
  cost: { per: 'walker × step', ns: [5, 50], machine: 'any', measured: '2026-12-13' },
  references: [],
};

const DT = 0.01;

export const walkers: EngineV2<WalkersParams, WalkersInputs, WalkersState> = {
  id: 'walkers',
  title: 'Walkers',
  params: walkersParams,
  manifest: walkersManifest,
  init(p, rng) {
    const x = new Float64Array(p.N);
    for (let i = 0; i < p.N; i++) x[i] = rng.uniform(0, p.L);
    return { x, L: p.L, D: p.D, bias: 0, t: 0, hits: 0 };
  },
  timestep: () => DT,
  step(s, _p, dt, rng) {
    const sigma = Math.sqrt(2 * s.D * dt);
    const { x, L } = s;
    for (let i = 0; i < x.length; i++) {
      let xi = x[i]! + s.bias * dt + sigma * rng.normal();
      if (xi < 0) {
        xi = -xi;
        s.hits++;
      } else if (xi > L) {
        xi = 2 * L - xi;
        s.hits++;
      }
      x[i] = xi;
    }
    s.t += dt;
  },
  observe(s) {
    let m = 0;
    let m2 = 0;
    for (const xi of s.x) {
      m += xi;
      m2 += xi * xi;
    }
    return { t: s.t, xMean: m / s.x.length, x2: m2 / s.x.length, D: s.D, hits: s.hits };
  },
  measure: (prev, next) => ({ rate: (next.hits! - prev.hits!) / (next.t! - prev.t!) }),
  reconfigure(s, prev, next) {
    if (prev.N !== next.N || prev.L !== next.L) return false;
    s.D = next.D;
    return true;
  },
  applyInputs(s, inputs) {
    s.D = inputs.D;
    s.bias = inputs.bias;
  },
  diagnostics: (s, p) => envelopeDiagnostics(walkersManifest, p, { D: s.D, bias: s.bias }),
  cumulative: ['hits'],
  save: (s) => packState(1, [s.x.length, s.x, s.L, s.D, s.bias, s.t, s.hits]),
  restore(data, p) {
    const r = new StateReader(data, 1, 'walkers');
    const n = r.integer(1);
    expectSize('walkers', 'N', n, p.N);
    const s: WalkersState = {
      x: r.float64(n),
      L: r.number(),
      D: r.number(),
      bias: r.number(),
      t: r.number(),
      hits: r.integer(0),
    };
    r.end();
    return s;
  },
  actions: {
    /** Move every walker by `args[0]` m (default 1), keeping it inside the walls. */
    kick(s, _p, _rng, args) {
      const d = args?.[0] ?? 1;
      for (let i = 0; i < s.x.length; i++) s.x[i] = Math.min(s.L, Math.max(0, s.x[i]! + d));
    },
  },
  snapshot(s) {
    const out = new Float32Array(2 + s.x.length);
    out[0] = s.x.length;
    out[1] = s.L;
    out.set(s.x, 2);
    return out;
  },
};
