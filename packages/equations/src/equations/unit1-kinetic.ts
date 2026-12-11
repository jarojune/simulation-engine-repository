/**
 * Unit 1: Matter in motion. Kinetic theory and the ideal gas law.
 * The 2D forms are what the 2D Particle Lab measures (decisions D5).
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { defineEquation } from '@simengr/kernel';

const CODATA = 'CODATA 2022 (exact, from SI defining constants)';
const INDEPENDENT = 'Computed independently from the SI defining constants';

export const amountOfSubstance = defineEquation({
  id: 'amount-of-substance',
  name: 'Particles and moles',
  latex: 'N = n N_A',
  unit: 1,
  symbols: { N: 'N', n: 'n' },
  constants: ['N_A'],
  solve: {
    N: ({ n }, { N_A }) => n * N_A,
    n: ({ N }, { N_A }) => N / N_A,
  },
  validity: 'Always (definition of the mole).',
  examples: [{ given: { n: 1 }, expect: { N: 6.022_140_76e23 }, note: 'One mole', source: CODATA }],
});

export const idealGasLaw = defineEquation({
  id: 'ideal-gas-law',
  name: 'Ideal gas law',
  latex: 'PV = nRT',
  unit: 1,
  symbols: { P: 'P', V: 'V', n: 'n', T: 'T' },
  constants: ['R'],
  solve: {
    P: ({ V, n, T }, { R }) => (n * R * T) / V,
    V: ({ P, n, T }, { R }) => (n * R * T) / P,
    n: ({ P, V, T }, { R }) => (P * V) / (R * T),
    T: ({ P, V, n }, { R }) => (P * V) / (n * R),
  },
  validity: 'Dilute gases: particle size and intermolecular forces negligible.',
  derivedFrom: ['ideal-gas-law-molecular', 'amount-of-substance'],
  examples: [
    {
      given: { n: 1, T: 273.15, P: 101_325 },
      expect: { V: 0.022_413_969_545_014_137 },
      note: 'Molar volume of an ideal gas at 0 °C and 1 atm (≈ 22.4 L)',
      source: CODATA,
    },
  ],
  references: ['Schroeder, An Introduction to Thermal Physics, §1.1'],
});

export const idealGasLawMolecular = defineEquation({
  id: 'ideal-gas-law-molecular',
  name: 'Ideal gas law (particle form)',
  latex: 'PV = N k_B T',
  unit: 1,
  symbols: { P: 'P', V: 'V', N: 'N', T: 'T' },
  constants: ['k_B'],
  solve: {
    P: ({ V, N, T }, { k_B }) => (N * k_B * T) / V,
    V: ({ P, N, T }, { k_B }) => (N * k_B * T) / P,
    N: ({ P, V, T }, { k_B }) => (P * V) / (k_B * T),
    T: ({ P, V, N }, { k_B }) => (P * V) / (N * k_B),
  },
  validity: 'Dilute gases: particle size and intermolecular forces negligible.',
  derivedFrom: ['kinetic-pressure', 'equipartition-translational-3d'],
  examples: [
    {
      given: { P: 101_325, V: 1, T: 273.15 },
      expect: { N: 2.686_780_111_798_444e25 },
      note: 'Loschmidt constant: particles per cubic metre at 0 °C and 1 atm',
      source: CODATA,
    },
  ],
});

export const kineticPressure = defineEquation({
  id: 'kinetic-pressure',
  name: 'Pressure from molecular collisions',
  latex: 'PV = \\tfrac{1}{3} N m \\langle v^2 \\rangle',
  unit: 1,
  symbols: { P: 'P', V: 'V', N: 'N', m: 'm', v2: 'v2' },
  solve: {
    P: ({ V, N, m, v2 }) => (N * m * v2) / (3 * V),
    V: ({ P, N, m, v2 }) => (N * m * v2) / (3 * P),
    N: ({ P, V, m, v2 }) => (3 * P * V) / (m * v2),
    m: ({ P, V, N, v2 }) => (3 * P * V) / (N * v2),
    v2: ({ P, V, N, m }) => (3 * P * V) / (N * m),
  },
  validity: 'Point particles colliding elastically with the walls; isotropic velocities (3D).',
  examples: [
    {
      given: { N: 3e22, m: 1e-26, v2: 1e6, V: 1e-3 },
      expect: { P: 1e5 },
      note: 'Constructed example with round numbers',
      source: 'Hand calculation: ⅓ · 3×10²² · 10⁻²⁶ kg · 10⁶ m²/s² / 10⁻³ m³',
    },
  ],
});

export const kineticPressure2d = defineEquation({
  id: 'kinetic-pressure-2d',
  name: 'Pressure from collisions (2D)',
  latex: 'PA = \\tfrac{1}{2} N m \\langle v^2 \\rangle',
  unit: 1,
  symbols: { P: 'P2', A: 'A', N: 'N', m: 'm', v2: 'v2' },
  solve: {
    P: ({ A, N, m, v2 }) => (N * m * v2) / (2 * A),
    A: ({ P, N, m, v2 }) => (N * m * v2) / (2 * P),
    N: ({ P, A, m, v2 }) => (2 * P * A) / (m * v2),
    m: ({ P, A, N, v2 }) => (2 * P * A) / (N * v2),
    v2: ({ P, A, N, m }) => (2 * P * A) / (N * m),
  },
  validity:
    'Point particles in two dimensions colliding elastically with the walls; isotropic velocities. P is force per unit length.',
  examples: [
    {
      given: { N: 2e3, m: 1e-26, v2: 1e5, A: 1e-14 },
      expect: { P: 1e-4 },
      note: 'Constructed example with round numbers',
      source: 'Hand calculation: ½ · 2000 · 10⁻²⁶ kg · 10⁵ m²/s² / 10⁻¹⁴ m²',
    },
  ],
});

export const kineticPressure2dX = defineEquation({
  id: 'kinetic-pressure-2d-x',
  name: 'Pressure from collisions (2D, one direction)',
  latex: 'PA = N m \\langle v_x^2 \\rangle',
  description:
    'Only motion towards a wall pushes on it. Each particle delivers 2m|v_x| per bounce and bounces |v_x|/2L times a second on a wall of a box of side L; summing gives this.',
  unit: 1,
  symbols: { P: 'P2', A: 'A', N: 'N', m: 'm', vx2: 'vx2' },
  solve: {
    P: ({ A, N, m, vx2 }) => (N * m * vx2) / A,
    A: ({ P, N, m, vx2 }) => (N * m * vx2) / P,
    N: ({ P, A, m, vx2 }) => (P * A) / (m * vx2),
    m: ({ P, A, N, vx2 }) => (P * A) / (N * vx2),
    vx2: ({ P, A, N, m }) => (P * A) / (N * m),
  },
  validity:
    'Point particles in two dimensions bouncing elastically off the walls. With isotropic velocities ⟨v_x²⟩ = ½⟨v²⟩, which gives the kinetic-pressure-2d form.',
  derivedFrom: ['impulse', 'momentum'],
  examples: [
    {
      given: { N: 1000, m: 1e-26, vx2: 1e5, A: 1e-14 },
      expect: { P: 1e-4 },
      note: 'Constructed example with round numbers',
      source: 'Hand calculation: 1000 · 10⁻²⁶ kg · 10⁵ m²/s² / 10⁻¹⁴ m²',
    },
  ],
});

export const pressureForce2d = defineEquation({
  id: 'pressure-force-2d',
  name: 'Pressure as force per length (2D)',
  latex: 'P = \\frac{F}{L}',
  unit: 1,
  symbols: {
    P: 'P2',
    F: 'F',
    L: { quantity: 'L', name: 'Length of wall' },
  },
  solve: {
    P: ({ F, L }) => F / L,
    F: ({ P, L }) => P * L,
    L: ({ P, F }) => F / P,
  },
  validity:
    'Definition of pressure in two dimensions: force per unit length of wall (in 3D, force per unit area).',
  examples: [
    {
      given: { F: 2e-11, L: 2e-8 },
      expect: { P: 1e-3 },
      note: '20 pN spread along a 20 nm wall',
      source: 'Hand calculation: 2×10⁻¹¹ N / 2×10⁻⁸ m',
    },
  ],
});

export const equipartition3d = defineEquation({
  id: 'equipartition-translational-3d',
  name: 'Temperature as kinetic energy (3D)',
  latex: '\\langle E_k \\rangle = \\tfrac{3}{2} k_B T',
  unit: 1,
  symbols: { Ek: 'Ek', T: 'T' },
  constants: ['k_B'],
  solve: {
    Ek: ({ T }, { k_B }) => 1.5 * k_B * T,
    T: ({ Ek }, { k_B }) => Ek / (1.5 * k_B),
  },
  validity:
    'Classical particles in thermal equilibrium: ½ k_B T per translational degree of freedom.',
  examples: [
    { given: { T: 300 }, expect: { Ek: 6.212_920_5e-21 }, note: 'At 300 K', source: INDEPENDENT },
  ],
});

export const equipartition2d = defineEquation({
  id: 'equipartition-translational-2d',
  name: 'Temperature as kinetic energy (2D)',
  latex: '\\langle E_k \\rangle = k_B T',
  unit: 1,
  symbols: { Ek: 'Ek', T: 'T' },
  constants: ['k_B'],
  solve: {
    Ek: ({ T }, { k_B }) => k_B * T,
    T: ({ Ek }, { k_B }) => Ek / k_B,
  },
  validity:
    'Classical particles moving in two dimensions in thermal equilibrium (two translational degrees of freedom).',
  examples: [
    { given: { T: 300 }, expect: { Ek: 4.141_947e-21 }, note: 'At 300 K', source: INDEPENDENT },
  ],
});

export const rmsSpeed = defineEquation({
  id: 'rms-speed',
  name: 'Root-mean-square speed',
  latex: 'v_\\text{rms} = \\sqrt{\\frac{3 k_B T}{m}}',
  unit: 1,
  symbols: {
    v: { quantity: 'v', latex: 'v_\\text{rms}', name: 'Root-mean-square speed' },
    T: 'T',
    m: 'm',
  },
  constants: ['k_B'],
  solve: {
    v: ({ T, m }, { k_B }) => Math.sqrt((3 * k_B * T) / m),
    T: ({ v, m }, { k_B }) => (m * v * v) / (3 * k_B),
    m: ({ v, T }, { k_B }) => (3 * k_B * T) / (v * v),
  },
  validity: 'Classical ideal gas in three dimensions, in equilibrium.',
  derivedFrom: ['equipartition-translational-3d'],
  examples: [
    {
      given: { T: 300, m: 4.651_734_515_328_353e-26 },
      expect: { v: 516.839_188_296_970_4 },
      note: 'Nitrogen (N₂, 28.0134 u) at 300 K: about 517 m/s',
      source: INDEPENDENT,
    },
  ],
});

const ARGON_MASS = 39.948 * 1.660_539_068_92e-27;

export const mostProbableSpeed2d = defineEquation({
  id: 'most-probable-speed-2d',
  name: 'Most probable speed (2D)',
  latex: 'v_\\text{mp} = \\sqrt{\\frac{k_B T}{m}}',
  unit: 1,
  symbols: {
    v: { quantity: 'v', latex: 'v_\\text{mp}', name: 'Most probable speed' },
    T: 'T',
    m: 'm',
  },
  constants: ['k_B'],
  solve: {
    v: ({ T, m }, { k_B }) => Math.sqrt((k_B * T) / m),
    T: ({ v, m }, { k_B }) => (m * v * v) / k_B,
    m: ({ v, T }, { k_B }) => (k_B * T) / (v * v),
  },
  validity:
    'Classical gas in two dimensions in equilibrium: the peak of the 2D Maxwell–Boltzmann speed distribution.',
  examples: [
    {
      given: { T: 300, m: ARGON_MASS },
      expect: { v: 249.879_253_048_369_3 },
      note: 'Argon (39.948 u) at 300 K',
      source: INDEPENDENT,
    },
  ],
});

export const meanSpeed2d = defineEquation({
  id: 'mean-speed-2d',
  name: 'Mean speed (2D)',
  latex: '\\langle v \\rangle = \\sqrt{\\frac{\\pi k_B T}{2 m}}',
  unit: 1,
  symbols: {
    v: { quantity: 'v', latex: '\\langle v \\rangle', name: 'Mean speed' },
    T: 'T',
    m: 'm',
  },
  constants: ['k_B'],
  solve: {
    v: ({ T, m }, { k_B }) => Math.sqrt((Math.PI * k_B * T) / (2 * m)),
    T: ({ v, m }, { k_B }) => (2 * m * v * v) / (Math.PI * k_B),
    m: ({ v, T }, { k_B }) => (Math.PI * k_B * T) / (2 * v * v),
  },
  validity: 'Classical gas in two dimensions in equilibrium (2D Maxwell–Boltzmann).',
  examples: [
    {
      given: { T: 300, m: ARGON_MASS },
      expect: { v: 313.177_200_467_358_5 },
      note: 'Argon (39.948 u) at 300 K',
      source: INDEPENDENT,
    },
  ],
});

export const rmsSpeed2d = defineEquation({
  id: 'rms-speed-2d',
  name: 'Root-mean-square speed (2D)',
  latex: 'v_\\text{rms} = \\sqrt{\\frac{2 k_B T}{m}}',
  unit: 1,
  symbols: {
    v: { quantity: 'v', latex: 'v_\\text{rms}', name: 'Root-mean-square speed' },
    T: 'T',
    m: 'm',
  },
  constants: ['k_B'],
  solve: {
    v: ({ T, m }, { k_B }) => Math.sqrt((2 * k_B * T) / m),
    T: ({ v, m }, { k_B }) => (m * v * v) / (2 * k_B),
    m: ({ v, T }, { k_B }) => (2 * k_B * T) / (v * v),
  },
  validity: 'Classical gas in two dimensions in equilibrium.',
  derivedFrom: ['equipartition-translational-2d', 'kinetic-energy'],
  examples: [
    {
      given: { T: 300, m: ARGON_MASS },
      expect: { v: 353.382_628_616_662_4 },
      note: 'Argon (39.948 u) at 300 K',
      source: INDEPENDENT,
    },
  ],
});

export const idealGasLaw2d = defineEquation({
  id: 'ideal-gas-law-2d',
  name: 'Ideal gas law (2D)',
  latex: 'PA = N k_B T',
  unit: 1,
  symbols: { P: 'P2', A: 'A', N: 'N', T: 'T' },
  constants: ['k_B'],
  solve: {
    P: ({ A, N, T }, { k_B }) => (N * k_B * T) / A,
    A: ({ P, N, T }, { k_B }) => (N * k_B * T) / P,
    N: ({ P, A, T }, { k_B }) => (P * A) / (k_B * T),
    T: ({ P, A, N }, { k_B }) => (P * A) / (N * k_B),
  },
  validity:
    'Dilute two-dimensional gas. This is the theory line the 2D Particle Lab is compared against.',
  derivedFrom: ['kinetic-pressure-2d', 'equipartition-translational-2d'],
  examples: [
    {
      given: { N: 1000, T: 300, A: 1e-14 },
      expect: { P: 4.141_947e-4 },
      note: '1000 particles in a 100 nm × 100 nm box at 300 K',
      source: INDEPENDENT,
    },
  ],
});

/** Unit 1 equations in teaching order (the registry and the equations page use this order). */
export const UNIT1_EQUATIONS = [
  pressureForce2d,
  kineticPressure2dX,
  kineticPressure,
  kineticPressure2d,
  equipartition3d,
  equipartition2d,
  rmsSpeed,
  mostProbableSpeed2d,
  meanSpeed2d,
  rmsSpeed2d,
  idealGasLawMolecular,
  amountOfSubstance,
  idealGasLaw,
  idealGasLaw2d,
] as const;
