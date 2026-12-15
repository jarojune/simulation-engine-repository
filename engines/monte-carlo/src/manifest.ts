/**
 * Monte Carlo's contract v2 manifest (ADR 0011): what the engine computes, in which units,
 * where its claims were verified, what a step costs, and the sources behind it. Plain data:
 * the gallery renders it and hosts read it.
 *
 * It imports nothing from the engine, so models and starts appear as numbers (see MC_MODELS
 * and MC_START in monte-carlo.ts); the tests check them by name.
 *
 * Everything is in reduced units: energies, the field h and k_BT in units of one simulation
 * energy scale ε. In the Ising model the coupling is that scale, J = ε; in the paramagnet
 * J = 0, and ε is only the unit of h and k_BT. So every observable is a pure number, and `t` counts sweeps, not seconds.
 */

import type { EngineManifest } from '@simengr/kernel';

/** A pure number: magnetisation per spin, energy per spin in units of ε, a fraction. */
const pure = {};

export const MONTE_CARLO_MANIFEST: EngineManifest = {
  id: 'monte-carlo',
  version: '0.1.1',
  contract: '2',
  model:
    'Spins ±1 on an L × L square lattice with periodic boundaries, coupled to their four neighbours (the 2D Ising model) or independent (a paramagnet), in a field, sampled by single-spin-flip Metropolis Monte Carlo',
  timeUnit: 'sweep',
  observables: [
    {
      key: 't',
      keyIsQuantity: false,
      dimension: pure,
      kind: 'instant',
      label: 'Sweeps',
      description: 'Sweeps done since the start: one sweep is N = L² attempted flips.',
    },
    {
      key: 'm',
      keyIsQuantity: false,
      dimension: pure,
      kind: 'instant',
      se: true,
      label: 'Magnetisation per spin',
      description: 'M/N = the mean of the spins, from −1 (all down) to 1 (all up).',
    },
    {
      key: 'absM',
      dimension: pure,
      kind: 'instant',
      se: true,
      label: 'Absolute magnetisation per spin',
      description:
        '|M|/N. On a finite lattice in zero field the sign of M wanders, so ⟨m⟩ is zero at every temperature; ⟨|m|⟩ is what approaches the spontaneous magnetisation.',
    },
    {
      key: 'm2',
      dimension: pure,
      kind: 'instant',
      se: true,
      label: 'Magnetisation per spin, squared',
      description:
        'For the susceptibility. The modified (absolute-magnetisation) susceptibility per spin, χ′ = N(⟨m²⟩ − ⟨|m|⟩²)/k_BT, locates the transition peak on a finite lattice in zero field, and is what the claims use. It is not the linear-response susceptibility χ = N(⟨m²⟩ − ⟨m⟩²)/k_BT, which a host forms from `m` instead, for instance in a field.',
    },
    {
      key: 'e',
      dimension: pure,
      kind: 'instant',
      se: true,
      label: 'Energy per spin',
      description: 'E/N in units of ε, field term included: E = −J Σ s_i s_j − h Σ s_i.',
    },
    {
      key: 'e2',
      dimension: pure,
      kind: 'instant',
      se: true,
      label: 'Energy per spin, squared',
      description: 'For the heat capacity: C/(N k_B) = N(⟨e²⟩ − ⟨e⟩²)/(k_BT)².',
    },
    {
      key: 'acceptRate',
      dimension: pure,
      kind: 'instant',
      label: 'Acceptance rate',
      description: 'Fraction of the attempted flips accepted in the last sweep.',
    },
    {
      key: 'upFraction',
      dimension: pure,
      kind: 'instant',
      label: 'Fraction of spins up',
      description: '(1 + m)/2.',
    },
  ],
  inputs: [
    {
      key: 'kT',
      quantity: 'num',
      min: 0.1,
      max: 8,
      default: 2,
      param: 'kT',
      label: 'Temperature',
      description:
        'k_BT in units of the energy scale ε, which is the coupling J in the Ising model.',
    },
    {
      key: 'h',
      quantity: 'num',
      min: -2,
      max: 2,
      default: 0,
      param: 'h',
      label: 'Field',
      description: 'The field term h = μB, in units of ε.',
    },
  ],
  snapshot: {
    type: 'float32',
    header: [
      { key: 'L', description: 'Lattice side.' },
      { key: 'J', description: 'Coupling: 1 for the Ising model, 0 for the paramagnet.' },
      { key: 'kT', description: 'k_BT in units of ε.' },
      { key: 'h', description: 'Field term, in units of ε.' },
      { key: 'm', description: 'Magnetisation per spin.' },
      { key: 'e', description: 'Energy per spin, in units of ε.' },
      { key: 't', description: 'Sweeps done.' },
      { key: 'acceptRate', description: 'Fraction of flips accepted in the last sweep.' },
    ],
    arrays: [
      {
        key: 'spins',
        count: ['L', 'L'],
        description: 'Each spin, +1 or −1, row by row: site (x, y) is at y·L + x.',
      },
    ],
  },
  envelope: {
    params: { kT: { min: 0.5, max: 8 } },
    inputs: { kT: { min: 0.5, max: 8 } },
    notes: [
      'Metropolis sampling satisfies detailed balance at every temperature and field, so the chain samples the Boltzmann distribution wherever it runs. The envelope is where the claims were run: detailed balance for k_BT from 0.2 to 6 and |h| ≤ 2, the paramagnet for k_BT from 0.5 to 4, and the Ising model against exact results for k_BT from 1.5 to 3.5.',
      'The lower bound, k_BT ≥ 0.5 ε, is set by the interacting Ising model (J = ε). Below it almost no flip against a neighbour is accepted (e^{−8J/k_BT} < 10⁻⁶), so a lattice that starts random can stay in domains for longer than any run, and its averages are of a state that has not reached equilibrium. How far off depends on the start and the observable: from all up with h ≥ 0 the lattice starts in a ground state and stays near it, while from a random start ⟨|m|⟩ can be far from its equilibrium value and ⟨e⟩ is raised by the energy of the domain walls. The paramagnet has no neighbours to be trapped by; for it the bound is where its claims ran.',
      'Every claim is an equilibrium average. How many sweeps equilibrium takes is not bounded: near T_c the correlation time grows with the lattice (critical slowing down), and below T_c a random start coarsens slowly. The claims equilibrate for 50 to 2000 sweeps first.',
      'Finite lattices round off the transition: on an L × L lattice the peaks of the modified susceptibility χ′ and of C sit near T_c, not at it, and ⟨|m|⟩ stays above zero above T_c, by amounts that shrink as L grows.',
    ],
  },
  cost: {
    per: 'spin × sweep',
    ns: [40, 62],
    machine: 'Intel Xeon 2.10 GHz cloud VM (4 vCPUs), Linux 6.18, Node 22.23.5',
    measured: '2026-12-12',
    notes:
      'About 40 ns per spin per sweep at k_BT = 2, up to 62 at k_BT = 5, where more flips are accepted: a 64² sweep takes 0.17–0.26 ms, a 128² sweep about 0.8 ms. observe is under 0.3 µs; snapshot about 10 µs at 64².',
  },
  references: [
    {
      key: 'metropolis-1953',
      supports: 'the Metropolis algorithm and its detailed balance',
    },
    {
      key: 'newman-barkema',
      locator: 'chs. 2–3',
      supports:
        'Metropolis sampling of the Ising model, equilibration and correlation times, and the finite-lattice susceptibility',
    },
    { key: 'ising-1925', supports: 'the Ising model' },
    {
      key: 'onsager-1944',
      supports: 'the exact energy and the critical temperature of the 2D Ising model',
    },
    {
      key: 'yang-1952',
      supports: 'the exact spontaneous magnetisation of the 2D Ising model',
    },
    {
      key: 'schroeder',
      locator: '§3.3 and §8.2',
      supports: 'the two-state paramagnet, and the Ising model by Monte Carlo',
    },
  ],
  presets: [
    {
      id: 'ising',
      label: 'Ising model below T_c',
      description:
        'The default: 64² coupled spins at k_BT = 2 J, from a random start. Domains grow and merge until one direction wins.',
      params: { model: 1, kT: 2, h: 0, start: 0 },
    },
    {
      id: 'near-critical',
      label: 'Ising model at T_c',
      description:
        'From the ordered all-up state (a ground state in zero field) at k_BT = 2.27 J, just above T_c ≈ 2.269 J: the order dissolves into domains of every size, and it takes a long time.',
      params: { model: 1, kT: 2.27, h: 0, start: 1 },
    },
    {
      id: 'hot',
      label: 'Ising model above T_c',
      description: 'At k_BT = 4 J the spins stay disordered: small domains come and go.',
      params: { model: 1, kT: 4, h: 0, start: 0 },
    },
    {
      id: 'paramagnet',
      label: 'Paramagnet in a field',
      description:
        'Independent spins (J = 0) in a field h = 1 ε at k_BT = 2 ε line up on average as tanh(h/k_BT) ≈ 0.46.',
      params: { model: 0, kT: 2, h: 1, start: 0 },
    },
  ],
};
