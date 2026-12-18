/**
 * Pipe Network's hand-built networks (phase 5, step 5): the example models of the manifest
 * (ADR 0027). Each is small enough to check by hand and isolates one thing the solve must get
 * right. The public benchmark networks (EPANET's Net1 to Net3, reduced to stage 1) are in
 * `networks/`, for the tests; they are not examples, to keep the manifest small.
 *
 * Numbers are SI: m, m³/s; roughness is Hazen–Williams C, Darcy–Weisbach ε in m, or Manning's n.
 */

import type { Network } from './network.js';

/** Two loops of six junctions fed by one reservoir: the default network. */
const loop: Network = {
  headLoss: 'hazen-williams',
  junctions: [
    { id: 'J1', elevation: 20, demand: 0.01, x: 1, y: 2 },
    { id: 'J2', elevation: 22, demand: 0.015, x: 2, y: 2 },
    { id: 'J3', elevation: 25, demand: 0.01, x: 3, y: 2 },
    { id: 'J4', elevation: 18, demand: 0.02, x: 1, y: 1 },
    { id: 'J5', elevation: 20, demand: 0.025, x: 2, y: 1 },
    { id: 'J6', elevation: 24, demand: 0.015, x: 3, y: 1 },
  ],
  reservoirs: [{ id: 'R', head: 80, x: 0, y: 2 }],
  pipes: [
    { id: 'P0', from: 'R', to: 'J1', length: 1500, diameter: 0.4, roughness: 120 },
    { id: 'P12', from: 'J1', to: 'J2', length: 600, diameter: 0.25, roughness: 110 },
    { id: 'P23', from: 'J2', to: 'J3', length: 600, diameter: 0.2, roughness: 110 },
    { id: 'P14', from: 'J1', to: 'J4', length: 500, diameter: 0.3, roughness: 120 },
    { id: 'P25', from: 'J2', to: 'J5', length: 500, diameter: 0.15, roughness: 100 },
    { id: 'P36', from: 'J3', to: 'J6', length: 500, diameter: 0.15, roughness: 100 },
    { id: 'P45', from: 'J4', to: 'J5', length: 600, diameter: 0.25, roughness: 110 },
    { id: 'P56', from: 'J5', to: 'J6', length: 600, diameter: 0.2, roughness: 110 },
  ],
};

/** One pipe from a reservoir to a junction with a demand: the head at the junction is closed-form. */
const singlePipe: Network = {
  headLoss: 'hazen-williams',
  junctions: [{ id: 'J', elevation: 10, demand: 0.05, x: 1, y: 0 }],
  reservoirs: [{ id: 'R', head: 50, x: 0, y: 0 }],
  pipes: [{ id: 'P', from: 'R', to: 'J', length: 1000, diameter: 0.3, roughness: 120 }],
};

/** Two pipes in series between two reservoirs, under Chezy–Manning, with a minor loss. */
const series: Network = {
  headLoss: 'chezy-manning',
  junctions: [{ id: 'J', elevation: 5, demand: 0, x: 1, y: 0 }],
  reservoirs: [
    { id: 'R1', head: 60, x: 0, y: 0 },
    { id: 'R2', head: 40, x: 2, y: 0 },
  ],
  pipes: [
    { id: 'P1', from: 'R1', to: 'J', length: 800, diameter: 0.25, roughness: 0.011 },
    {
      id: 'P2',
      from: 'J',
      to: 'R2',
      length: 600,
      diameter: 0.2,
      roughness: 0.012,
      minorLoss: 2.5,
    },
  ],
};

/** Three pipes in parallel from a reservoir to a junction, under Darcy–Weisbach. */
const parallel: Network = {
  headLoss: 'darcy-weisbach',
  junctions: [{ id: 'J', elevation: 0, demand: 0.08, x: 1, y: 0 }],
  reservoirs: [{ id: 'R', head: 40, x: 0, y: 0 }],
  pipes: [
    { id: 'P1', from: 'R', to: 'J', length: 500, diameter: 0.2, roughness: 0.00026 },
    { id: 'P2', from: 'R', to: 'J', length: 500, diameter: 0.15, roughness: 0.00015 },
    {
      id: 'P3',
      from: 'R',
      to: 'J',
      length: 700,
      diameter: 0.25,
      roughness: 0.0005,
      minorLoss: 1.2,
    },
  ],
};

/**
 * A balanced Wheatstone bridge: two identical paths from J1 to J4, joined across the middle by
 * pipe C. By symmetry no water crosses it, so it tests a pipe with no flow, where a power law's
 * gradient vanishes.
 */
const bridge: Network = {
  headLoss: 'hazen-williams',
  junctions: [
    { id: 'J1', elevation: 10, demand: 0, x: 1, y: 1 },
    { id: 'J2', elevation: 12, demand: 0.01, x: 2, y: 1.7 },
    { id: 'J3', elevation: 12, demand: 0.01, x: 2, y: 0.3 },
    { id: 'J4', elevation: 8, demand: 0.04, x: 3, y: 1 },
  ],
  reservoirs: [{ id: 'R', head: 70, x: 0, y: 1 }],
  pipes: [
    { id: 'P0', from: 'R', to: 'J1', length: 1000, diameter: 0.35, roughness: 130 },
    { id: 'A', from: 'J1', to: 'J2', length: 700, diameter: 0.2, roughness: 120 },
    { id: 'B', from: 'J1', to: 'J3', length: 700, diameter: 0.2, roughness: 120 },
    { id: 'C', from: 'J2', to: 'J3', length: 400, diameter: 0.15, roughness: 110 },
    { id: 'D', from: 'J2', to: 'J4', length: 900, diameter: 0.2, roughness: 120 },
    { id: 'E', from: 'J3', to: 'J4', length: 900, diameter: 0.2, roughness: 120 },
  ],
};

/**
 * A junction between two reservoirs. Water runs from R1 through J to R2; lowering R1 by 15 m
 * (the input `headShift`) reverses it in both pipes.
 */
const twoReservoirs: Network = {
  headLoss: 'hazen-williams',
  junctions: [{ id: 'J', elevation: 15, demand: 0.02, x: 1, y: 0 }],
  reservoirs: [
    { id: 'R1', head: 50, x: 0, y: 0 },
    { id: 'R2', head: 42, x: 2, y: 0 },
  ],
  pipes: [
    { id: 'P1', from: 'R1', to: 'J', length: 1200, diameter: 0.25, roughness: 120 },
    { id: 'P2', from: 'J', to: 'R2', length: 900, diameter: 0.2, roughness: 110 },
  ],
};

export const EXAMPLES = [
  {
    id: 'loop',
    label: 'Two loops',
    description: 'Six junctions in two loops, fed by one reservoir (Hazen–Williams).',
    model: loop,
  },
  {
    id: 'single-pipe',
    label: 'One pipe',
    description: 'A reservoir feeding one junction through one pipe (Hazen–Williams).',
    model: singlePipe,
  },
  {
    id: 'series',
    label: 'Pipes in series',
    description:
      'Two pipes in series between two reservoirs, one with a minor loss (Chezy–Manning).',
    model: series,
  },
  {
    id: 'parallel',
    label: 'Pipes in parallel',
    description:
      'Three parallel pipes from a reservoir to one junction, one with a minor loss (Darcy–Weisbach).',
    model: parallel,
  },
  {
    id: 'bridge',
    label: 'Balanced bridge',
    description:
      'Two identical paths joined across the middle: the cross pipe carries no flow (Hazen–Williams).',
    model: bridge,
  },
  {
    id: 'two-reservoirs',
    label: 'Two reservoirs',
    description:
      'A junction between two reservoirs; lowering the first by 15 m reverses the flow (Hazen–Williams).',
    model: twoReservoirs,
  },
] as const;
