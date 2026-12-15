/**
 * __ENGINE_TITLE__'s manifest (contract v2): what the engine observes, the ledger it keeps,
 * where its claims were verified, what a step costs, and the sources behind it. Plain data,
 * with no functions, so it serialises to JSON: the gallery renders it and hosts read it.
 *
 * Generated from the template engine, a damped harmonic oscillator. Every entry below
 * describes that oscillator: replace each with the new engine's own, re-measure the ledger
 * bound and the cost (`pnpm cost:engine __ENGINE_ID__`), and cite the new engine's sources.
 */

import type { EngineManifest } from '@simengr/kernel';

export const MANIFEST: EngineManifest = {
  id: '__ENGINE_ID__',
  version: '0.1.0',
  contract: '2',
  model:
    'A damped harmonic oscillator, m x″ = −k x − c x′, integrated with the implicit midpoint rule',
  observables: [
    { key: 't', kind: 'instant', quantity: 't', label: 'Time' },
    {
      key: 'x',
      kind: 'instant',
      dimension: { m: 1 },
      unit: 'm',
      label: 'Displacement',
      description: 'From the spring’s rest position.',
    },
    {
      key: 'velocity',
      kind: 'instant',
      dimension: { m: 1, s: -1 },
      unit: 'm/s',
      label: 'Velocity',
    },
    {
      key: 'E',
      kind: 'instant',
      quantity: 'E',
      se: true,
      label: 'Mechanical energy',
      description: 'Kinetic and spring energy, ½ m v² + ½ k x².',
    },
    {
      key: 'E0',
      kind: 'instant',
      dimension: { m: 2, kg: 1, s: -2 },
      unit: 'J',
      label: 'Energy at the start',
      description: 'The scale of the energy ledger.',
    },
    {
      key: 'dissipated',
      kind: 'cumulative',
      dimension: { m: 2, kg: 1, s: -2 },
      unit: 'J',
      label: 'Energy dissipated',
      description: 'Work done against the drag since the start, c v̄² Δt summed over the steps.',
    },
    {
      key: 'balance',
      kind: 'instant',
      dimension: { m: 2, kg: 1, s: -2 },
      unit: 'J',
      label: 'Energy ledger residual',
      description: 'E − E0 + dissipated: zero up to rounding.',
    },
  ],
  inputs: [
    {
      key: 'dampingRatio',
      quantity: 'ratio',
      min: 0,
      max: 0.9,
      default: 0.05,
      param: 'dampingRatio',
      label: 'Damping ratio',
      description: 'Changes the drag between steps; the energy ledger holds through a change.',
    },
  ],
  ledgers: [
    {
      id: 'energy',
      equation: 'E − E₀ = −dissipated',
      residual: 'balance',
      flows: ['dissipated'],
      tolerance: { class: 'rounding', bound: 1e-9, scale: 'E0' },
      note: 'The residual grows with the number of steps, by up to 4 × 2⁻⁵³ of E₀ a step, so the bound holds for runs of up to 10⁶ steps.',
    },
  ],
  snapshot: {
    type: 'float32',
    header: [
      { key: 't', quantity: 't' },
      { key: 'x', dimension: { m: 1 }, unit: 'm', description: 'Displacement.' },
      { key: 'velocity', dimension: { m: 1, s: -1 }, unit: 'm/s' },
    ],
  },
  envelope: {
    notes: [
      'Verified over the whole range of every param and input.',
      'The energy ledger’s bound holds for runs of up to 10⁶ steps: its residual grows by up to 4 × 2⁻⁵³ of the starting energy a step (see the model card).',
    ],
  },
  cost: {
    per: 'step',
    ns: [9, 12],
    machine: 'Intel Xeon 2.30 GHz cloud VM (4 vCPUs), Linux 6.18, Node 22.23.5',
    measured: '2026-12-15',
    notes:
      'The same at every preset. observe 0.02–0.03 µs, snapshot 0.04–0.06 µs. A damped run left going for thousands of periods reaches subnormal numbers, and a step then takes about 35 times as long.',
  },
  references: [
    {
      key: 'hairer-norsett-wanner',
      locator: 'ch. II.7',
      supports: 'the implicit midpoint rule, the one-stage Gauss method, and its order',
    },
    {
      key: 'allen-tildesley',
      locator: 'ch. 3',
      supports: 'checking an integrator by the energy it conserves',
    },
  ],
  presets: [
    {
      id: 'lightly-damped',
      label: 'Lightly damped',
      description: 'Rings down over about three periods per e-fold of amplitude.',
      params: { dampingRatio: 0.05 },
    },
    {
      id: 'undamped',
      label: 'Undamped',
      description: 'No drag: the energy stays at its starting value, to rounding.',
      params: { dampingRatio: 0 },
    },
    {
      id: 'heavily-damped',
      label: 'Heavily damped',
      description: 'Near critical damping: barely one swing.',
      params: { dampingRatio: 0.8, v0: 1 },
    },
  ],
};
