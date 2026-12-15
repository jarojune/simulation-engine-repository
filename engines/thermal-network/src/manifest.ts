/**
 * Thermal Network's contract v2 manifest (ADR 0011): what the engine computes, in which units,
 * what it conserves and how closely, where its claims were verified, what a step costs, and
 * the sources behind it. Plain data: the gallery renders it and hosts read it.
 *
 * It declares no inputs in phase 2 (P2-D3): the contact conductance G is the only param
 * `reconfigure` changes in place besides the layout, and the timestep depends on it.
 */

import type { EngineManifest } from '@simengr/kernel';

/** The layouts, as in LAYOUTS (thermal-network.ts); the tests check them by name. */
const PAIR = 0;
const CHAIN = 1;
const THERMOMETER = 2;
const TRIANGLE = 3;

export const THERMAL_NETWORK_MANIFEST: EngineManifest = {
  id: 'thermal-network',
  version: '0.1.2',
  contract: '2',
  model:
    'Up to three lumped bodies with constant heat capacities, exchanging heat through contacts of one conductance G: classical fourth-order Runge–Kutta, with every stage moving heat between pairs of bodies',
  observables: [
    { key: 't', quantity: 't', kind: 'instant', label: 'Time' },
    { key: 'TA', quantity: 'T', kind: 'instant', label: 'Temperature of A' },
    { key: 'TB', quantity: 'T', kind: 'instant', label: 'Temperature of B' },
    {
      key: 'TC',
      quantity: 'T',
      kind: 'instant',
      label: 'Temperature of C',
      description: 'In the pair layout C touches nothing and keeps its starting temperature.',
    },
    {
      key: 'Tf',
      quantity: 'T',
      kind: 'instant',
      label: 'Final temperature',
      description:
        'The temperature the bodies connected to A would all settle at if left alone, from their energy: Σ C_i T_i / Σ C_i over those bodies.',
    },
    {
      key: 'QAB',
      quantity: 'Q',
      kind: 'cumulative',
      label: 'Heat from A to B',
      description: 'Through the A–B contact since the start; negative when it flowed from B to A.',
    },
    {
      key: 'QBC',
      quantity: 'Q',
      kind: 'cumulative',
      label: 'Heat from B to C',
      description: 'Through the B–C contact since the start.',
    },
    {
      key: 'QAC',
      quantity: 'Q',
      kind: 'cumulative',
      label: 'Heat from A to C',
      description: 'Through the A–C contact since the start.',
    },
    { key: 'flowAB', quantity: 'Qdot', kind: 'instant', label: 'Heat flow from A to B' },
    { key: 'flowBC', quantity: 'Qdot', kind: 'instant', label: 'Heat flow from B to C' },
    { key: 'flowAC', quantity: 'Qdot', kind: 'instant', label: 'Heat flow from A to C' },
    {
      key: 'dSA',
      quantity: 'S',
      kind: 'instant',
      label: 'Entropy change of A',
      description: 'C_A ln(T_A / T_A0), exact for a constant heat capacity.',
    },
    { key: 'dSB', quantity: 'S', kind: 'instant', label: 'Entropy change of B' },
    { key: 'dSC', quantity: 'S', kind: 'instant', label: 'Entropy change of C' },
    {
      key: 'dS',
      quantity: 'S',
      kind: 'instant',
      label: 'Total entropy change',
      description: 'Of the three bodies. Never negative.',
    },
    {
      key: 'Sdot',
      quantity: 'Sdot',
      kind: 'instant',
      label: 'Entropy production rate',
      description: 'Σ over contacts of the flow times (1/T_cold − 1/T_hot). Never negative.',
    },
    {
      key: 'dU',
      dimension: { kg: 1, m: 2, s: -2 },
      unit: 'J',
      kind: 'instant',
      label: 'Energy balance residual',
      description:
        'Σ C_i (T_i − T_i0), J: heat only moves between the bodies, so zero up to rounding.',
    },
    {
      key: 'layout',
      dimension: {},
      kind: 'instant',
      label: 'Layout',
      description: '0 pair, 1 chain, 2 thermometer, 3 triangle.',
    },
    {
      key: 'thermoAt',
      dimension: {},
      kind: 'instant',
      label: 'Body the thermometer touches',
      description: 'In the thermometer layout: 0 for A, 1 for B.',
    },
  ],
  ledgers: [
    {
      id: 'energy',
      equation: 'Σ C_i T_i = Σ C_i T_i0: the contacts only move heat between the bodies',
      residual: 'dU',
      flows: [],
      tolerance: { class: 'rounding', bound: 1e-4 },
    },
  ],
  snapshot: {
    type: 'float32',
    header: [
      { key: 'layout', dimension: {}, description: '0 pair, 1 chain, 2 thermometer, 3 triangle.' },
      { key: 'thermoAt', dimension: {}, description: 'Thermometer layout: 0 on A, 1 on B.' },
      { key: 'TA', quantity: 'T' },
      { key: 'TB', quantity: 'T' },
      { key: 'TC', quantity: 'T' },
      { key: 'CA', quantity: 'C' },
      { key: 'CB', quantity: 'C' },
      { key: 'CC', quantity: 'C' },
      { key: 'flowAB', quantity: 'Qdot' },
      { key: 'flowBC', quantity: 'Qdot' },
      { key: 'flowAC', quantity: 'Qdot' },
      { key: 'TA0', quantity: 'T', description: 'Starting temperature of A.' },
      { key: 'TB0', quantity: 'T', description: 'Starting temperature of B.' },
      { key: 'TC0', quantity: 'T', description: 'Starting temperature of C.' },
    ],
  },
  envelope: {
    notes: [
      'Verified over the whole range of every param.',
      'Each body is lumped: it has one temperature, which assumes heat spreads inside it much faster than across the contacts (a Biot number well below 1). Heat capacities and the conductance are constants.',
      'The timestep paces the run for display: 1/25 000 of √(C_A C_B)/G, capped at 1/20 of the fastest body’s time constant. RK4 stays accurate to about 1e-9 per step up to that cap, which the claims use.',
      'Energy ledger bound measured over 400 random runs of 200 steps and runs of a million steps at the extremes: at most 1.2 × 10⁻⁵ J, about 5 × 10⁻¹⁵ of the total energy, and it does not grow with the number of steps.',
    ],
  },
  cost: {
    per: 'step',
    ns: [180, 320],
    machine: 'Intel Xeon 2.10 GHz cloud VM (4 vCPUs), Linux 6.18, Node 22.23.5',
    measured: '2026-12-11',
    notes:
      'Pair 0.19–0.23 µs, chain 0.19–0.28 µs, triangle 0.25–0.32 µs. observe about 0.15 µs, snapshot about 0.12 µs.',
  },
  references: [
    {
      key: 'schroeder',
      locator: '§1.1, §1.7 and §3.2',
      supports: 'thermal equilibrium, heat flow and relaxation, and the entropy of heat transfer',
    },
    {
      key: 'callen',
      locator: 'ch. 2',
      supports: 'the conditions of thermal equilibrium',
    },
    {
      key: 'incropera',
      locator: '§3.1 and §5.1',
      supports: 'thermal resistance of a contact, and lumped bodies',
    },
    {
      key: 'hairer-norsett-wanner',
      locator: 'ch. II.1',
      supports: 'the classical fourth-order Runge–Kutta method',
    },
    { key: 'clausius-1865', supports: 'entropy, dS = δQ/T' },
  ],
  presets: [
    {
      id: 'pair',
      label: 'Two bodies',
      description:
        'Two bodies of water, 1 kg each (4184 J/K), at 360 K and 280 K, settle at 320 K.',
      params: { layout: PAIR },
    },
    {
      id: 'chain',
      label: 'Three in a row',
      description: 'A touches B, and B touches C: C warms only once B has.',
      params: { layout: CHAIN },
    },
    {
      id: 'triangle',
      label: 'Three, all touching',
      description: 'Every body touches every other.',
      params: { layout: TRIANGLE },
    },
    {
      id: 'thermometer',
      label: 'Two bodies and a thermometer',
      description:
        'A small body (50 J/K) touches A; the moveThermometer action moves it to B. It reads each without disturbing it much.',
      params: { layout: THERMOMETER, CC: 50 },
    },
  ],
};
