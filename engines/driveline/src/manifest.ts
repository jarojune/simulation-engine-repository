/**
 * Driveline's manifest (contract v2): what the engine observes, the ledgers it keeps, where
 * its claims were verified, what a step costs, and the sources behind it. Plain data, with no
 * functions, so it serialises to JSON: the gallery renders it and hosts read it.
 */

import type { EngineManifest } from '@simengr/kernel';

const ENERGY = { m: 2, kg: 1, s: -2 } as const;
const MOMENTUM = { m: 2, kg: 1, s: -1 } as const;
/** Scene numbers, as `SCENE` in driveline.ts (plain data here, so no import). */
const WITH_THIRD = [1, 4];
const WITH_SPRING = [0, 1, 4];
const WITH_CLUTCH = [3, 4];

export const MANIFEST: EngineManifest = {
  id: 'driveline',
  version: '0.1.0',
  contract: '2',
  model:
    'Shafts with inertia joined by torsion spring-dampers, rigid gears and a friction clutch, J ω′ = Σ T, integrated with the implicit midpoint rule',
  observables: [
    { key: 't', kind: 'instant', quantity: 't', label: 'Time' },
    {
      key: 'omega1',
      kind: 'instant',
      quantity: 'angvel',
      label: 'Speed of shaft 1',
      description: 'The motor, or the engine in the engine line.',
    },
    {
      key: 'omega2',
      kind: 'instant',
      quantity: 'angvel',
      label: 'Speed of shaft 2',
      description: 'In the engine line, the gearbox input (the clutch’s driven side).',
    },
    {
      key: 'omega3',
      kind: 'instant',
      quantity: 'angvel',
      label: 'Speed of shaft 3',
      description: 'In the engine line, the wheel.',
      relevantWhen: { key: 'scene', values: WITH_THIRD },
    },
    {
      key: 'twist1',
      kind: 'instant',
      quantity: 'theta',
      label: 'Twist of spring 1',
      description: 'The angle its first end leads its second by.',
      relevantWhen: { key: 'scene', values: WITH_SPRING },
    },
    {
      key: 'twist2',
      kind: 'instant',
      quantity: 'theta',
      label: 'Twist of spring 2',
      relevantWhen: { key: 'scene', values: [1] },
    },
    {
      key: 'clutchSlip',
      kind: 'instant',
      quantity: 'angvel',
      label: 'Clutch slip',
      description: 'The speed of the clutch’s driving side less its driven side’s.',
      relevantWhen: { key: 'scene', values: WITH_CLUTCH },
    },
    {
      key: 'clutchTorque',
      kind: 'instant',
      quantity: 'torque',
      label: 'Clutch torque',
      description:
        'The torque the clutch passed to its driven side over the last step: the capacity while it slips, less while it is locked.',
      relevantWhen: { key: 'scene', values: WITH_CLUTCH },
    },
    {
      key: 'locked',
      kind: 'instant',
      dimension: {},
      label: 'Clutch locked',
      description: '1 when the clutch ended the last step locked, 0 while it slips.',
      relevantWhen: { key: 'scene', values: WITH_CLUTCH },
    },
    {
      key: 'E',
      kind: 'instant',
      quantity: 'E',
      se: true,
      label: 'Mechanical energy',
      description: 'Kinetic energy of the shafts and the energy stored in the springs.',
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
      description: 'The drive torque times shaft 1’s mean speed over each step, times the step.',
    },
    {
      key: 'loadWork',
      kind: 'cumulative',
      dimension: ENERGY,
      unit: 'J',
      label: 'Work done by the load',
      description:
        'Negative while the load holds the last shaft back; positive while a positive load turns it backwards, as a hill does.',
    },
    {
      key: 'damperLoss',
      kind: 'cumulative',
      dimension: ENERGY,
      unit: 'J',
      label: 'Energy lost in the dampers',
      description: 'c ω̄_rel² Δt summed over the springs and the steps.',
    },
    {
      key: 'clutchLoss',
      kind: 'cumulative',
      dimension: ENERGY,
      unit: 'J',
      label: 'Energy lost in the clutch',
      description:
        'The clutch’s torque times its mean slip over each step (each part of a step split where the slip reaches zero), times the step; it never falls, beyond rounding.',
    },
    {
      key: 'turnover',
      kind: 'cumulative',
      dimension: ENERGY,
      unit: 'J',
      label: 'Energy turned over',
      description:
        'The energy at the start plus the size of every transfer since: the scale of the energy ledger’s rounding.',
    },
    {
      key: 'balance',
      kind: 'instant',
      dimension: ENERGY,
      unit: 'J',
      label: 'Energy ledger residual',
      description: 'E − E0 − driveWork − loadWork + damperLoss + clutchLoss: zero up to rounding.',
    },
    {
      key: 'momentum',
      kind: 'instant',
      dimension: MOMENTUM,
      unit: 'N·m·s',
      label: 'Angular momentum',
      description:
        'Σ w J ω, referred to shaft 1: each shaft’s weighted by its speed ratio to shaft 1 through the gears (w = 1 without gears).',
    },
    {
      key: 'momentum0',
      kind: 'instant',
      dimension: MOMENTUM,
      unit: 'N·m·s',
      label: 'Angular momentum at the start',
    },
    {
      key: 'driveImpulse',
      kind: 'cumulative',
      dimension: MOMENTUM,
      unit: 'N·m·s',
      label: 'Impulse of the drive torque',
    },
    {
      key: 'loadImpulse',
      kind: 'cumulative',
      dimension: MOMENTUM,
      unit: 'N·m·s',
      label: 'Impulse of the load torque',
      description: 'Referred to shaft 1 through the gears.',
    },
    {
      key: 'momentumTurnover',
      kind: 'cumulative',
      dimension: MOMENTUM,
      unit: 'N·m·s',
      label: 'Angular momentum turned over',
      description:
        'Σ |w J ω| at the start plus every change of a shaft’s weighted momentum since: the scale of the momentum ledger’s rounding.',
    },
    {
      key: 'momentumBalance',
      kind: 'instant',
      dimension: MOMENTUM,
      unit: 'N·m·s',
      label: 'Angular momentum ledger residual',
      description: 'momentum − momentum0 − driveImpulse − loadImpulse: zero up to rounding.',
    },
  ],
  inputs: [
    {
      key: 'driveTorque',
      quantity: 'torque',
      min: -1000,
      max: 1000,
      default: 0,
      param: 'driveTorque',
      label: 'Drive torque',
      description: 'The torque on shaft 1, the throttle; held through each step.',
    },
    {
      key: 'loadTorque',
      quantity: 'torque',
      min: -5000,
      max: 5000,
      default: 0,
      param: 'loadTorque',
      label: 'Load torque',
      description:
        'The torque against the last shaft’s positive sense, whichever way it turns (a hill, not rolling resistance), the road load; held through each step. A load that opposes the motion is the host’s to set between steps.',
    },
    {
      key: 'clutch',
      quantity: 'ratio',
      min: 0,
      max: 1,
      default: 1,
      param: 'clutch',
      label: 'Clutch engagement',
      description:
        'The fraction of its capacity the clutch can transmit, the clutch pedal: 0 open, 1 fully engaged.',
    },
  ],
  ledgers: [
    {
      id: 'energy',
      equation: 'E − E₀ = driveWork + loadWork − damperLoss − clutchLoss',
      residual: 'balance',
      flows: ['driveWork', 'loadWork', 'damperLoss', 'clutchLoss'],
      tolerance: { class: 'rounding', bound: 2e-9, scale: 'turnover' },
      note: 'The residual grows with the number of steps, by up to 16 × 2⁻⁵³ of the turnover a step, so the bound holds for runs of up to 10⁶ steps.',
    },
    {
      id: 'angular-momentum',
      equation: 'momentum − momentum₀ = driveImpulse + loadImpulse',
      residual: 'momentumBalance',
      flows: ['driveImpulse', 'loadImpulse'],
      tolerance: { class: 'rounding', bound: 2e-9, scale: 'momentumTurnover' },
      note: 'Springs, dampers, gears and the clutch exchange momentum in equal and opposite amounts, referred to shaft 1, so only the drive and the load change it. The residual grows with the number of steps, by up to 16 × 2⁻⁵³ of the turnover a step.',
    },
  ],
  snapshot: {
    type: 'float32',
    header: [
      { key: 't', quantity: 't' },
      { key: 'angle1', quantity: 'theta', description: 'Angle shaft 1 has turned, in [0, 2π).' },
      { key: 'angle2', quantity: 'theta', description: 'Angle shaft 2 has turned, in [0, 2π).' },
      {
        key: 'angle3',
        quantity: 'theta',
        description: 'Angle shaft 3 has turned, in [0, 2π); 0 in a scene without one.',
      },
      { key: 'omega1', quantity: 'angvel' },
      { key: 'omega2', quantity: 'angvel' },
      {
        key: 'omega3',
        quantity: 'angvel',
        description: '0 in a scene without a third shaft.',
      },
    ],
  },
  envelope: {
    params: { stepsPerPeriod: { min: 200, max: 10_000 } },
    notes: [
      'Permitted: every param within its range; the engine runs and stays finite at all of them, and diagnostics reports out-of-envelope below 200 steps a period. Conservation-verified: both ledgers close to rounding, and the clutch never makes negative heat, over random runs across every param’s and input’s whole range in every scene (inputs changed every 1 to 2,000 steps, steps per period drawn from 20 to 10,000) and over 10⁶ steps at three corners. These sample the ranges; they are not exhaustive. Accuracy-verified: only the cases below.',
      'Natural frequencies are checked against the analytic ones for the two-inertia rig (1 and 2 kg·m², 1,000 N·m/rad), both modes of the three-inertia rig (1, 0.5 and 2 kg·m²; 1,000 and 2,000 N·m/rad) and the locked engine line of the vehicle-launch preset, undamped, at 1,000 steps a period, and the first and last also at the default 200; the damped twist of the two-inertia rig against the exact free decay at ζ = 0.05, 1 and 2.5 (and ζ = 0.05 at 200 steps a period); second order at 100 to 800 steps a period on a damped driven three-inertia rig and the engine line locked and slipping.',
      'The gear pair is checked at ratios 0.25, 2.5, 4 and 14, turning both ways and with no acceleration; clutch lock-up at three sets of inertias, torques and capacities, turning both ways; the clutch’s events (lock-up, breakaway at 1.001 of its capacity, holding at 0.999, slip reversing, open) exactly, at steps of 10⁻³ and 10⁻⁴ s; agreement with Project Chrono at the five presets at 2,000 steps a period (longest step 10⁻⁴ s) and at the defaults (200, 10⁻³ s), including the clutch’s slip, torque, heat and lock-up time. Other params are not checked point by point.',
      'The timestep bound is checked against the exact fastest frequency and damping rate at all 768 corners of the inertia, stiffness, damping and ratio ranges, with the clutch open and locked; it is never below them and at most twice them. It bounds stability and the steps per period of the fastest mode, not the accuracy of a run, which the cases above check.',
    ],
  },
  cost: {
    per: 'step',
    ns: [51, 260],
    machine:
      'Intel(R) Xeon(R) Processor @ 2.10GHz (4 logical CPUs), Linux 6.18.44-fc-v3140, Node v22.23.5',
    measured: '2026-12-20',
    notes:
      'A Cholesky solve of one to three rigid groups a step, and a second solve where the scene has a clutch; a step in which the clutch locks, or its slip reverses, bisects the crossing (about 50 more solves). observe 0.086–0.25 µs over the presets. Three runs on this machine gave 213–240 ns for vehicle-launch, the same as the method before the split (240 ns).',
  },
  references: [
    {
      key: 'hairer-norsett-wanner',
      locator: 'ch. II.7',
      supports: 'the implicit midpoint rule, the one-stage Gauss method, and its order',
    },
    {
      key: 'rao-vibrations',
      locator: 'ch. 5 and 6',
      supports:
        'the natural frequencies of two- and three-inertia torsional systems, and the reduction of a geared system to one shaft',
    },
    {
      key: 'stewart-trinkle',
      locator: 'the paper as a whole',
      supports:
        'velocity-level time-stepping with Coulomb friction: the clutch’s torque chosen each step to lock its sides, or held at its capacity',
    },
    {
      key: 'tasora-chrono',
      locator: 'the paper as a whole',
      supports:
        'Project Chrono, whose shaft elements the independent-routes claim compares against',
    },
  ],
  presets: [
    {
      id: 'torsional-rig',
      label: 'Torsional rig',
      description:
        'Two shafts on a lightly damped spring, released from a twist: they ring at √(k (J₁ + J₂) / (J₁ J₂)).',
      params: { scene: 0, J1: 1, J2: 2, k1: 1000, c1: 0.5, twist0: 0.05 },
    },
    {
      id: 'three-inertia-rig',
      label: 'Three-inertia rig, driven',
      description:
        'Three shafts on two springs, spun up from rest by a constant torque on the first: both modes ring on top of the rise.',
      params: {
        scene: 1,
        J1: 1,
        J2: 0.5,
        J3: 2,
        k1: 1000,
        c1: 0.5,
        k2: 2000,
        c2: 0.5,
        twist0: 0,
        driveTorque: 20,
      },
    },
    {
      id: 'gear-pair',
      label: 'Gear pair',
      description:
        'A constant torque through a 4 : 1 gear: shaft 1 speeds up at T / (J₁ + J₂ / n²), shaft 2 at a quarter of that.',
      params: { scene: 2, J1: 0.5, J2: 2, gearRatio: 4, driveTorque: 10 },
    },
    {
      id: 'clutch-lockup',
      label: 'Clutch lock-up',
      description:
        'A spinning shaft clutched to one at rest: the clutch slips at its capacity, then locks when the speeds meet.',
      params: {
        scene: 3,
        J1: 0.25,
        J2: 1,
        clutchCapacity: 100,
        clutch: 1,
        driveTorque: 20,
        omega0: 200,
      },
    },
    {
      id: 'vehicle-launch',
      label: 'Vehicle launch',
      description:
        'An idling engine clutched in first gear to a car at rest: the clutch slips, locks, and the driveshaft winds up and shuffles.',
      params: {
        scene: 4,
        J1: 0.2,
        J2: 0.02,
        J3: 135,
        gearRatio: 14,
        k1: 10_000,
        c1: 100,
        twist0: 0,
        clutchCapacity: 300,
        clutch: 0.7,
        driveTorque: 150,
        loadTorque: 100,
        omega0: 100,
      },
    },
  ],
};
