/**
 * Particle Lab's contract v2 manifest (ADR 0011): what the engine computes, in which units,
 * where its claims were verified, what a step costs, and the sources behind it. Plain data:
 * the gallery renders it and hosts read it.
 *
 * It imports nothing from the engine, so wall modes appear as numbers (see WALLS in
 * particle-lab.ts); the tests check them by name.
 *
 * The engine works in reduced argon units inside (σ, ε, m_Ar, k_B = 1); every param,
 * observable and measurement here is SI.
 */

import type { EngineManifest } from '@simengr/kernel';

/** σ of argon, m: the envelope's lengths are whole numbers of it. */
const SIGMA = 3.405e-10;
const momentum = { kg: 1, m: 1, s: -1 };
const speed2 = { m: 2, s: -2 };
const energy = { kg: 1, m: 2, s: -2 };
const length = { m: 1 };
const pressure2d = { kg: 1, s: -2 };

export const PARTICLE_LAB_MANIFEST: EngineManifest = {
  id: 'particle-lab',
  version: '0.1.2',
  contract: '2',
  model:
    'A 2D gas of soft disks (the repulsive WCA core of Lennard-Jones, or the full Lennard-Jones potential cut at 2.5 d) in a square box with reflecting, thermal or periodic walls and optional gravity, by velocity-Verlet molecular dynamics with cell lists',
  observables: [
    { key: 't', quantity: 't', kind: 'instant', description: 'Time since the start.' },
    { key: 'N', quantity: 'N', kind: 'instant' },
    {
      key: 'T',
      quantity: 'T',
      kind: 'instant',
      se: true,
      description: 'Kinetic temperature: in 2D the mean kinetic energy per particle is k_BT.',
    },
    { key: 'A', quantity: 'A', kind: 'instant', description: 'Box area, L².' },
    { key: 'm', quantity: 'm', kind: 'instant' },
    { key: 'd', quantity: 'd', kind: 'instant' },
    { key: 'Ek', quantity: 'Ek', kind: 'instant', se: true },
    {
      key: 'E',
      quantity: 'E',
      kind: 'instant',
      description:
        'Total energy: kinetic, pair potential and, with gravity, m g y. Changed only by heat from thermal walls, and by the integrator’s error (the energy ledger).',
    },
    {
      key: 'K',
      dimension: energy,
      unit: 'J',
      kind: 'instant',
      label: 'Kinetic energy',
      description: 'Total kinetic energy, N·Ek: the scale of the energy ledger.',
    },
    { key: 'v2', quantity: 'v2', kind: 'instant', se: true },
    { key: 'vx2', quantity: 'vx2', kind: 'instant', se: true },
    {
      key: 'vy2',
      dimension: speed2,
      unit: 'm²/s²',
      kind: 'instant',
      se: true,
      label: 'Mean square y-velocity',
      description: '⟨v_y²⟩: by equipartition, equal to ⟨v_x²⟩ on average.',
    },
    {
      key: 'mvx2',
      dimension: energy,
      unit: 'J',
      kind: 'instant',
      se: true,
      label: 'm⟨v_x²⟩',
      description: 'The kinetic-theory pressure is N m⟨v_x²⟩ / A.',
    },
    {
      key: 'px',
      dimension: momentum,
      unit: 'kg·m/s',
      kind: 'instant',
      label: 'Momentum, x',
      description: 'Total momentum: conserved only with periodic boundaries.',
    },
    { key: 'py', dimension: momentum, unit: 'kg·m/s', kind: 'instant', label: 'Momentum, y' },
    {
      key: 'impulse',
      dimension: momentum,
      unit: 'N·s',
      kind: 'cumulative',
      label: 'Wall impulse',
      description:
        'Momentum delivered to the walls since the start. Pressure = Δimpulse / (Δt · perimeter).',
    },
    {
      key: 'impulseSmooth',
      dimension: momentum,
      unit: 'N·s',
      kind: 'cumulative',
      label: 'Wall impulse, smoothed',
      description:
        'impulse plus the momentum each particle carries towards its next wall hit, in proportion to how far along its path it is. It grows continuously rather than in jumps, so block-averaged error bars of the pressure behave; the difference from impulse is bounded, so the long-run pressure is the same.',
    },
    {
      key: 'virialIntegral',
      dimension: { kg: 1, m: 2, s: -1 },
      unit: 'J·s',
      kind: 'cumulative',
      label: 'Virial integral',
      description: '∫ (E_k + ½ Σ r·F) dt; Δ / (Δt · A) is the virial pressure.',
    },
    {
      key: 'Q',
      quantity: 'Q',
      kind: 'cumulative',
      description: 'Heat the thermal walls have given the gas since the start.',
    },
    {
      key: 'ledger',
      dimension: energy,
      unit: 'J',
      kind: 'instant',
      label: 'Energy ledger residual',
      description:
        'E − E₀ − Q: zero but for the integrator’s error. A param changed in place that moves the energy (T, L, m, g, attraction, walls) moves E₀ with it.',
    },
    {
      key: 'perimeter',
      dimension: length,
      kind: 'instant',
      label: 'Wall length',
      description: '4L, or 0 with periodic boundaries.',
    },
    { key: 'walls', dimension: {}, kind: 'instant', label: 'Wall mode' },
    {
      key: 'g',
      quantity: 'accel',
      kind: 'instant',
      description: 'Gravity acting: the param with walls, 0 with periodic boundaries.',
    },
    {
      key: 'yMean',
      dimension: length,
      kind: 'instant',
      se: true,
      label: 'Mean height',
      description: 'Mean height of the particle centres above the floor.',
    },
    { key: 'attraction', dimension: {}, kind: 'instant', label: 'Attraction on' },
    {
      key: 'msd',
      quantity: 'msd',
      kind: 'instant',
      description:
        'Mean squared displacement since the tracking origin, unwrapped across periodic edges, in the laboratory frame. The random start leaves the gas a small net momentum, which a periodic box conserves, so the displacement includes the centre of mass’s drift, |V_cm|² t²; subtract it to measure diffusion. The action markOrigin restarts it, and so does any param change in place.',
    },
    {
      key: 'tMsd',
      dimension: { s: 1 },
      kind: 'instant',
      label: 'Time since the tracking origin',
    },
    {
      key: 'P2',
      quantity: 'P2',
      kind: 'interval',
      se: true,
      description:
        'Pressure over the interval: from the smoothed wall impulse with walls, from the virial without.',
    },
    {
      key: 'P2wall',
      dimension: pressure2d,
      unit: 'N/m',
      kind: 'interval',
      se: true,
      relevantWhen: { key: 'walls', values: [0, 1] },
      label: 'Wall pressure',
      description: 'Pressure from the raw wall impulse over the interval.',
    },
    {
      key: 'P2vir',
      dimension: pressure2d,
      unit: 'N/m',
      kind: 'interval',
      se: true,
      label: 'Virial pressure',
      description: 'Pressure from the virial theorem over the interval: needs no walls.',
    },
  ],
  ledgers: [
    {
      id: 'energy',
      equation:
        'E − E₀ = Q, with E kinetic + pair potential + m g y, and Q the heat from thermal walls',
      residual: 'ledger',
      flows: ['Q'],
      tolerance: { class: 'order', order: 2, bound: 5e-3, scale: 'K' },
      note: 'Order 2 holds for the purely repulsive WCA disks (attraction off). With Lennard-Jones attraction the force jumps by about 0.04 ε/d at the 2.5 d cutoff, so the error is not second order in the timestep; there the bound of 5 × 10⁻³ of the kinetic energy applies alone.',
    },
  ],
  snapshot: {
    type: 'float32',
    header: [
      { key: 'L', description: 'Box side, in σ_Ar.' },
      { key: 'n', description: 'Number of particles.' },
      { key: 'T', description: 'Kinetic temperature, in ε/k_B.' },
      { key: 'walls', description: 'Wall mode: 0 reflecting, 1 thermal, 2 periodic.' },
      { key: 'd', description: 'Particle diameter, in σ_Ar.' },
      { key: 'm', description: 'Particle mass, in m_Ar.' },
      { key: 'hitCount', description: 'Wall hits in this snapshot, at most 64.' },
      { key: 'Tw', description: 'Wall temperature, in ε/k_B.' },
      { key: 'g', description: 'Gravity acting, reduced.' },
      { key: 'attraction', description: '1 if the Lennard-Jones attraction is on.' },
    ],
    arrays: [
      {
        key: 'particles',
        count: ['n'],
        fields: ['x', 'y', 'vx', 'vy'],
        description: 'Position (σ_Ar) and velocity (σ_Ar/τ) of each particle.',
      },
      {
        key: 'hits',
        count: ['hitCount'],
        fields: ['x', 'y', 'dp'],
        description:
          'Wall hits since the last snapshot, oldest first, at most 64: where, and the momentum delivered (reduced). Taking a snapshot hands them over and forgets them.',
      },
    ],
  },
  envelope: {
    params: {
      N: { min: 20, max: 300 },
      d: { min: 0.5 * SIGMA, max: 1.5 * SIGMA },
    },
    notes: [
      'Particles start on a jittered square lattice, which needs room: a box side of at least 1.05 d ⌈√N⌉. With up to 300 disks of up to 1.5 σ, every box size in range has room. Outside, the disks can start overlapping and the run blows up; diagnostics reports `crowded` when they would.',
      'The claims ran with 20 to 400 particles in boxes of 15 to 80 σ, at 30 to 1200 K, with masses from helium to xenon and diameters from 0.5 to 2 σ.',
      'Energy is conserved to the integrator’s error, measured from the start to the end of each claim’s run: within 5 × 10⁻³ of the energy, the bound the energy and timestep claims hold. Over 1000 seeds most runs stay within 2 × 10⁻³, but an unusually hard collision can jump the error, up to 4.5 × 10⁻³ in those seeds. The step is scaled with d√m and with the hottest temperature in play, the fall through the box under gravity included.',
      'The second-virial pressure theory the claims compare with holds in a dilute gas; at the densest setups (300 disks in 45 σ) the measured pressure is a few per cent above it. That is the theory’s limit, not the engine’s.',
    ],
  },
  cost: {
    per: 'particle × step',
    ns: [80, 90],
    machine: 'Intel Xeon 2.10 GHz cloud VM (4 vCPUs), Linux 6.18, Node 22.23.5',
    measured: '2026-12-12',
    notes:
      'About 80–90 ns per particle per step, so a 150-particle step takes about 13 µs. Lennard-Jones attraction, with its longer cutoff, costs more per particle in a dense box. observe is O(N); snapshot copies 4 numbers per particle.',
  },
  references: [
    {
      key: 'alder-wainwright-1959',
      supports:
        'molecular dynamics: a model gas followed particle by particle through its collisions',
    },
    {
      key: 'verlet-1967',
      supports: 'the step-by-step integration scheme, here in its velocity form',
    },
    { key: 'wca-1971', supports: 'the purely repulsive WCA potential of the disks' },
    { key: 'lennard-jones-1924', supports: 'the Lennard-Jones potential, for attraction' },
    { key: 'maxwell-1860', supports: 'the Maxwell speed distribution' },
    {
      key: 'frenkel-smit',
      supports: 'molecular dynamics in practice: cell lists, the virial pressure, thermal walls',
    },
    { key: 'allen-tildesley', supports: 'molecular dynamics of simple liquids and gases' },
    {
      key: 'schroeder',
      locator: '§1.2–1.3, §6.1 and §6.4',
      supports: 'the ideal gas and equipartition, the Boltzmann factor, the Maxwell distribution',
    },
    {
      key: 'alder-wainwright-1970',
      supports:
        'the long-time tail of the velocity autocorrelation function, which in 2D prevents a strictly constant diffusion coefficient',
    },
    {
      key: 'einstein-1905',
      supports: 'diffusion: the mean squared displacement grows linearly in time',
    },
  ],
  presets: [
    {
      id: 'argon',
      label: 'Argon in a box',
      description: 'The default: 150 argon atoms at 300 K in a 24 nm box with reflecting walls.',
      params: {},
    },
    {
      id: 'maxwell-boltzmann',
      label: 'A dense gas',
      description:
        '300 atoms in a 15 nm box: about one collision per particle per picosecond, so the speeds settle into the Maxwell–Boltzmann distribution quickly.',
      params: { N: 300, L: 1.53e-8 },
    },
    {
      id: 'hot-walls',
      label: 'Thermal walls heat a cold gas',
      description: '100 atoms at 150 K in walls at 600 K: the gas warms to the wall temperature.',
      params: { N: 100, T: 150, L: 1.36e-8, walls: 1, Tw: 600 },
    },
    {
      id: 'atmosphere',
      label: 'An atmosphere',
      description:
        'Gravity strong enough to fit an atmosphere into the box, with thermal walls at 300 K: the density falls with height as e^{−mgy/k_BT}.',
      params: { N: 100, walls: 1, g: 5.2e12 },
    },
    {
      id: 'lennard-jones',
      label: 'A Lennard-Jones gas',
      description:
        '150 atoms that attract, at 100 K in a periodic box: below the Boyle temperature, so the pressure is below the ideal gas’s.',
      params: { T: 100, L: 2.04e-8, walls: 2, attraction: 1 },
    },
    {
      id: 'condensation',
      label: 'Cold walls condense the gas',
      description:
        'Lennard-Jones atoms in a small box with walls at 60 K: they gather into clusters.',
      params: { L: 1.0215e-8, walls: 1, Tw: 60, attraction: 1 },
    },
  ],
};
