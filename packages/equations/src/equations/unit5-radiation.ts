/** Unit 5: Heat transfer and radiation. */

import { defineEquation } from './define';

export const stefanBoltzmann = defineEquation({
  id: 'stefan-boltzmann',
  name: 'Stefan–Boltzmann law',
  latex: 'j = \\sigma T^4',
  unit: 5,
  symbols: { j: 'j', T: 'T' },
  constants: ['sigma_SB'],
  solve: {
    j: ({ T }, { sigma_SB }) => sigma_SB * T ** 4,
    T: ({ j }, { sigma_SB }) => Math.pow(j / sigma_SB, 0.25),
  },
  validity: 'Ideal black body.',
  examples: [
    {
      given: { T: 5772 },
      expect: { j: 62_938_592.470_335_975 },
      note: "The Sun's surface (nominal effective temperature 5772 K, IAU 2015 Resolution B3)",
      source: 'Computed independently from the SI defining constants',
    },
  ],
});

export const wienDisplacement = defineEquation({
  id: 'wien-displacement',
  name: "Wien's displacement law",
  latex: '\\lambda_\\text{max} T = b',
  unit: 5,
  symbols: {
    lambda: { quantity: 'lambda', latex: '\\lambda_\\text{max}', name: 'Peak wavelength' },
    T: 'T',
  },
  constants: ['b_Wien'],
  solve: {
    lambda: ({ T }, { b_Wien }) => b_Wien / T,
    T: ({ lambda }, { b_Wien }) => b_Wien / lambda,
  },
  validity: 'Ideal black body; peak of the spectrum per unit wavelength.',
  examples: [
    {
      given: { T: 5772 },
      expect: { lambda: 5.020_394_932_753_244e-7 },
      rtol: 1e-9,
      note: 'The Sun peaks near 502 nm (green-blue)',
      source: 'Computed independently (bisection for x = 5(1 − e^{−x}))',
    },
  ],
});

/** Unit 5 equations in teaching order. */
export const UNIT5_EQUATIONS = [stefanBoltzmann, wienDisplacement] as const;
