/**
 * The example shaft lines. Their numbers are made up, of a size such machines have; none
 * describes a real one. `reference/ross.json` holds ROSS's frequencies for each, so a change here
 * needs a new recording (reference/README.md).
 */

import type { ShaftLine } from './line.js';

export interface Example {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly model: ShaftLine;
}

export const EXAMPLES: readonly Example[] = [
  {
    id: 'motor-pump',
    label: 'Motor and pump',
    description: 'Two rotors on one flexible coupling. The pump has six vanes.',
    model: {
      inertias: [
        { id: 'motor', inertia: 0.8 },
        { id: 'pump', inertia: 0.25 },
      ],
      springs: [{ id: 'coupling', from: 'motor', to: 'pump', stiffness: 4e4 }],
      gears: [],
      orders: [
        { id: 'motor-1x', at: 'motor', order: 1, torque: 5 },
        { id: 'vanes-6x', at: 'pump', order: 6, torque: 3 },
      ],
    },
  },
  {
    id: 'engine-generator',
    label: 'Engine and generator',
    description:
      'A pulley, four cranks and a flywheel on a stiff crankshaft, joined to a generator by a soft coupling. The torque of one cylinder has half orders, as a four-stroke engine’s does.',
    model: {
      inertias: [
        { id: 'pulley', inertia: 0.05 },
        { id: 'crank-1', inertia: 0.04 },
        { id: 'crank-2', inertia: 0.04 },
        { id: 'crank-3', inertia: 0.04 },
        { id: 'crank-4', inertia: 0.04 },
        { id: 'flywheel', inertia: 1.2 },
        { id: 'generator', inertia: 3 },
      ],
      springs: [
        { id: 'nose', from: 'pulley', to: 'crank-1', stiffness: 4e5 },
        { id: 'throw-1', from: 'crank-1', to: 'crank-2', stiffness: 1e6 },
        { id: 'throw-2', from: 'crank-2', to: 'crank-3', stiffness: 1e6 },
        { id: 'throw-3', from: 'crank-3', to: 'crank-4', stiffness: 1e6 },
        { id: 'tail', from: 'crank-4', to: 'flywheel', stiffness: 1.5e6 },
        { id: 'coupling', from: 'flywheel', to: 'generator', stiffness: 2e4 },
      ],
      gears: [],
      orders: [
        { id: 'half', at: 'crank-1', order: 0.5, torque: 120 },
        { id: 'second', at: 'crank-1', order: 2, torque: 150 },
        { id: 'sixth', at: 'crank-1', order: 6, torque: 40 },
      ],
    },
  },
  {
    id: 'geared-compressor',
    label: 'Geared compressor',
    description:
      'A motor drives a compressor through a gear that turns it four times as fast, the other way.',
    model: {
      inertias: [
        { id: 'motor', inertia: 12 },
        { id: 'wheel', inertia: 3 },
        { id: 'pinion', inertia: 0.02 },
        { id: 'impeller', inertia: 0.35 },
      ],
      springs: [
        { id: 'low-speed-shaft', from: 'motor', to: 'wheel', stiffness: 9e5 },
        { id: 'high-speed-shaft', from: 'pinion', to: 'impeller', stiffness: 1.2e5 },
      ],
      gears: [{ id: 'mesh', from: 'wheel', to: 'pinion', ratio: -0.25 }],
      orders: [
        { id: 'motor-1x', at: 'motor', order: 1, torque: 40 },
        { id: 'impeller-1x', at: 'impeller', order: 1, torque: 5 },
      ],
    },
  },
  {
    id: 'ship-propeller',
    label: 'Ship’s propeller',
    description:
      'An engine turns a four-bladed propeller through two gears in a row, which slow it six times.',
    model: {
      inertias: [
        { id: 'engine', inertia: 30 },
        { id: 'pinion', inertia: 0.8 },
        { id: 'idler', inertia: 4 },
        { id: 'wheel', inertia: 45 },
        { id: 'propeller', inertia: 900 },
      ],
      springs: [
        { id: 'engine-coupling', from: 'engine', to: 'pinion', stiffness: 1.5e5 },
        { id: 'tail-shaft', from: 'wheel', to: 'propeller', stiffness: 6e6 },
      ],
      gears: [
        { id: 'first-mesh', from: 'pinion', to: 'idler', ratio: -2 },
        { id: 'second-mesh', from: 'idler', to: 'wheel', ratio: -3 },
      ],
      orders: [
        { id: 'firing-3x', at: 'engine', order: 3, torque: 600 },
        { id: 'blades-4x', at: 'propeller', order: 4, torque: 2500 },
      ],
    },
  },
];
