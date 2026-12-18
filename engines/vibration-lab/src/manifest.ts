/**
 * Vibration Lab's manifest (contract v2): what the engine observes, the ledger it keeps, where
 * its claims were verified, what a step costs, and the sources behind it. Plain data, with no
 * functions, so it serialises to JSON: the gallery renders it and hosts read it.
 */

import type { EngineManifest } from '@simengr/kernel';

const ENERGY = { m: 2, kg: 1, s: -2 } as const;

export const MANIFEST: EngineManifest = {
  id: 'vibration-lab',
  version: '0.1.0',
  contract: '2',
  model:
    'A driven mass–spring–damper, m x″ + c x′ + k x = F₀ sin Ωt + u, integrated with the implicit midpoint rule',
  observables: [
    { key: 't', kind: 'instant', quantity: 't', label: 'Time' },
    {
      key: 'x',
      kind: 'instant',
      dimension: { m: 1 },
      unit: 'm',
      label: 'Displacement',
      description: 'From the spring’s rest position.',
    },
    {
      key: 'velocity',
      kind: 'instant',
      dimension: { m: 1, s: -1 },
      unit: 'm/s',
      label: 'Velocity',
    },
    {
      key: 'driveForce',
      kind: 'instant',
      dimension: { kg: 1, m: 1, s: -2 },
      unit: 'N',
      label: 'Drive force',
      description: 'The sinusoidal drive, F₀ sin Ωt, at the current time.',
    },
    {
      key: 'E',
      kind: 'instant',
      quantity: 'E',
      se: true,
      label: 'Mechanical energy',
      description: 'Kinetic and spring energy, ½ m v² + ½ k x².',
    },
    {
      key: 'E0',
      kind: 'instant',
      dimension: ENERGY,
      unit: 'J',
      label: 'Energy at the start',
    },
    {
      key: 'driveWork',
      kind: 'cumulative',
      dimension: ENERGY,
      unit: 'J',
      label: 'Work done by the drive',
      description: 'The drive force at each step’s midpoint times the step’s displacement, summed.',
    },
    {
      key: 'inputWork',
      kind: 'cumulative',
      dimension: ENERGY,
      unit: 'J',
      label: 'Work done by the input force',
      description: 'The live input force times each step’s displacement, summed.',
    },
    {
      key: 'dissipated',
      kind: 'cumulative',
      dimension: ENERGY,
      unit: 'J',
      label: 'Energy dissipated',
      description: 'Work done against the damper since the start, c v̄² Δt summed over the steps.',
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
      description: 'E − E0 − driveWork − inputWork + dissipated: zero up to rounding.',
    },
    {
      key: 'omega0',
      kind: 'instant',
      quantity: 'omega',
      label: 'Natural angular frequency',
      description: 'Of the undamped motion, √(k/m).',
    },
    {
      key: 'dampingRatio',
      kind: 'instant',
      quantity: 'ratio',
      label: 'Damping ratio',
      description: 'c / (2 √(k m)): below 1 underdamped, 1 critical, above 1 overdamped.',
    },
  ],
  inputs: [
    {
      key: 'force',
      quantity: 'F',
      min: -10,
      max: 10,
      default: 0,
      label: 'Applied force',
      description:
        'A force a host sets between steps, held through each step, on top of the drive.',
    },
  ],
  ledgers: [
    {
      id: 'energy',
      equation: 'E − E₀ = driveWork + inputWork − dissipated',
      residual: 'balance',
      flows: ['driveWork', 'inputWork', 'dissipated'],
      tolerance: { class: 'rounding', bound: 2e-9, scale: 'turnover' },
      note: 'The residual grows with the number of steps, by up to 16 × 2⁻⁵³ of the turnover a step, so the bound holds for runs of up to 10⁶ steps.',
    },
  ],
  snapshot: {
    type: 'float32',
    header: [
      { key: 't', quantity: 't' },
      { key: 'x', dimension: { m: 1 }, unit: 'm', description: 'Displacement.' },
      { key: 'velocity', dimension: { m: 1, s: -1 }, unit: 'm/s' },
      {
        key: 'driveForce',
        dimension: { kg: 1, m: 1, s: -2 },
        unit: 'N',
        description: 'The drive force at the current time.',
      },
    ],
  },
  envelope: {
    params: { stepsPerPeriod: { min: 200, max: 10_000 } },
    notes: [
      'Verified at 200 steps a period or more, the default. Below that the engine runs, but its steady response near a sharp resonance detunes (the physics review, 2026-12-18: 48 % low in amplitude at 20 steps a period and ζ = 0.005).',
      'Free decay is checked against the exact solution at ζ = 0.05, 1 and 2.5 (m = 1 kg, k = 100 N/m, 1,000 steps a period); a step-held input force against the exact step response, displacement and velocity, at ζ = 0.05 (1,000 steps a period); the steady amplitude and phase at 0.3 to 3 × ω₀ for ζ = 0.05 (200 steps a period) and at resonance for ζ = 0.005 (200 steps a period); agreement with Project Chrono at the four presets, displacement and velocity (2,000 steps a period). Other params are not checked point by point.',
      'With the drive on, `diagnostics` reports `resonance-detuning` when the steady amplitude is off by more than 0.1 % or the phase by more than 0.02 rad at the params’ timestep, from the closed-form discrete response; and when an undamped drive sits at exact resonance, which has no bounded steady response.',
      'The energy ledger is checked over random runs across every param’s and input’s whole range (20,000 steps), and directly over 10⁶ steps at three corners: strong overdamping with small steps, a long lightly damped drive at resonance, and an undamped drive with a changing input force.',
    ],
  },
  cost: {
    per: 'step',
    ns: [27, 73],
    machine:
      'Intel(R) Xeon(R) Processor @ 2.10GHz (4 logical CPUs), Linux 6.18.44-fc-v2836, Node v22.23.5',
    measured: '2026-12-18',
    notes:
      'One sine a step for the drive, even at zero amplitude. observe 0.043–0.056 µs, snapshot 0.056–0.092 µs, over the presets.',
  },
  references: [
    {
      key: 'hairer-norsett-wanner',
      locator: 'ch. II.7',
      supports: 'the implicit midpoint rule, the one-stage Gauss method, and its order',
    },
    {
      key: 'allen-tildesley',
      locator: 'ch. 3',
      supports: 'checking an integrator by the energy it conserves',
    },
    {
      key: 'rao-vibrations',
      locator: 'ch. 2 and 3',
      supports:
        'the free vibration of a damped single-degree-of-freedom system in its three regimes, and its steady response to a harmonic force',
    },
    {
      key: 'tasora-chrono',
      locator: 'the paper as a whole',
      supports: 'Project Chrono, whose traces the independent-routes claim compares against',
    },
  ],
  presets: [
    {
      id: 'free-decay',
      label: 'Free decay',
      description:
        'Underdamped (ζ = 0.05): rings down, the amplitude falling by e in about 3 periods.',
      params: { c: 1, driveAmplitude: 0, x0: 0.1, v0: 0 },
    },
    {
      id: 'critically-damped',
      label: 'Critically damped',
      description: 'ζ = 1: back to rest as fast as possible without overshooting.',
      params: { c: 20, driveAmplitude: 0, x0: 0.1, v0: 0 },
    },
    {
      id: 'overdamped',
      label: 'Overdamped',
      description: 'ζ = 2.5: creeps back to rest without a swing.',
      params: { c: 50, driveAmplitude: 0, x0: 0.1, v0: 0 },
    },
    {
      id: 'driven-resonance',
      label: 'Driven at resonance',
      description:
        'Started at rest and driven at the natural frequency: the amplitude builds to 1/(2ζ) = 10 times the static deflection.',
      params: { c: 1, driveAmplitude: 1, driveFrequency: 10, x0: 0, v0: 0 },
    },
  ],
};
