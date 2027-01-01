/**
 * Beam's manifest (contract v2): what the engine observes, the ledger it keeps, where its claims
 * were verified, what a step costs, and the sources behind it. Plain data, with no functions, so
 * it serialises to JSON: the gallery renders it and hosts read it.
 */

import type { EngineManifest } from '@simengr/kernel';

const ENERGY = { m: 2, kg: 1, s: -2 } as const;
const LENGTH = { dimension: { m: 1 }, unit: 'm' } as const;
const MOMENT = { dimension: ENERGY, unit: 'N·m' } as const;
const SPEED = { dimension: { m: 1, s: -1 }, unit: 'm/s' } as const;

export const MANIFEST: EngineManifest = {
  id: 'beam',
  version: '0.1.1',
  contract: '2',
  model:
    'A uniform Euler–Bernoulli beam: cubic Hermite finite elements, average-acceleration Newmark in time, with static deflections, moments, shears and reactions, natural frequencies and mode shapes',
  observables: [
    {
      key: 'deflection',
      kind: 'instant',
      ...LENGTH,
      label: 'Deflection at the point load',
      description: 'Where the point load acts, positive the way a positive load pushes.',
    },
    {
      key: 'staticDeflection',
      kind: 'instant',
      ...LENGTH,
      label: 'Static deflection at the point load',
      description: 'Where that point would come to rest under the loads in effect.',
    },
    {
      key: 'maxDeflection',
      kind: 'instant',
      ...LENGTH,
      label: 'Largest deflection',
      description: 'The largest deflection at any node, in size.',
    },
    {
      key: 'velocity',
      kind: 'instant',
      ...SPEED,
      label: 'Velocity at the point load',
    },
    { key: 't', kind: 'instant', quantity: 't', label: 'Time' },
    {
      key: 'omega1',
      kind: 'instant',
      quantity: 'omega',
      label: 'First natural frequency',
      description:
        'Of the undamped finite element model, as an angular frequency. The first six are in the result `frequencies`.',
    },
    {
      key: 'E',
      kind: 'instant',
      quantity: 'E',
      se: true,
      label: 'Mechanical energy',
      description: 'Kinetic energy plus the strain energy of bending.',
    },
    { key: 'kinetic', kind: 'instant', dimension: ENERGY, unit: 'J', label: 'Kinetic energy' },
    { key: 'strain', kind: 'instant', dimension: ENERGY, unit: 'J', label: 'Strain energy' },
    { key: 'E0', kind: 'instant', dimension: ENERGY, unit: 'J', label: 'Energy at the start' },
    {
      key: 'pointWork',
      kind: 'cumulative',
      dimension: ENERGY,
      unit: 'J',
      label: 'Work done by the point load',
      description: 'The load times the movement of the point it acts on, summed over the steps.',
    },
    {
      key: 'uniformWork',
      kind: 'cumulative',
      dimension: ENERGY,
      unit: 'J',
      label: 'Work done by the uniform load',
      description: 'The load times the area the beam sweeps, summed over the steps.',
    },
    {
      key: 'dissipated',
      kind: 'cumulative',
      dimension: ENERGY,
      unit: 'J',
      label: 'Energy dissipated',
      description: 'By the damping since the start.',
    },
    {
      key: 'turnover',
      kind: 'cumulative',
      dimension: ENERGY,
      unit: 'J',
      label: 'Energy turned over',
      description:
        'The energy at the start plus the size of every transfer since: the scale of the ledger’s rounding.',
    },
    {
      key: 'balance',
      kind: 'instant',
      dimension: ENERGY,
      unit: 'J',
      label: 'Energy ledger residual',
      description: 'E − E0 − pointWork − uniformWork + dissipated: zero up to rounding.',
    },
  ],
  results: [
    {
      key: 'positions',
      ...LENGTH,
      label: 'Node position',
      description: 'From the left end; elements + 1 nodes, equally spaced.',
    },
    { key: 'deflections', ...LENGTH, label: 'Deflection', description: 'At each node.' },
    {
      key: 'slopes',
      dimension: {},
      label: 'Slope',
      description: 'dw/dx at each node: a small angle, in radians.',
    },
    { key: 'velocities', ...SPEED, label: 'Velocity', description: 'At each node.' },
    {
      key: 'staticDeflections',
      ...LENGTH,
      label: 'Static deflection',
      description: 'At each node, under the loads in effect.',
    },
    {
      key: 'staticMoments',
      ...MOMENT,
      label: 'Static bending moment',
      description:
        'At both ends of each element, in static equilibrium under the loads in effect, not as the beam moves: element e (from 0) has its left end at 2e and its right end at 2e + 1. Positive the way a positive load bends a supported span: M = −EI w″.',
    },
    {
      key: 'staticShears',
      quantity: 'F',
      label: 'Static shear force',
      description:
        'At both ends of each element, in the order of `staticMoments`. The force the beam on the right of a cut puts on the beam on its left, positive the way positive loads are: V = dM/dx. A point load at a node shows as a jump between two elements.',
    },
    {
      key: 'staticMomentsAtLoad',
      ...MOMENT,
      label: 'Static bending moment at the point load',
      description: 'Just left and just right of it. The two agree, up to rounding.',
    },
    {
      key: 'staticShearsAtLoad',
      quantity: 'F',
      label: 'Static shear force at the point load',
      description:
        'Just left and just right of it: the shear falls by the load. With the load at an end of the beam there is no beam on the outer side, and the outer value is the support’s: its reaction at the left end, minus its reaction at the right.',
    },
    {
      key: 'staticReactions',
      quantity: 'F',
      label: 'Static support reaction',
      description:
        'The force of the support at the left end, then at the right end, on the beam, positive against positive loads, a load on the support included. 0 at a free end. For the beam at rest: not the force a moving beam puts on its supports, so not one to couple another model with.',
    },
    {
      key: 'staticReactionCouples',
      ...MOMENT,
      label: 'Static support couple',
      description:
        'The couple of the support at the left end, then at the right end, on the beam, positive against a positive slope. 0 where the support lets the beam turn. For the beam at rest, as the reactions are.',
    },
    {
      key: 'staticMomentExtremes',
      ...MOMENT,
      label: 'Extreme static bending moments',
      description:
        'The least, then the greatest, anywhere along the beam, signs counted: the larger in size is the one that governs bending stress.',
    },
    {
      key: 'staticMomentExtremePositions',
      ...LENGTH,
      label: 'Where the static bending moment is extreme',
      description:
        'From the left end, for the least, then the greatest. The leftmost of the element ends, the point load and the interior peaks that tie with the extreme to within 10⁻⁹ of the largest in size, so it can change with the mesh.',
    },
    {
      key: 'staticShearExtremes',
      quantity: 'F',
      label: 'Extreme static shear forces',
      description:
        'The least, then the greatest, inside the beam, signs counted. The jump at a load on an end of the beam is the support’s and is left out.',
    },
    {
      key: 'staticShearExtremePositions',
      ...LENGTH,
      label: 'Where the static shear force is extreme',
      description:
        'From the left end, for the least, then the greatest; the leftmost of the element ends and the point load that tie, as for the moment.',
    },
    {
      key: 'frequencies',
      quantity: 'omega',
      label: 'Natural frequency',
      description: 'The lowest six, undamped, in increasing order, as angular frequencies.',
    },
    {
      key: 'modeShapes',
      dimension: {},
      label: 'Mode shape',
      description:
        'The deflection at each node in each of the six modes, one mode after another: mode k (from 0) at node i is element k × (elements + 1) + i. The largest nodal deflection of a mode is 1 in size.',
    },
  ],
  inputs: [
    {
      key: 'pointLoad',
      quantity: 'F',
      min: -1000,
      max: 1000,
      default: 0,
      param: 'pointLoad',
      label: 'Point load',
      description:
        'A force across the beam at the param `loadPosition`, held through each step. Positive the way positive deflection points.',
    },
    {
      key: 'uniformLoad',
      quantity: 'qload',
      min: -1000,
      max: 1000,
      default: 0,
      param: 'uniformLoad',
      label: 'Uniform load',
      description: 'A force per unit length over the whole beam, held through each step.',
    },
  ],
  ledgers: [
    {
      id: 'energy',
      equation: 'E − E₀ = pointWork + uniformWork − dissipated',
      residual: 'balance',
      flows: ['pointWork', 'uniformWork', 'dissipated'],
      tolerance: { class: 'rounding', bound: 1e-11, scale: 'turnover' },
    },
  ],
  snapshot: {
    type: 'float32',
    header: [
      { key: 't', quantity: 't' },
      { key: 'nodes', dimension: {}, description: 'Number of nodes: elements + 1.' },
      { key: 'pointLoad', quantity: 'F' },
      { key: 'uniformLoad', quantity: 'qload' },
      { key: 'deflection', ...LENGTH, description: 'At the point load.' },
      { key: 'staticDeflection', ...LENGTH, description: 'At the point load.' },
    ],
    arrays: [
      {
        key: 'frequencies',
        count: 6,
        description: 'The lowest six natural frequencies, rad/s.',
      },
      {
        key: 'beam',
        count: ['nodes'],
        fields: [
          'position',
          'deflection',
          'velocity',
          'staticDeflection',
          'mode1',
          'mode2',
          'mode3',
          'mode4',
          'mode5',
          'mode6',
        ],
        description:
          'Each node’s position (m), deflection (m), velocity (m/s), static deflection (m) and deflection in the first six modes, each mode’s largest being 1.',
      },
    ],
  },
  envelope: {
    params: { stepsPerPeriod: { min: 200, max: 10_000 } },
    notes: [
      'Static deflections, natural frequencies and mode shapes are checked against exact solutions for all three supports from 8 to 32 elements, and frequencies against ROSS for two steel shafts. EI, ρA and L only scale the results, which is checked across their ranges, so one beam stands for all with the same mesh, supports, load position, damping ratio and steps a period.',
      'Between nodes the static reading misses the exact value by at most |P|ℓ³/(192 EI) + |q|ℓ⁴/(384 EI), with ℓ the element length. That bound is not for the moving deflection.',
      'Static moments, shears, reactions and extremes are checked against closed forms for all three supports from 8 to 32 elements, and equilibrium over random beams and loads. They are the forces in static equilibrium under the loads in effect, not those of the motion, which the engine does not report: label a diagram of them so, and do not couple another model through `staticReactions`. A beam just let go has static forces of zero while it is still bent and about to swing.',
      'The motion is checked mode by mode at the default step for each support, against the exact series for a sudden load at midspan on simple supports (no damping; 200 to 10,000 steps a period), and against Project Chrono at the three presets. Other settings are permitted but not checked point by point, and nothing is compared with measurements of a real beam.',
      '200 steps a period suits motion the first mode dominates. A mode of angular frequency ω turns by 2 atan(ωh/2) a step instead of ωh: 0.008 % slow for the first mode, 2.4 % for a cantilever’s third and 30 % for its sixth. For a higher mode k, raise stepsPerPeriod towards 200 ω_k/ω₁. After a sudden load with no damping, the velocity at the default settings is wrong by up to 19 % of its peak, the deflection by 1.6 % of its static value.',
      'Small deflections and slopes only: `diagnostics` reports `large-deflection` when the beam bends, or would rest, more than a tenth of its length from straight, and `large-slope` when |dw/dx| passes 0.15 anywhere along it. Both are advice, and no warning does not show that the model fits a real beam.',
      'Simple supports are a pin and a sliding roller, and fixed ends hold deflection and slope only: the stiffening of a beam whose ends cannot draw together is left out. It matters when the beam bends by an amount comparable to its thickness, which the engine is not told.',
      'The energy ledger is checked over random runs across every param’s and input’s whole range (2,000 steps), and was measured over 10⁶ steps at six settings.',
    ],
  },
  cost: {
    per: 'element',
    ns: [44, 81],
    machine:
      'Intel(R) Xeon(R) Processor @ 2.30GHz (4 logical CPUs), Linux 6.18.44-fc-v5705, Node v22.24.0',
    measured: '2026-12-24',
    notes:
      'The range covers two sets of measurements. init finds the modes: 0.2 ms with 8 elements, 0.8 ms with 16, 5 ms with 32. observe 0.32–0.66 µs, snapshot 3.6–4.3 µs, over the presets.',
  },
  references: [
    {
      key: 'rao-vibrations',
      locator: 'ch. 8 and 12',
      supports:
        'the lateral vibration of beams, its frequency equations and mode shapes, and the beam finite element',
    },
    {
      key: 'hibbeler-structural',
      locator: 'ch. 4 and the table of fixed-end moments',
      supports:
        'the signs of the shear force and bending moment, dV/dx = −q and dM/dx = V, and the end couples of a beam with fixed ends',
    },
    {
      key: 'newmark-1959',
      locator: 'the paper as a whole',
      supports: 'the time integration, with γ = 1/2 and β = 1/4 (average acceleration)',
    },
    {
      key: 'tasora-chrono',
      locator: 'the paper as a whole',
      supports: 'Project Chrono, whose traces the `pychrono` claim compares against',
    },
    {
      key: 'timbo-ross',
      locator: 'the paper as a whole',
      supports: 'ROSS, whose beam matrices the `ross` claim compares against',
    },
  ],
  presets: [
    {
      id: 'released-cantilever',
      label: 'Released cantilever',
      description:
        'A steel strip (1 m × 50 mm × 10 mm) held at one end, bent by 20 N at its tip and let go: it rings at 8.4 Hz and dies away. The damping is illustrative.',
      params: { preload: 20 },
    },
    {
      id: 'sudden-load',
      label: 'Sudden load at midspan',
      description:
        'The same strip on two simple supports, with 100 N put on its middle at once: it swings to nearly twice the static deflection, then settles on it. The damping is illustrative.',
      params: { supports: 1, loadPosition: 0.5, pointLoad: 100, dampingRatio: 0.02 },
    },
    {
      id: 'uniform-load-fixed-ends',
      label: 'Uniform load, fixed ends',
      description:
        'Held at both ends under 500 N/m, heavily damped for illustration, so that it comes to rest within about ten swings.',
      params: { supports: 2, loadPosition: 0.5, uniformLoad: 500, dampingRatio: 0.1 },
    },
  ],
};
