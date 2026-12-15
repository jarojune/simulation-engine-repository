/**
 * Piston Lab's contract v2 manifest (ADR 0011): what the engine computes, in which units,
 * where its claims were verified, what a step costs, and the sources behind it. Plain data:
 * the gallery renders it and hosts read it.
 *
 * It imports nothing from the engine, so partition and wall modes appear as numbers (see
 * PARTITION and PISTON_WALLS in piston-lab.ts); the tests check them by name.
 *
 * The engine works in reduced argon units inside (σ, ε, m_Ar, k_B = 1); every param, input,
 * observable and measurement here is SI.
 */

import type { EngineManifest } from '@simengr/kernel';

/** σ of argon, m: piston heights are whole numbers of it. */
const SIGMA = 3.405e-10;
const momentum = { kg: 1, m: 1, s: -1 };
const energy = { kg: 1, m: 2, s: -2 };
const entropy = { kg: 1, m: 2, s: -2, K: -1 };
const length = { m: 1 };

export const PISTON_LAB_MANIFEST: EngineManifest = {
  id: 'piston-lab',
  version: '0.1.1',
  contract: '2',
  model:
    'A 2D gas of WCA disks in a cylinder 60 σ wide, closed by a piston that moves at a set speed, with insulating or thermal walls, and an optional partition: insulating, conducting, removable, or a door kept by Maxwell’s demon. Velocity-Verlet molecular dynamics with cell lists',
  observables: [
    { key: 't', quantity: 't', kind: 'instant', description: 'Time since the start.' },
    { key: 'N', quantity: 'N', kind: 'instant' },
    {
      key: 'T',
      quantity: 'T',
      kind: 'instant',
      se: true,
      description: 'Kinetic temperature of the whole gas: k_BT is the mean kinetic energy.',
    },
    {
      key: 'TL',
      quantity: 'T',
      kind: 'instant',
      se: true,
      nanWhen: 'no particle is left of the middle',
      label: 'Temperature, left',
      description: 'Kinetic temperature of the particles left of the middle.',
    },
    {
      key: 'TR',
      quantity: 'T',
      kind: 'instant',
      se: true,
      nanWhen:
        'no particle is right of the middle, as while a gas that started in the left chamber is kept there',
      label: 'Temperature, right',
      description: 'Kinetic temperature of the particles right of the middle.',
    },
    {
      key: 'NL',
      dimension: {},
      kind: 'instant',
      se: true,
      label: 'Particles, left',
      description: 'Particles left of the middle.',
    },
    {
      key: 'fAL',
      dimension: {},
      kind: 'instant',
      se: true,
      label: 'Gas A on the left',
      description:
        'Fraction of gas A that is left of the middle: 1 at the start of a mixing run, ½ once mixed.',
    },
    { key: 'A', quantity: 'A', kind: 'instant', description: 'Area under the piston.' },
    {
      key: 'Y',
      dimension: length,
      kind: 'instant',
      label: 'Piston height',
      description: 'Where the piston is now; it glides towards the target height H at speed u.',
    },
    {
      key: 'E',
      quantity: 'E',
      kind: 'instant',
      description: 'Energy of the gas: kinetic and pair potential.',
    },
    {
      key: 'Ep',
      dimension: energy,
      unit: 'J',
      kind: 'instant',
      label: 'Partition energy',
      description: 'Energy of the conducting partition relative to its start; 0 for the others.',
    },
    {
      key: 'Q',
      quantity: 'Q',
      kind: 'cumulative',
      description: 'Heat the thermal walls have given the gas since the start.',
    },
    {
      key: 'W',
      quantity: 'W',
      kind: 'cumulative',
      description: 'Work the piston has done on the gas since the start, hit by hit.',
    },
    {
      key: 'Qpart',
      dimension: energy,
      unit: 'J',
      kind: 'cumulative',
      label: 'Heat through the partition',
      description:
        'Energy the conducting partition has taken from the left gas. Once the partition’s own energy settles it is the heat passed to the right gas; during a transient it includes energy stored in the partition (Ep).',
    },
    {
      key: 'dE',
      dimension: energy,
      unit: 'J',
      kind: 'instant',
      label: 'Energy change',
      description: 'Change in the energy of gas and partition since the start.',
    },
    {
      key: 'ledger',
      dimension: energy,
      unit: 'J',
      kind: 'instant',
      label: 'First-law residual',
      description:
        'ΔE − Q − W: zero but for the integrator’s error, through every action: the partition goes only once no pair across it interacts.',
    },
    {
      key: 'pistonImpulse',
      dimension: momentum,
      unit: 'N·s',
      kind: 'cumulative',
      label: 'Piston impulse',
      description: 'Momentum the gas has delivered to the piston since the start.',
    },
    {
      key: 'width',
      dimension: length,
      kind: 'instant',
      label: 'Cylinder width',
      description: 'Width of the cylinder and of the piston: 60 σ.',
    },
    {
      key: 'partition',
      dimension: {},
      kind: 'instant',
      label: 'Partition',
      description: 'The partition standing: 0 none or removed, 1 insulating, 2 conducting, 3 door.',
    },
    {
      key: 'Tp',
      quantity: 'T',
      kind: 'instant',
      se: true,
      nanWhen: 'no conducting partition stands',
      label: 'Partition temperature',
      description: 'Temperature of the conducting partition, from its energy and heat capacity.',
    },
    {
      key: 'bits',
      quantity: 'bits',
      kind: 'cumulative',
      description: 'Records the demon has taken: one bit for each particle that reached the door.',
    },
    {
      key: 'passes',
      dimension: {},
      kind: 'cumulative',
      label: 'Passes',
      description: 'Particles the demon has let through the door.',
    },
    {
      key: 'dSgas',
      dimension: entropy,
      unit: 'J/K',
      kind: 'instant',
      label: 'Gas entropy change',
      description:
        'Ideal-gas entropy change of the gas since the start, N_s k_B [ln T_s + ln(A_s/N_s)] summed over the chambers.',
    },
    {
      key: 'Sdemon',
      dimension: entropy,
      unit: 'J/K',
      kind: 'instant',
      label: 'Full-bit erasure cost of the records',
      description:
        'bits × k_B ln 2: the entropy erasing the demon’s records produces if each is erased as an independent, maximally uncertain bit. The least cost is the records’ Shannon entropy, lower if they are biased or correlated; for the demon preset it is about 0.98 bits per record (see the model card).',
    },
    {
      key: 'P2',
      quantity: 'P2',
      kind: 'interval',
      se: true,
      description: 'Pressure on the piston over the interval: Δ(piston impulse) / (Δt · width).',
    },
  ],
  inputs: [
    {
      key: 'H',
      quantity: 'L',
      min: 20 * SIGMA,
      max: 100 * SIGMA,
      default: 60 * SIGMA,
      param: 'H',
      label: 'Piston height',
      description: 'Target height: the piston glides there at speed u.',
    },
    {
      key: 'u',
      quantity: 'v',
      min: 1,
      max: 300,
      default: 10,
      param: 'u',
      label: 'Piston speed',
    },
    {
      key: 'Td',
      quantity: 'T',
      min: 30,
      max: 1200,
      default: 300,
      param: 'Td',
      label: 'Demon’s threshold',
      description:
        'A particle is fast if its kinetic energy exceeds k_B T_d. Only the door uses it.',
    },
  ],
  ledgers: [
    {
      id: 'first-law',
      equation: 'ΔE = Q + W, with E the energy of gas and partition',
      residual: 'ledger',
      flows: ['Q', 'W'],
      tolerance: { class: 'order', order: 2, bound: 2e-3, scale: 'E' },
      note: 'The bound holds for runs of thousands of steps, as the conformance suite runs them. With thermal walls or a conducting partition the residual wanders like a random walk over longer runs: after 500 000 steps with a conducting partition its median is 4.4 × 10⁻⁴ of E and its largest 4.5 × 10⁻³ (200 seeds), so the claims over long runs allow 10⁻² of E (zeroth-law), 5 × 10⁻³ of the work (insulated compression) or 10⁻² of |Q| + |W| (thermal walls). An insulated compression lasting 1.4 million steps reached 5.7 × 10⁻³ of the work. Removing the partition keeps it closed.',
    },
  ],
  snapshot: {
    type: 'float32',
    header: [
      { key: 'width', description: 'Cylinder width, in σ_Ar (60).' },
      { key: 'Y', description: 'Piston height, in σ_Ar.' },
      { key: 'n', description: 'Number of particles.' },
      { key: 'walls', description: 'Walls: 0 insulating, 1 thermal.' },
      { key: 'partition', description: 'Partition standing: 0 none, 1, 2 or 3 as the param.' },
      { key: 'hitCount', description: 'Wall hits in this snapshot, at most 64.' },
      { key: 'Tw', description: 'Wall temperature, in ε/k_B.' },
      { key: 'Hmax', description: 'Highest piston position, in σ_Ar (100).' },
      { key: 'T', description: 'Kinetic temperature of the gas, in ε/k_B.' },
      { key: 'target', description: 'Piston target height, in σ_Ar.' },
      { key: 'Tp', description: 'Conducting partition’s temperature, in ε/k_B; 0 otherwise.' },
      { key: 'U', description: 'Piston velocity, reduced, + up.' },
    ],
    arrays: [
      {
        key: 'particles',
        count: ['n'],
        fields: ['x', 'y', 'px', 'py', 'species'],
        description:
          'Position (σ_Ar), velocity scaled by √m (so that colour shows energy, not speed), and species (0 A, 1 B) of each particle.',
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
      N: { min: 20, max: 200 },
      T: { min: 100, max: 900 },
      T2: { min: 100, max: 900 },
      Tw: { min: 100, max: 900 },
      H: { min: 30 * SIGMA, max: 100 * SIGMA },
    },
    inputs: {
      H: { min: 30 * SIGMA, max: 100 * SIGMA },
    },
    notes: [
      'The claims ran with 60 to 200 particles at 150 to 600 K, the piston between 30 and 100 σ moving at 10 to 300 m/s, and a small gas of 4 for reproducibility. The envelope widens that a little; the cylinder’s width is fixed at 60 σ.',
      'Energy is conserved to the integrator’s error (the first-law ledger), with rare jumps in unusually hard collisions: the ledger’s note gives the scale for each kind of run. The step is scaled for the lightest species and the hottest temperature at the start, with a factor of two to spare. Compressions that heat the gas more were measured (30 seeds, 200 disks from 100 σ): to 30 σ at 300 m/s from 100 K, 8 times hotter, and to 20 σ, 13 times, the energy error stayed within 2.1 × 10⁻³ of the work, as in the claims’ own compressions. It grows with the run’s length instead: 5.7 × 10⁻³ of the work for a compression at 10 m/s lasting 1.4 million steps.',
      'A piston much faster than the particles (u above about 300 m/s for argon at 300 K) leaves a gap the gas cannot follow: the work then depends on u, as the irreversibility claim shows, rather than on the pressure alone.',
      'The partition is removed only once no pair across it is within the force cutoff, usually at once; otherwise it stays for up to about 1500 steps (200 seeds, dense cylinders). Removing it with a pair overlapping across it would switch on a repulsion of up to hundreds of times the gas’s energy.',
    ],
  },
  cost: {
    per: 'particle × step',
    ns: [75, 80],
    machine: 'Intel Xeon 2.10 GHz cloud VM (4 vCPUs), Linux 6.18, Node 22.23.5',
    measured: '2026-12-12',
    notes:
      'About 75–80 ns per particle per step from 120 to 400 particles, with or without walls, partition or demon, so the default 120-particle step takes about 9 µs. A tiny gas costs more per particle (122–164 ns at 4), where the fixed cost of a step dominates. observe takes 3–4 µs; snapshot copies 5 numbers per particle.',
  },
  references: [
    {
      key: 'schroeder',
      locator: '§1.1, §1.4–1.6, §2.6 and §3.2',
      supports:
        'the zeroth and first laws, heat and work, quasistatic processes, free expansion and the entropy of mixing',
    },
    {
      key: 'joule-1850',
      supports: 'the first law: work and heat are both energy, exchanged one for the other',
    },
    { key: 'maxwell-1871', supports: 'Maxwell’s demon, which sorts fast molecules from slow' },
    {
      key: 'szilard-1929',
      supports: 'the entropy cost of the information a demon gathers, one bit at a time',
    },
    { key: 'landauer-1961', supports: 'erasing one bit produces at least k_B ln 2 of entropy' },
    { key: 'bennett-1982', supports: 'the demon is paid for by erasing its records' },
    { key: 'leff-rex', supports: 'the demon’s history and its exorcism' },
    { key: 'wca-1971', supports: 'the purely repulsive WCA potential of the disks' },
    {
      key: 'verlet-1967',
      supports: 'the step-by-step integration scheme, here in its velocity form',
    },
  ],
  presets: [
    {
      id: 'insulated',
      label: 'An insulated cylinder',
      description: 'The default: 120 argon atoms at 300 K under a piston at 60 σ (20 nm).',
      params: {},
    },
    {
      id: 'adiabatic-compression',
      label: 'Adiabatic compression',
      description:
        'The piston starts at 100 σ, ready to move at 300 m/s: set H lower to compress the insulated gas, which heats as T·A stays nearly constant.',
      params: { H: 3.405e-8, u: 300 },
    },
    {
      id: 'thermal-walls',
      label: 'Compression with thermal walls',
      description:
        'As above, with walls at 450 K: heat flows through them while the piston works on the gas.',
      params: { H: 3.405e-8, u: 300, walls: 1, Tw: 450 },
    },
    {
      id: 'conducting-partition',
      label: 'Hot and cold, through a conducting wall',
      description:
        'A gas at 600 K on the left, 150 K on the right, and a thin conducting partition between: they come to one temperature.',
      params: { T: 600, T2: 150, partition: 2 },
    },
    {
      id: 'free-expansion',
      label: 'Free expansion',
      description:
        'The gas starts in the left chamber behind an insulating partition. Remove it (the action removePartition): the gas fills the cylinder with no work and no heat.',
      params: { partition: 1, leftOnly: 1 },
    },
    {
      id: 'mixing',
      label: 'Mixing two gases',
      description:
        'Argon on the left and helium on the right. Remove the partition and they spread evenly.',
      params: { partition: 1, species: 1, mB: 6.64647699833733e-27 },
    },
    {
      id: 'demon',
      label: 'Maxwell’s demon',
      description:
        '200 atoms and a door kept by a demon: it lets fast ones right and slow ones left, so the right warms and the left cools, and each record it takes costs at least k_B ln 2 to erase.',
      params: { N: 200, partition: 3 },
    },
  ],
};
