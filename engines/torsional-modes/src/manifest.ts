/**
 * Torsional Modes' manifest (contract v2): what the engine observes, the line it takes and the
 * results it returns, where its claims were verified, what a step costs, and the sources behind
 * it. Plain data, with no functions, so it serialises to JSON: the gallery renders it and hosts
 * read it.
 */

import type { EngineManifest, JsonSchema, JsonValue } from '@simengr/kernel';
import { EXAMPLES } from './examples.js';

const TORQUE = { kg: 1, m: 2, s: -2 } as const;
const POWER = { kg: 1, m: 2, s: -3 } as const;

const ID: JsonSchema = { type: 'string', minLength: 1, maxLength: 31, pattern: '^[^\\s;]+$' };
const element = (
  required: readonly string[],
  properties: Readonly<Record<string, JsonSchema>>,
): JsonSchema => ({
  type: 'object',
  required: ['id', ...required],
  additionalProperties: false,
  properties: { id: { $ref: '#/$defs/id' }, ...properties },
});
const inertiaId: JsonSchema = { $ref: '#/$defs/id' };

/** The JSON shape of a shaft line (P5-D5, ADR 0027): SI units throughout. */
export const LINE_SCHEMA: JsonSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  required: ['inertias', 'springs', 'gears', 'orders'],
  additionalProperties: false,
  properties: {
    inertias: {
      type: 'array',
      minItems: 2,
      maxItems: 50,
      items: element(['inertia'], {
        inertia: { type: 'number', minimum: 1e-6, maximum: 1e7 },
      }),
    },
    springs: {
      type: 'array',
      minItems: 1,
      maxItems: 49,
      items: element(['from', 'to', 'stiffness'], {
        from: inertiaId,
        to: inertiaId,
        stiffness: { type: 'number', minimum: 1e-3, maximum: 1e12 },
      }),
    },
    gears: {
      type: 'array',
      maxItems: 48,
      items: element(['from', 'to', 'ratio'], {
        from: inertiaId,
        to: inertiaId,
        ratio: {
          anyOf: [
            { type: 'number', minimum: 0.05, maximum: 20 },
            { type: 'number', minimum: -20, maximum: -0.05 },
          ],
        },
      }),
    },
    orders: {
      type: 'array',
      minItems: 1,
      maxItems: 50,
      items: element(['at', 'order', 'torque'], {
        at: inertiaId,
        order: { type: 'number', minimum: 0.1, maximum: 500 },
        torque: { type: 'number', minimum: 0, maximum: 1e7 },
      }),
    },
  },
  $defs: { id: ID },
};

export const MANIFEST: EngineManifest = {
  id: 'torsional-modes',
  version: '0.1.0',
  contract: '2',
  model:
    'Torsional vibration of a straight shaft line of rigid inertias, massless torsional springs and rigid gears: natural modes, critical speeds and the steady response to torques that follow the running speed',
  steady: true,
  observables: [
    { key: 't', kind: 'instant', quantity: 't', label: 'Time' },
    {
      key: 'firstFrequency',
      kind: 'instant',
      quantity: 'omega',
      label: 'First natural frequency',
      description: 'The lowest above zero. The line turning as a whole, at zero, is not counted.',
    },
    {
      key: 'nearestCritical',
      kind: 'instant',
      quantity: 'angvel',
      label: 'Nearest critical speed',
      description:
        'The critical speed the running speed is closest to, as a fraction of that critical speed; the lowest, if several are equally close.',
    },
    {
      key: 'separation',
      kind: 'instant',
      dimension: {},
      label: 'Separation from it',
      description: '|speed − critical speed| over the critical speed. 0 is at resonance.',
    },
    {
      key: 'criticalsInRange',
      kind: 'instant',
      dimension: {},
      label: 'Critical speeds in range',
      description:
        'How many pairs of an order and a mode have a critical speed in the operating range, or within the margin of it.',
    },
    {
      key: 'peakTorque',
      kind: 'instant',
      dimension: TORQUE,
      unit: 'N·m',
      label: 'Largest spring torque',
      description:
        'The largest of `springTorques`: the vibratory torque alone, without the steady torque the line transmits.',
    },
    {
      key: 'powerIn',
      kind: 'instant',
      dimension: POWER,
      unit: 'W',
      label: 'Power in',
      description: 'Mean power the orders put in, each taken alone, added up.',
    },
    {
      key: 'powerLost',
      kind: 'instant',
      dimension: POWER,
      unit: 'W',
      label: 'Power lost',
      description: 'Mean power the damping of every mode takes out, added up the same way.',
    },
    {
      key: 'powerBalance',
      kind: 'instant',
      dimension: POWER,
      unit: 'W',
      label: 'Power balance',
      description: 'Power in less power lost: zero but for rounding.',
    },
  ],
  inputs: [
    {
      key: 'speed',
      param: 'speed',
      quantity: 'angvel',
      min: 0,
      max: 5000,
      default: 150,
      label: 'Running speed',
      description: 'Speed of the first inertia in the model. The others follow by the gears.',
    },
  ],
  ledgers: [
    {
      id: 'power',
      equation: 'Σ ½ T w |θ| sin(lag) = Σ ζ ω_k w² |q_k|², over a cycle of each order',
      residual: 'powerBalance',
      flows: [],
      tolerance: { class: 'rounding', bound: 1e-12, scale: 'powerLost' },
      note: 'It checks the forced response. Nothing is conserved by a natural frequency or a mode shape, so no ledger covers those.',
    },
  ],
  modelInput: {
    description:
      'A shaft line: inertias in a row, joined by torsional springs and gears, with the torques that come round as it turns',
    schema: LINE_SCHEMA,
    examples: EXAMPLES.map((e) => ({ ...e, model: e.model as unknown as JsonValue })),
  },
  results: [
    {
      key: 'speedRatios',
      of: '/inertias',
      dimension: {},
      label: 'Speed ratio',
      description:
        'Each inertia’s speed over the first’s; negative where the gears turn it the other way.',
    },
    {
      key: 'frequencies',
      quantity: 'omega',
      label: 'Natural frequencies',
      description:
        'One for each spring, in increasing order, without damping and without the zero of the line turning as a whole.',
    },
    {
      key: 'modeShapes',
      dimension: {},
      label: 'Mode shapes',
      description:
        'Angle of each inertia in each mode, at its own shaft, the largest 1 in size: mode k (from 0) at inertia i is element k × inertias + i.',
    },
    {
      key: 'criticalSpeeds',
      quantity: 'angvel',
      label: 'Critical speeds',
      description:
        'Speed of the first inertia at which an order swings at a natural frequency: order j (from 0) and mode k is element j × springs + k.',
    },
    {
      key: 'orderFrequencies',
      of: '/orders',
      quantity: 'omega',
      label: 'Order frequency',
      description: 'How fast each order swings at the running speed.',
    },
    {
      key: 'orderTorques',
      dimension: TORQUE,
      unit: 'N·m',
      label: 'Spring torque by order',
      description:
        'Amplitude of the torque in each spring under each order alone: order j (from 0) in spring s is element j × springs + s.',
    },
    {
      key: 'springTorques',
      of: '/springs',
      dimension: TORQUE,
      unit: 'N·m',
      label: 'Spring torque',
      description:
        'The amplitudes of every order added up: the most the vibratory torque can reach, whatever the orders’ phases.',
    },
    {
      key: 'springTwists',
      of: '/springs',
      quantity: 'theta',
      label: 'Spring twist',
      description: 'The same for the twist.',
    },
  ],
  snapshot: {
    type: 'float32',
    header: [
      { key: 't', quantity: 't' },
      { key: 'inertiaCount', dimension: {}, description: 'Inertias.' },
      { key: 'modeCount', dimension: {}, description: 'Modes, and springs: there is one of each.' },
      { key: 'orderCount', dimension: {}, description: 'Orders.' },
      { key: 'speed', quantity: 'angvel', description: 'Running speed of the first inertia.' },
      { key: 'rangeLow', quantity: 'angvel', description: 'Lower end of the operating range.' },
      { key: 'rangeHigh', quantity: 'angvel', description: 'Upper end of the operating range.' },
      { key: 'margin', dimension: {}, description: 'The margin round a critical speed.' },
      { key: 'dampingRatio', dimension: {}, description: 'Damping ratio of every mode.' },
    ],
    arrays: [
      {
        key: 'inertias',
        count: ['inertiaCount'],
        fields: ['position', 'speedRatios'],
        description:
          'The inertias, in the model’s order. position is the place along the line, evenly spaced from 0 at one end to 1 at the other.',
      },
      {
        key: 'modeShapes',
        count: ['modeCount', 'inertiaCount'],
        fields: ['angle'],
        description: 'The mode shapes, one mode after another, as in the results.',
      },
      {
        key: 'springs',
        count: ['modeCount'],
        fields: ['from', 'to', 'springTorques'],
        description:
          'The springs, in the model’s order. from and to are positions in inertias; the torque is in N·m.',
      },
      {
        key: 'modes',
        count: ['modeCount'],
        fields: ['frequencies'],
        description: 'Natural frequencies, rad/s: the level lines of a Campbell diagram.',
      },
      {
        key: 'orders',
        count: ['orderCount'],
        fields: ['slope', 'orderFrequencies'],
        description:
          'Each order’s cycles per turn of the first inertia, the slope of its line in a Campbell diagram, and its frequency at the running speed, rad/s.',
      },
    ],
  },
  envelope: {
    model: {
      '/inertias/*/inertia': { min: 1e-3, max: 1e4 },
      '/springs/*/stiffness': { min: 10, max: 1e9 },
    },
    notes: [
      'Straight lines of 2 to 50 inertias, free at both ends. Branches, loops, planetary gears and ends held still are refused or cannot be described.',
      'Frequencies carry the eigensolver’s rounding, which is relative to the highest: a line with one very stiff spring and one very soft one loses digits in its low modes. diagnostics warns (poorly-resolved-mode) when the first frequency may be out by more than 5 parts in 10⁷.',
    ],
  },
  cost: {
    per: 'order × mode × spring',
    ns: [2, 44],
    machine:
      'Intel(R) Xeon(R) Processor @ 2.30GHz (4 logical CPUs), Linux 6.18.44-fc-v5796, Node v22.24.0',
    measured: '2027-01-01',
    notes:
      'The low figure is for long lines, the high one for a single spring, where a step’s fixed work dominates: 0.08 µs a step for motor-pump, 0.5 µs for engine-generator, 29 µs for 50 inertias with 10 orders. init finds the modes: 6–31 µs over the presets, about 1 ms for 50 inertias. observe 0.02–0.08 µs, snapshot 0.8–3 µs.',
  },
  references: [
    {
      key: 'rao-vibrations',
      locator: 'ch. 5 and 6',
      supports:
        'the natural frequencies of two- and three-inertia torsional systems, the reduction of a geared system to one shaft, and the response of a damped system as a sum over its modes',
    },
    {
      key: 'timbo-ross',
      supports: 'ROSS, whose shaft elements the independent-routes claim compares against',
    },
  ],
  presets: [
    {
      id: 'pump-clear',
      label: 'Motor and pump, clear of resonance',
      description:
        'The running speed sits between the critical speeds of the six vanes and of the motor’s own turning, and no critical speed is in the operating range.',
      params: { speed: 150, rangeLow: 120, rangeHigh: 180 },
      model: 'motor-pump',
    },
    {
      id: 'engine-at-critical',
      label: 'Engine and generator at a critical speed',
      description:
        'The engine’s second order meets its coupling’s mode just below the idling speed: the coupling’s torque is many times what it is a little faster.',
      params: { speed: 76, rangeLow: 70, rangeHigh: 190, dampingRatio: 0.02 },
      model: 'engine-generator',
    },
    {
      id: 'geared-compressor',
      label: 'Geared compressor',
      description:
        'The impeller turns four times as fast as the motor, so its once-a-turn torque meets a mode at a quarter of the motor speed at which the motor’s own torque does.',
      params: { speed: 157, rangeLow: 140, rangeHigh: 165 },
      model: 'geared-compressor',
    },
    {
      id: 'ship-propeller',
      label: 'Ship’s propeller',
      description: 'Two gears in a row, with the propeller’s four blades shaking the slow end.',
      params: { speed: 100, rangeLow: 40, rangeHigh: 110 },
      model: 'ship-propeller',
    },
  ],
};
