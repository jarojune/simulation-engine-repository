/**
 * Pipe Network's manifest (contract v2): what the engine observes, the ledgers it keeps, the
 * network it takes and the results it returns, where its claims were verified, what a step
 * costs, and the sources behind it. Plain data, with no functions, so it serialises to JSON: the
 * gallery renders it and hosts read it.
 */

import type { EngineManifest, JsonSchema, JsonValue } from '@simengr/kernel';
import { EXAMPLES } from './examples.js';

const FLOW = { m: 3, s: -1 } as const;
const LENGTH = { m: 1 } as const;

/** A node or pipe id: as EPANET's, 1 to 31 characters, no spaces and no semicolon. */
const ID: JsonSchema = { type: 'string', minLength: 1, maxLength: 31, pattern: '^[^\\s;]+$' };
const COORDINATE: JsonSchema = { type: 'number', minimum: -1e9, maximum: 1e9 };

/** The JSON shape of a network (P5-D5, ADR 0027): SI units throughout. */
export const NETWORK_SCHEMA: JsonSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  required: ['headLoss', 'junctions', 'reservoirs', 'pipes'],
  additionalProperties: false,
  properties: {
    headLoss: { enum: ['hazen-williams', 'darcy-weisbach', 'chezy-manning'] },
    viscosity: { type: 'number', exclusiveMinimum: 0, maximum: 1e-3 },
    junctions: {
      type: 'array',
      minItems: 1,
      maxItems: 5000,
      items: {
        type: 'object',
        required: ['id', 'elevation', 'demand'],
        additionalProperties: false,
        properties: {
          id: { $ref: '#/$defs/id' },
          elevation: { type: 'number', minimum: -1000, maximum: 10000 },
          demand: { type: 'number', minimum: -10, maximum: 10 },
          x: { $ref: '#/$defs/coordinate' },
          y: { $ref: '#/$defs/coordinate' },
        },
      },
    },
    reservoirs: {
      type: 'array',
      minItems: 1,
      maxItems: 100,
      items: {
        type: 'object',
        required: ['id', 'head'],
        additionalProperties: false,
        properties: {
          id: { $ref: '#/$defs/id' },
          head: { type: 'number', minimum: -1000, maximum: 10000 },
          x: { $ref: '#/$defs/coordinate' },
          y: { $ref: '#/$defs/coordinate' },
        },
      },
    },
    pipes: {
      type: 'array',
      minItems: 1,
      maxItems: 10000,
      items: {
        type: 'object',
        required: ['id', 'from', 'to', 'length', 'diameter', 'roughness'],
        additionalProperties: false,
        properties: {
          id: { $ref: '#/$defs/id' },
          from: { $ref: '#/$defs/id' },
          to: { $ref: '#/$defs/id' },
          length: { type: 'number', exclusiveMinimum: 0, maximum: 1e6 },
          diameter: { type: 'number', exclusiveMinimum: 0, maximum: 10 },
          roughness: { type: 'number', exclusiveMinimum: 0, maximum: 1000 },
          minorLoss: { type: 'number', minimum: 0, maximum: 1000 },
        },
      },
    },
  },
  $defs: { id: ID, coordinate: COORDINATE },
};

/**
 * The roughness each head-loss law has been checked over. `diagnostics` reports a pipe outside
 * its law's range as `out-of-envelope`; the envelope below cannot, because a range there holds
 * whatever the law.
 */
export const ROUGHNESS_ENVELOPE = {
  'hazen-williams': { min: 40, max: 150, unit: '' },
  'darcy-weisbach': { min: 1e-5, max: 5e-3, unit: ' m' },
  'chezy-manning': { min: 0.009, max: 0.02, unit: ' s/m^(1/3)' },
} as const;

/** Kinematic viscosity checked under Darcy–Weisbach, m²/s: water from about 95 °C to 0 °C. */
export const VISCOSITY_ENVELOPE = { min: 3e-7, max: 1.8e-6 } as const;

export const MANIFEST: EngineManifest = {
  id: 'pipe-network',
  version: '0.1.0',
  contract: '2',
  model:
    'Steady-state hydraulics of a water network of junctions, fixed-head reservoirs and full pipes, solved by EPANET’s global gradient algorithm',
  observables: [
    { key: 't', kind: 'instant', quantity: 't', label: 'Time' },
    {
      key: 'minPressure',
      kind: 'instant',
      dimension: LENGTH,
      unit: 'm',
      label: 'Lowest pressure head',
      description: 'The lowest head less elevation at any junction.',
    },
    {
      key: 'demand',
      kind: 'instant',
      dimension: FLOW,
      unit: 'm³/s',
      label: 'Total demand',
      description: 'The demand multiplier times the sum of every junction’s demand.',
    },
    {
      key: 'supply',
      kind: 'instant',
      dimension: FLOW,
      unit: 'm³/s',
      label: 'Total supply',
      description: 'Net outflow of the reservoirs: equal to the demand once the flows balance.',
    },
    {
      key: 'headRange',
      kind: 'instant',
      dimension: LENGTH,
      unit: 'm',
      label: 'Head range',
      description:
        'The highest head less the lowest, over every node: the scale the head balance is held to.',
    },
    {
      key: 'flowImbalance',
      kind: 'instant',
      dimension: FLOW,
      unit: 'm³/s',
      label: 'Flow imbalance',
      description: 'The largest |inflow − outflow − demand| at any junction.',
    },
    {
      key: 'flowScale',
      kind: 'instant',
      dimension: FLOW,
      unit: 'm³/s',
      label: 'Flow scale',
      description: 'The sum of |Q| over the pipes.',
    },
    {
      key: 'flowRounding',
      kind: 'instant',
      dimension: FLOW,
      unit: 'm³/s',
      label: 'Flow rounding scale',
      description:
        'Σ|Q| plus 2 max|H| Σ 1/h′, with H measured from the first reservoir: the flow that a rounding of the heads drives through the pipes, and the scale the flow balance closes to.',
    },
    {
      key: 'headImbalance',
      kind: 'instant',
      dimension: LENGTH,
      unit: 'm',
      label: 'Head imbalance',
      description:
        'The largest |H_from − H_to − h(Q)| over the pipes: how far the heads and flows are from the head-loss law.',
    },
    {
      key: 'iterations',
      kind: 'instant',
      dimension: {},
      label: 'Iterations',
      description:
        'Newton iterations the last solve took; 0 when the inputs did not change and the balances still held.',
    },
    {
      key: 'maxFlowChange',
      kind: 'instant',
      dimension: FLOW,
      unit: 'm³/s',
      label: 'Last flow correction',
      description:
        'The largest change of any pipe’s flow in the last Newton iteration, as EPANET’s MAXFLOWCHANGE. The error left in any flow is within twice this, plus rounding.',
    },
  ],
  inputs: [
    {
      key: 'demandMultiplier',
      dimension: {},
      min: 0,
      max: 3,
      default: 1,
      label: 'Demand multiplier',
      description: 'Multiplies every junction’s demand, as EPANET’s DEMAND MULTIPLIER.',
    },
    {
      key: 'headShift',
      dimension: LENGTH,
      unit: 'm',
      min: -50,
      max: 50,
      default: 0,
      label: 'Head shift of the first reservoir',
      description:
        'Added to the head of the first reservoir in the network, the source in most networks.',
    },
  ],
  ledgers: [
    {
      id: 'flow-balance',
      equation: 'Σ Q_in − Σ Q_out − d = 0 at every junction',
      residual: 'flowImbalance',
      flows: [],
      tolerance: { class: 'rounding', bound: 1e-13, scale: 'flowRounding' },
      note: 'The global gradient algorithm balances the flows at every iteration, as exactly as it solves the head system. A pipe with no flow is very conductive under a power law (1/h′ near 10⁶ m²/s), so rounding in the heads moves its flow by up to 10⁻⁸ m³/s, which the scale includes.',
    },
    {
      id: 'head-balance',
      equation: 'H_from − H_to − h(Q) = 0 in every pipe, so Σ h = 0 round every loop',
      residual: 'headImbalance',
      flows: [],
      tolerance: { class: 'solver', bound: 1, scale: 'headRange', param: 'tol' },
    },
  ],
  modelInput: {
    description:
      'A water network: junctions with an elevation and a demand, reservoirs with a fixed head, and pipes between them, under one head-loss law',
    schema: NETWORK_SCHEMA,
    examples: EXAMPLES.map((e) => ({ ...e, model: e.model as unknown as JsonValue })),
  },
  results: [
    {
      key: 'heads',
      of: '/junctions',
      quantity: 'head',
      label: 'Head',
      description: 'Hydraulic head at each junction: elevation plus pressure head.',
    },
    {
      key: 'pressures',
      of: '/junctions',
      dimension: LENGTH,
      unit: 'm',
      label: 'Pressure head',
      description: 'Head less elevation at each junction.',
    },
    {
      key: 'imbalances',
      of: '/junctions',
      dimension: FLOW,
      unit: 'm³/s',
      label: 'Flow imbalance',
      description:
        'Inflow less outflow less demand at each junction: what the last solve left. Nothing is summed over junctions, so no error cancels another.',
    },
    {
      key: 'flows',
      of: '/pipes',
      quantity: 'qflow',
      label: 'Flow',
      description: 'Flow in each pipe, positive from its start node to its end node.',
    },
    {
      key: 'outflows',
      of: '/reservoirs',
      dimension: FLOW,
      unit: 'm³/s',
      label: 'Reservoir outflow',
      description: 'Net flow out of each reservoir into the network; negative where it fills.',
    },
  ],
  snapshot: {
    type: 'float32',
    header: [
      { key: 'nodeCount', dimension: {}, description: 'Junctions and reservoirs.' },
      { key: 'pipeCount', dimension: {}, description: 'Pipes.' },
      { key: 't', quantity: 't' },
    ],
    arrays: [
      {
        key: 'nodes',
        count: ['nodeCount'],
        fields: ['x', 'y', 'kind', 'heads', 'pressures'],
        description:
          'The junctions, then the reservoirs, in the model’s order. x and y place a node on a drawing, y upwards: the model’s coordinates, or a circle if any node has none. kind is 0 for a junction, 1 for a reservoir. Head and pressure head are in m; a reservoir’s pressure head is 0.',
      },
      {
        key: 'pipes',
        count: ['pipeCount'],
        fields: ['from', 'to', 'flows'],
        description:
          'The pipes, in the model’s order. from and to are positions in nodes; the flow, in m³/s, is positive from the first to the second.',
      },
    ],
  },
  envelope: {
    model: {
      '/pipes/*/diameter': { min: 0.1, max: 1 },
      '/pipes/*/length': { min: 1, max: 15000 },
    },
    notes: [
      'Stage 1 of EPANET: junctions, fixed-head reservoirs and open pipes only. Tanks, pumps, valves, check valves, closed pipes, patterns, controls and pressure-driven demand wait for later stages.',
      'With no flow at all (no demand, and every reservoir at one head) the solve returns that head at every junction and no flow. The claims cover networks in which some water flows.',
      'Hazen–Williams C from 40 to 150, Darcy–Weisbach ε from 0.01 mm to 5 mm, Manning’s n from 0.009 to 0.02: diagnostics reports a pipe outside its law’s range. These are the ranges of the networks checked against OWA-EPANET 2.2 and by the claims.',
      'Darcy–Weisbach from Re 100 to 10⁷, through laminar, transitional and turbulent flow, at viscosities from 3 × 10⁻⁷ to 1.8 × 10⁻⁶ m²/s (water from about 95 °C to 0 °C), which diagnostics checks too.',
      'Networks of up to a few thousand junctions: the minimum-degree order, found once in init, grows as the square of the junctions (docs/spikes/sparse-solver.md).',
    ],
  },
  cost: {
    per: 'pipe',
    ns: [56, 94],
    machine: 'Intel(R) Core(TM) i9-14900HX (32 logical CPUs), Windows_NT 10.0.26300, Node v22.23.4',
    measured: '2026-12-18',
    notes:
      'A step with unchanged inputs does no iteration: it evaluates every pipe’s head loss once to check the balances. A step after an input change re-solves, at 140–184 ns per pipe per iteration in 2–5 iterations: 65 µs for Net3 (116 pipes). init solves from EPANET’s starting flows: 17 µs for the two-loop network, 247 µs for Net3. observe 0.02 µs; snapshot 0.6–1.0 µs on the presets’ networks.',
  },
  references: [
    {
      key: 'todini-pilati-1988',
      supports: 'the global gradient algorithm',
    },
    {
      key: 'rossman-epanet-2-2',
      locator: '§3, Table 3.1, §12',
      supports:
        'the network equations, the head-loss laws and their coefficients, and the hydraulic solver the engine ports',
    },
    {
      key: 'swamee-jain-1976',
      supports: 'the explicit friction factor of Darcy–Weisbach in turbulent flow',
    },
  ],
  presets: [
    {
      id: 'two-loops',
      label: 'Two loops',
      description: 'Six junctions in two loops, fed by one reservoir.',
      params: {},
      model: 'loop',
    },
    {
      id: 'balanced-bridge',
      label: 'Balanced bridge',
      description: 'A pipe across two identical paths carries no water.',
      params: {},
      model: 'bridge',
    },
    {
      id: 'two-reservoirs',
      label: 'Two reservoirs',
      description:
        'Water runs from one reservoir to the other; set the head shift to −15 m to reverse it.',
      params: {},
      model: 'two-reservoirs',
    },
  ],
};
