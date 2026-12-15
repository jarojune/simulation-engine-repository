/**
 * Quanta Exchange's contract v2 manifest (ADR 0011): what the engine computes, in which units,
 * where its claims were verified, what a step costs, and the sources behind it. Plain data:
 * the gallery renders it and hosts read it.
 *
 * It imports nothing from the engine, so modes and contact appear as numbers (see QUANTA_MODES
 * and CONTACT in quanta-exchange.ts); the tests check them by name.
 *
 * One step is one hop attempt, so `t` counts hop attempts, not seconds. Quanta, oscillators,
 * balls and ln Ω are pure numbers; the entropy is in J/K and the temperatures in K, from the
 * size of one quantum.
 */

import type { EngineManifest } from '@simengr/kernel';

const pure = {};
const EV = 1.602_176_634e-19;

export const QUANTA_EXCHANGE_MANIFEST: EngineManifest = {
  id: 'quanta-exchange',
  version: '0.1.1',
  contract: '2',
  model:
    'Two Einstein solids sharing q energy quanta, one quantum hopping between oscillators chosen at random, or the Ehrenfest urn: random hops that visit every microstate equally often, so that the macrostate follows the multiplicity',
  timeUnit: 'hop attempt',
  observables: [
    {
      key: 't',
      keyIsQuantity: false,
      dimension: pure,
      kind: 'instant',
      label: 'Hop attempts',
      description:
        'Since the start: one per step. An attempt from an empty oscillator moves nothing.',
    },
    {
      key: 'mode',
      dimension: pure,
      kind: 'instant',
      label: 'System',
      description: '0 for two Einstein solids, 1 for the Ehrenfest urn.',
    },
    {
      key: 'qA',
      dimension: pure,
      kind: 'instant',
      se: true,
      label: 'Quanta in A',
      description: 'Solids: the quanta on A’s oscillators. Urn: 0.',
    },
    {
      key: 'qB',
      dimension: pure,
      kind: 'instant',
      se: true,
      label: 'Quanta in B',
      description: 'Solids: q − q_A. Urn: 0.',
    },
    {
      key: 'fracA',
      dimension: pure,
      kind: 'instant',
      se: true,
      label: 'Share in A',
      description: 'Solids: q_A/q (0 with no quanta). Urn: the share of the balls in the left urn.',
    },
    {
      key: 'lnOmegaA',
      dimension: pure,
      kind: 'instant',
      label: 'ln Ω of A',
      description:
        'Solids: ln C(q_A + N_A − 1, q_A), the ways to put A’s quanta on its oscillators. Urn: ln C(N, N_L), the ways to choose the balls on the left.',
    },
    {
      key: 'lnOmegaB',
      dimension: pure,
      kind: 'instant',
      label: 'ln Ω of B',
      description: 'Solids: as for A. Urn: 0.',
    },
    {
      key: 'lnOmega',
      dimension: pure,
      kind: 'instant',
      label: 'ln Ω of the whole',
      description: 'ln Ω_A + ln Ω_B: the microstates of this macrostate.',
    },
    {
      key: 'S',
      quantity: 'S',
      kind: 'instant',
      label: 'Entropy',
      description: 'k_B ln Ω of the whole.',
    },
    {
      key: 'lnOmegaDeficit',
      dimension: pure,
      kind: 'instant',
      label: 'Distance from the most probable macrostate',
      description:
        'ln Ω at the most probable macrostate, less ln Ω now: never negative, and zero at the peak.',
    },
    {
      key: 'TA',
      quantity: 'T',
      kind: 'instant',
      se: true,
      label: 'Temperature of A (Stirling estimate)',
      description:
        'A large-solid estimate from A’s quanta per oscillator: k_BT/ε = 1/ln(1 + N_A/q_A), Stirling’s approximation. Not the exact temperature of a finite solid: for tens of oscillators, or few quanta, it is a rough guide. 0 when q_A = 0, the limit of the formula as q_A → 0, by convention; 0 in urn mode.',
    },
    {
      key: 'TB',
      quantity: 'T',
      kind: 'instant',
      se: true,
      label: 'Temperature of B (Stirling estimate)',
      description: 'As for A: a large-solid estimate, 0 by convention when q_B = 0.',
    },
    {
      key: 'pNow',
      quantity: 'prob',
      kind: 'instant',
      label: 'Probability of the present macrostate',
      description:
        'In equilibrium with the solids touching: Ω_A Ω_B / Ω_total for the present q_A, or C(N, N_L)/2^N for the urn.',
    },
    {
      key: 'mostProbable',
      dimension: pure,
      kind: 'instant',
      label: 'Most probable macrostate',
      description: 'The q_A (solids) or N_L (urn) with the most microstates.',
    },
    {
      key: 'NL',
      dimension: pure,
      kind: 'instant',
      se: true,
      label: 'Balls on the left',
      description: 'Urn: the balls in the left urn. Solids: 0.',
    },
  ],
  inputs: [
    {
      key: 'contact',
      dimension: pure,
      min: 0,
      max: 1,
      default: 1,
      param: 'contact',
      label: 'Contact',
      description:
        '1 when the solids touch, so a quantum may hop from one to the other; 0 when they are separated. Other values round to the nearer. No effect in urn mode.',
    },
    {
      key: 'eps',
      quantity: 'E',
      min: 0.001 * EV,
      max: 0.1 * EV,
      default: 0.01 * EV,
      param: 'eps',
      label: 'Size of one quantum',
      description:
        'Sets the temperature scale only: the hops, and so every count and ln Ω, do not depend on it.',
    },
  ],
  snapshot: {
    type: 'float32',
    header: [
      { key: 'mode', description: '0 for two solids, 1 for the urn.' },
      { key: 'NA', description: 'Oscillators in A, or balls in the urn.' },
      { key: 'NB', description: 'Oscillators in B; 0 for the urn.' },
      { key: 'q', description: 'Quanta in all; 0 for the urn.' },
      { key: 'qA', description: 'Quanta in A.' },
      { key: 'NL', description: 'Balls on the left.' },
      { key: 'mostProbable', description: 'The most probable q_A or N_L.' },
      { key: 'reserved', description: 'Always 0.' },
    ],
    arrays: [
      {
        key: 'nA',
        count: ['NA'],
        description:
          'Solids: the quanta on each of A’s oscillators. Urn: the urn each ball is in, 0 for left and 1 for right.',
      },
      {
        key: 'nB',
        count: ['NB'],
        description: 'Solids: the quanta on each of B’s oscillators. Urn: empty.',
      },
    ],
  },
  envelope: {
    notes: [
      'The model is exact combinatorics: every count and ln Ω holds for any number of oscillators, quanta or balls in range. The claims ran the engine with solids of 1 to 1000 oscillators (N_A up to 200) and up to 1000 quanta, and urns of 4, 10 and 50 balls, within the params’ limits (N_A ≤ 400, N_B ≤ 1000, q ≤ 2000, up to 1000 balls). The analytic claims equal-temperatures and fluctuation-scaling evaluate the exact counts of @simengr/equations, not the engine, at inputs up to N_A = 2000, N_B = 3000 and q = 6000, beyond those limits.',
      'TA and TB are Stirling estimates, k_BT/ε = 1/ln(1 + N/q), not the exact temperatures of finite solids. For a solid of tens of oscillators, or with few quanta, they are a rough guide: the most probable split has equal Stirling temperatures to a few per cent at hundreds of oscillators, a few tenths of a per cent at thousands. At zero quanta they are 0 by convention.',
      'The equilibrium averages are over time. How long equilibrium takes grows with the system: about N_A + N_B hop attempts for each quantum to move once, more to spread over thousands of oscillators.',
    ],
  },
  cost: {
    per: 'hop attempt',
    ns: [40, 55],
    machine: 'Intel Xeon 2.10 GHz cloud VM (4 vCPUs), Linux 6.18, Node 22.23.5',
    measured: '2026-12-12',
    notes:
      'About 52–55 ns per hop attempt between solids, 41–42 ns per draw in the urn, whatever the size. observe and snapshot each take under 0.3 µs; the equilibrium distribution is computed once, at init.',
  },
  references: [
    {
      key: 'schroeder',
      locator: '§§2.2–2.4, 3.1 and 6.1',
      supports:
        'the Einstein solid, interacting solids and the most probable macrostate, temperature from ∂S/∂U, and the Boltzmann factor for a small system and a reservoir',
    },
    {
      key: 'moore-schroeder-1997',
      supports: 'Einstein solids exchanging energy, counted exactly and simulated',
    },
    { key: 'einstein-1907', supports: 'the Einstein model of a solid' },
    { key: 'boltzmann-1877', supports: 'S = k ln Ω, and the equal likelihood of microstates' },
    {
      key: 'kac-1947',
      supports: 'the Ehrenfest urn: its binomial stationary distribution and the decay of the mean',
    },
  ],
  presets: [
    {
      id: 'two-solids',
      label: 'Two solids, all the energy in A',
      description:
        'The default: two solids of 40 oscillators with all 80 quanta in A. The quanta spread until each solid holds about half, and ln Ω climbs to its peak.',
      params: { mode: 0, NA: 40, NB: 40, q: 80, startA: 1 },
    },
    {
      id: 'few-quanta',
      label: 'Few quanta',
      description: 'Only 4 quanta between the same solids: the split fluctuates wildly.',
      params: { mode: 0, NA: 40, NB: 40, q: 4, startA: 1 },
    },
    {
      id: 'unequal-solids',
      label: 'A small solid and a big one',
      description:
        '300 oscillators against 1000, sharing 2000 quanta, a quarter of them in A at first. A settles near 300/1300 of them: equal quanta per oscillator, so equal temperatures.',
      params: { mode: 0, NA: 300, NB: 1000, q: 2000, startA: 0.25 },
    },
    {
      id: 'reservoir',
      label: 'One oscillator and a reservoir',
      description:
        'One oscillator against 1000 sharing 1000 quanta: its energy follows the Boltzmann distribution.',
      params: { mode: 0, NA: 1, NB: 1000, q: 1000, startA: 0 },
    },
    {
      id: 'ehrenfest-urn',
      label: 'Ehrenfest urn',
      description:
        '100 balls, all in the left urn; each step one ball, chosen at random, changes urn. The left urn empties towards 50 and then hovers there.',
      params: { mode: 1, balls: 100, startL: 1 },
    },
  ],
};
