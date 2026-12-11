/**
 * Unit 0 (toolkit): the mechanics the Particle Lab is built from. Momentum, kinetic energy and
 * impulse are what a gas particle carries and what a wall receives.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { defineEquation } from '@simengr/kernel';

const HAND = 'Hand calculation';

export const momentum = defineEquation({
  id: 'momentum',
  name: 'Momentum',
  latex: 'p = m v',
  unit: 0,
  symbols: { p: 'p', m: 'm', v: 'v' },
  solve: {
    p: ({ m, v }) => m * v,
    m: ({ p, v }) => p / v,
    v: ({ p, m }) => p / m,
  },
  validity: 'Speeds much less than the speed of light. Here p and v are magnitudes.',
  examples: [
    {
      given: { m: 0.145, v: 40 },
      expect: { p: 5.8 },
      note: 'A 145 g baseball at 40 m/s',
      source: `${HAND}: 0.145 kg × 40 m/s`,
    },
  ],
});

export const kineticEnergy = defineEquation({
  id: 'kinetic-energy',
  name: 'Kinetic energy',
  latex: 'E_k = \\tfrac{1}{2} m v^2',
  unit: 0,
  symbols: {
    Ek: { quantity: 'Ek', latex: 'E_k', name: 'Kinetic energy of one body' },
    m: 'm',
    v: 'v',
  },
  solve: {
    Ek: ({ m, v }) => 0.5 * m * v * v,
    m: ({ Ek, v }) => (2 * Ek) / (v * v),
    v: ({ Ek, m }) => Math.sqrt((2 * Ek) / m),
  },
  validity: 'Speeds much less than the speed of light.',
  examples: [
    {
      given: { m: 1200, v: 25 },
      expect: { Ek: 375_000 },
      note: 'A 1200 kg car at 25 m/s (90 km/h)',
      source: `${HAND}: ½ × 1200 kg × (25 m/s)²`,
    },
  ],
});

export const impulse = defineEquation({
  id: 'impulse',
  name: 'Impulse',
  latex: 'J = F \\Delta t',
  description:
    'A constant force F acting for a time Δt transfers momentum J. The momentum a particle hands a wall in one bounce is 2mv_x; many bounces per second add up to a steady force.',
  unit: 0,
  symbols: {
    J: 'J',
    F: 'F',
    t: { quantity: 't', latex: '\\Delta t', name: 'Duration of the push' },
  },
  solve: {
    J: ({ F, t }) => F * t,
    F: ({ J, t }) => J / t,
    t: ({ J, F }) => J / F,
  },
  validity:
    'Constant force (otherwise F is the average force over Δt). Equal to the change in momentum.',
  derivedFrom: ['momentum'],
  examples: [
    {
      given: { J: 5.8, t: 0.001 },
      expect: { F: 5800 },
      note: 'Stopping the baseball in a millisecond takes an average force of 5.8 kN',
      source: `${HAND}: 5.8 N·s / 0.001 s`,
    },
  ],
});

/** Unit 0 equations in teaching order. */
export const UNIT0_EQUATIONS = [momentum, kineticEnergy, impulse] as const;
