/**
 * Unit 5: Heat transfer, radiation and diffusion.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { defineEquation, exact } from '@simengr/kernel';
import { brent } from '@simengr/kernel';

const MPMATH = 'Computed independently with mpmath (40 digits) from CODATA 2022 / SI values';

/** Peak of x⁵/(e^x − 1): x = 5(1 − e^{−x}). Planck's spectrum in wavelength peaks here. */
const PLANCK_PEAK_X = 4.965_114_231_744_276;

// --- Conduction -------------------------------------------------------------------------

export const fourierLaw = defineEquation({
  id: 'fourier-law',
  name: 'Fourier’s law (steady conduction through a slab)',
  latex: 'q = k\\, \\frac{\\Delta T}{L}',
  description:
    'Heat flux through a slab is proportional to the temperature drop across it and inversely proportional to its thickness. In general q = −k∇T: heat flows down the temperature gradient.',
  unit: 5,
  symbols: {
    q: 'qflux',
    k: 'kth',
    dT: { quantity: 'T', latex: '\\Delta T', name: 'Temperature drop across the slab' },
    L: { quantity: 'L', latex: 'L', name: 'Slab thickness' },
  },
  solve: {
    q: ({ k, dT, L }) => (k * dT) / L,
    k: ({ q, dT, L }) => (q * L) / dT,
    dT: ({ q, k, L }) => (q * L) / k,
    L: ({ q, k, dT }) => (k * dT) / q,
  },
  validity: 'Steady state, uniform conductivity, one-dimensional flow (a wide slab).',
  examples: [
    {
      given: { k: 0.8, dT: 20, L: 0.2 },
      expect: { q: 80 },
      note: 'A 20 cm brick wall with 20 K across it loses 80 W per square metre',
      source: 'Hand calculation',
    },
  ],
});

export const conductionResistance = defineEquation({
  id: 'conduction-resistance',
  name: 'Thermal resistance of a slab',
  latex: 'R = \\frac{L}{k A}',
  description:
    'A layer resists heat flow in proportion to its thickness and inversely to its conductivity and area. Layers in series add their resistances; side-by-side paths add conductances.',
  unit: 5,
  symbols: {
    R: 'Rth',
    L: { quantity: 'L', latex: 'L', name: 'Thickness' },
    k: 'kth',
    A: 'A',
  },
  solve: {
    R: ({ L, k, A }) => L / (k * A),
    L: ({ R, k, A }) => R * k * A,
    k: ({ R, L, A }) => L / (R * A),
    A: ({ R, L, k }) => L / (R * k),
  },
  validity: 'Steady one-dimensional conduction through a uniform layer.',
  derivedFrom: ['fourier-law'],
  examples: [
    {
      given: { L: 0.1, k: 0.04, A: 10 },
      expect: { R: 0.25 },
      note: '10 cm of mineral wool over 10 m² of wall',
      source: 'Hand calculation',
    },
  ],
});

export const resistanceHeatFlow = defineEquation({
  id: 'resistance-heat-flow',
  name: 'Heat flow through a thermal resistance',
  latex: '\\dot{Q} = \\frac{\\Delta T}{R}',
  description:
    'The thermal analogue of Ohm’s law: temperature difference plays the part of voltage, heat flow the part of current.',
  unit: 5,
  symbols: {
    Qdot: 'Qdot',
    dT: { quantity: 'T', latex: '\\Delta T', name: 'Temperature difference' },
    R: 'Rth',
  },
  solve: {
    Qdot: ({ dT, R }) => dT / R,
    dT: ({ Qdot, R }) => Qdot * R,
    R: ({ Qdot, dT }) => dT / Qdot,
  },
  validity: 'Steady state, temperature-independent resistances.',
  derivedFrom: ['fourier-law', 'conduction-resistance'],
  examples: [
    {
      given: { dT: 20, R: 0.25 },
      expect: { Qdot: 80 },
      note: 'The insulated wall above with 20 K across it',
      source: 'Hand calculation',
    },
  ],
});

export const thermalDiffusivity = defineEquation({
  id: 'thermal-diffusivity',
  name: 'Thermal diffusivity',
  latex: '\\alpha = \\frac{k}{\\rho c}',
  description:
    'The heat equation ∂T/∂t = α∇²T spreads temperature like a diffusing dye: a disturbance reaches a distance of about √(αt) in time t.',
  unit: 5,
  symbols: { alpha: 'alphaT', k: 'kth', rho: 'rho', c: 'cp' },
  solve: {
    alpha: ({ k, rho, c }) => k / (rho * c),
    k: ({ alpha, rho, c }) => alpha * rho * c,
    rho: ({ alpha, k, c }) => k / (alpha * c),
    c: ({ alpha, k, rho }) => k / (alpha * rho),
  },
  validity: 'Constant material properties.',
  derivedFrom: ['fourier-law'],
  examples: [
    {
      given: { k: 401, rho: 8960, c: 385 },
      expect: { alpha: 1.162_453_617_810_760_7e-4 },
      note: 'Copper: about 117 mm²/s',
      source: 'Hand calculation',
    },
  ],
});

// --- Convection and lumped cooling ----------------------------------------------------

export const biotNumber = defineEquation({
  id: 'biot-number',
  name: 'Biot number',
  latex: '\\mathrm{Bi} = \\frac{h L_c}{k}',
  description:
    'The ratio of the resistance to conduction inside a body to the resistance to convection at its surface. When Bi < 0.1 the inside stays nearly uniform and the lumped model applies.',
  unit: 5,
  symbols: {
    Bi: 'Bi',
    h: 'hconv',
    L: { quantity: 'L', latex: 'L_c', name: 'Characteristic length (volume ÷ surface area)' },
    k: 'kth',
  },
  solve: {
    Bi: ({ h, L, k }) => (h * L) / k,
    h: ({ Bi, L, k }) => (Bi * k) / L,
    L: ({ Bi, h, k }) => (Bi * k) / h,
    k: ({ Bi, h, L }) => (h * L) / Bi,
  },
  validity: 'Any body; the thresholds (Bi < 0.1 for lumped cooling) are rules of thumb.',
  examples: [
    {
      given: { h: 10, L: 0.01, k: 0.6 },
      expect: { Bi: 1 / 6 },
      note: 'Water in a cup (V/A ≈ 1 cm) in still air: borderline, stirring helps',
      source: 'Hand calculation',
    },
  ],
});

export const lumpedTimeConstant = defineEquation({
  id: 'lumped-time-constant',
  name: 'Time constant of lumped cooling',
  latex: '\\tau = \\frac{C}{h A}',
  description:
    'A body with heat capacity C cooling through a surface of area A with heat transfer coefficient h relaxes with this time constant.',
  unit: 5,
  symbols: {
    tau: { quantity: 't', latex: '\\tau', name: 'Time constant' },
    C: 'C',
    h: 'hconv',
    A: 'A',
  },
  solve: {
    tau: ({ C, h, A }) => C / (h * A),
    C: ({ tau, h, A }) => tau * h * A,
    h: ({ tau, C, A }) => C / (tau * A),
    A: ({ tau, C, h }) => C / (tau * h),
  },
  validity: 'Lumped body (Bi < 0.1), constant h.',
  examples: [
    {
      given: { C: 1255.8, h: 10, A: 0.03 },
      expect: { tau: 4186 },
      note: '300 g of coffee in still air: a time constant of about 70 minutes',
      source: 'Hand calculation',
    },
  ],
});

export const newtonCooling = defineEquation({
  id: 'newton-cooling',
  name: 'Newton’s law of cooling (solution)',
  latex: 'T = T_\\infty + (T_0 - T_\\infty)\\, e^{-t/\\tau}',
  description:
    'Solving C dT/dt = −hA(T − T∞): the temperature difference to the surroundings decays exponentially, falling to 37 % after one time constant.',
  unit: 5,
  symbols: {
    T: { quantity: 'T', latex: 'T', name: 'Temperature at time t' },
    Tinf: { quantity: 'T', latex: 'T_\\infty', name: 'Temperature of the surroundings' },
    T0: { quantity: 'T', latex: 'T_0', name: 'Initial temperature' },
    t: 't',
    tau: { quantity: 't', latex: '\\tau', name: 'Time constant' },
  },
  solve: {
    T: ({ Tinf, T0, t, tau }) => Tinf + (T0 - Tinf) * exact.exp(-t / tau),
    Tinf: ({ T, T0, t, tau }) => {
      const e = exact.exp(-t / tau);
      return (T - T0 * e) / (1 - e);
    },
    T0: ({ T, Tinf, t, tau }) => Tinf + (T - Tinf) * exact.exp(t / tau),
    t: ({ T, Tinf, T0, tau }) => tau * exact.log((T0 - Tinf) / (T - Tinf)),
    tau: ({ T, Tinf, T0, t }) => t / exact.log((T0 - Tinf) / (T - Tinf)),
  },
  validity: 'Lumped body (Bi < 0.1), constant h and surroundings temperature.',
  derivedFrom: ['lumped-time-constant'],
  examples: [
    {
      given: { T0: 363.15, Tinf: 293.15, t: 300, tau: 600 },
      expect: { T: 335.607_146_179_884_3 },
      note: 'Coffee at 90 °C in a 20 °C room after half a time constant: about 62 °C',
      source: MPMATH,
    },
  ],
  sample: (rng) => {
    const Tinf = rng.uniform(250, 400);
    const sign = rng.next() < 0.5 ? -1 : 1;
    const T0 = Math.max(10, Tinf + sign * rng.uniform(5, 200));
    const tau = exact.exp(rng.uniform(exact.log(10), exact.log(1e4)));
    return { Tinf, T0, tau, t: tau * rng.uniform(0.05, 3) };
  },
});

// --- Radiation ------------------------------------------------------------------------------

export const planckLaw = defineEquation({
  id: 'planck-law',
  name: 'Planck’s law (spectral exitance)',
  latex: 'M_\\lambda = \\frac{2 \\pi h c^2}{\\lambda^5\\, (e^{h c/(\\lambda k_B T)} - 1)}',
  description:
    'Power a black body radiates per unit area per unit wavelength. Planck derived it in 1900 by supposing that light of frequency ν is emitted in quanta of energy hν; it ended the ultraviolet catastrophe of the classical theory.',
  unit: 5,
  symbols: { M: 'Mlambda', lambda: 'lambda', T: 'T' },
  constants: ['h', 'c', 'k_B'],
  solve: {
    M: ({ lambda, T }, { h, c, k_B }) =>
      (2 * Math.PI * h * c * c) / exact.pow(lambda, 5) / exact.expm1((h * c) / (lambda * k_B * T)),
    T: ({ M, lambda }, { h, c, k_B }) =>
      (h * c) /
      (lambda * k_B * exact.log1p((2 * Math.PI * h * c * c) / (exact.pow(lambda, 5) * M))),
    // Each exitance below the peak occurs at two wavelengths; this is the short one, below
    // λ_max, where M rises steeply with λ. Solve for x = hc/(λk_BT) beyond the peak.
    lambda: ({ M, T }, { h, c, k_B }) => {
      const scale = (2 * Math.PI * exact.pow(k_B * T, 5)) / (exact.pow(h, 4) * exact.pow(c, 3));
      const lnY = exact.log(M / scale);
      const g = (x: number) => 5 * exact.log(x) - exact.log(exact.expm1(x)) - lnY;
      if (!(g(PLANCK_PEAK_X) >= 0) || !(g(700) < 0)) return NaN;
      const x = brent(g, PLANCK_PEAK_X, 700, { tol: 1e-14 }).root;
      return (h * c) / (x * k_B * T);
    },
  },
  validity:
    'Ideal black body in thermal equilibrium. Solving for λ returns the wavelength on the short side of the peak.',
  examples: [
    {
      given: { lambda: 500e-9, T: 5772 },
      expect: { M: 82_430_806_291_218.42 },
      note: 'The Sun at 500 nm: about 82 kW per m² per nanometre',
      source: MPMATH,
    },
    {
      given: { M: 82_430_806_291_218.42, T: 5772 },
      expect: { lambda: 500e-9 },
      rtol: 1e-9,
      note: 'Going back: the short-wavelength solution is 500 nm (λ_max ≈ 502 nm)',
      source: MPMATH,
    },
  ],
  sample: (rng) => {
    const T = exact.exp(rng.uniform(exact.log(200), exact.log(20000)));
    return { T, lambda: (2.897_771_955e-3 / T) * rng.uniform(0.15, 0.95) };
  },
});

export const stefanBoltzmann = defineEquation({
  id: 'stefan-boltzmann',
  name: 'Stefan–Boltzmann law',
  latex: 'j = \\sigma T^4',
  unit: 5,
  symbols: { j: 'j', T: 'T' },
  constants: ['sigma_SB'],
  solve: {
    j: ({ T }, { sigma_SB }) => sigma_SB * exact.pow(T, 4),
    T: ({ j }, { sigma_SB }) => exact.pow(j / sigma_SB, 0.25),
  },
  validity: 'Ideal black body.',
  derivedFrom: ['planck-law'],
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
  derivedFrom: ['planck-law'],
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

export const radiativeExchange = defineEquation({
  id: 'radiative-exchange',
  name: 'Radiative exchange with the surroundings',
  latex: '\\dot{Q} = \\varepsilon \\sigma A\\, (T^4 - T_\\text{sur}^4)',
  description:
    'Net power a small gray body radiates to large surroundings: it emits εσAT⁴ and absorbs εσAT_sur⁴. Unlike conduction, the flow grows with the fourth power of temperature.',
  unit: 5,
  symbols: {
    Qdot: { quantity: 'Qdot', name: 'Net radiated power' },
    eps: 'emis',
    A: 'A',
    T: { quantity: 'T', latex: 'T', name: 'Surface temperature' },
    Tsur: { quantity: 'T', latex: 'T_\\text{sur}', name: 'Temperature of the surroundings' },
  },
  constants: ['sigma_SB'],
  solve: {
    Qdot: ({ eps, A, T, Tsur }, { sigma_SB }) =>
      eps * sigma_SB * A * (exact.pow(T, 4) - exact.pow(Tsur, 4)),
    eps: ({ Qdot, A, T, Tsur }, { sigma_SB }) =>
      Qdot / (sigma_SB * A * (exact.pow(T, 4) - exact.pow(Tsur, 4))),
    A: ({ Qdot, eps, T, Tsur }, { sigma_SB }) =>
      Qdot / (eps * sigma_SB * (exact.pow(T, 4) - exact.pow(Tsur, 4))),
    T: ({ Qdot, eps, A, Tsur }, { sigma_SB }) =>
      exact.pow(Qdot / (eps * sigma_SB * A) + exact.pow(Tsur, 4), 0.25),
    Tsur: ({ Qdot, eps, A, T }, { sigma_SB }) =>
      exact.pow(exact.pow(T, 4) - Qdot / (eps * sigma_SB * A), 0.25),
  },
  validity:
    'A gray, diffuse body much smaller than its surroundings (or fully enclosed by them), with no absorbing medium between.',
  derivedFrom: ['stefan-boltzmann'],
  examples: [
    {
      given: { eps: 0.9, A: 1, T: 310, Tsur: 293 },
      expect: { Qdot: 95.185_359_087_445_09 },
      note: 'Bare skin at 37 °C in a 20 °C room loses about 95 W per square metre by radiation',
      source: MPMATH,
    },
  ],
  sample: (rng) => {
    const T = rng.uniform(250, 2000);
    return { T, Tsur: T * rng.uniform(0.2, 0.95) };
  },
});

// --- Diffusion and Brownian motion ---------------------------------------------------------

export const meanSquaredDisplacement = defineEquation({
  id: 'mean-squared-displacement',
  name: 'Mean squared displacement of diffusion',
  latex: '\\langle r^2 \\rangle = 2 d D t',
  description:
    'A diffusing particle wanders: its typical distance from the start grows like √t, not t. The mean squared displacement grows linearly in time, by 2D per unit time along each axis.',
  unit: 5,
  symbols: { r2: 'msd', d: 'ndim', D: 'Dcoef', t: 't' },
  solve: {
    r2: ({ d, D, t }) => 2 * d * D * t,
    d: ({ r2, D, t }) => r2 / (2 * D * t),
    D: ({ r2, d, t }) => r2 / (2 * d * t),
    t: ({ r2, d, D }) => r2 / (2 * d * D),
  },
  validity:
    'Times much longer than the velocity relaxation time m/ζ (before that, motion is ballistic and ⟨r²⟩ ∝ t²).',
  examples: [
    {
      given: { d: 2, D: 1e-12, t: 10 },
      expect: { r2: 4e-11 },
      note: 'A bead with D = 1 µm²/s, tracked in a microscope image for 10 s, wanders about 6 µm',
      source: 'Hand calculation',
    },
  ],
  sample: (rng) => ({ d: 1 + rng.int(3) }),
});

export const einsteinRelation = defineEquation({
  id: 'einstein-relation',
  name: 'Einstein relation',
  latex: 'D = \\frac{k_B T}{\\zeta}',
  description:
    'The same molecular kicks that make a particle wander also make it feel drag: fluctuation and dissipation are linked. Measuring D and ζ gives k_B, which is how Perrin counted atoms in 1908.',
  unit: 5,
  symbols: { D: 'Dcoef', T: 'T', zeta: 'zeta' },
  constants: ['k_B'],
  solve: {
    D: ({ T, zeta }, { k_B }) => (k_B * T) / zeta,
    T: ({ D, zeta }, { k_B }) => (D * zeta) / k_B,
    zeta: ({ D, T }, { k_B }) => (k_B * T) / D,
  },
  validity: 'A particle in thermal equilibrium with a fluid, with linear drag.',
  examples: [
    {
      given: { T: 300, zeta: 1e-8 },
      expect: { D: 4.141_947e-13 },
      note: 'A drag of 10 nN per m/s at room temperature',
      source: 'Hand calculation',
    },
  ],
});

export const stokesEinstein = defineEquation({
  id: 'stokes-einstein',
  name: 'Stokes–Einstein relation',
  latex: 'D = \\frac{k_B T}{6 \\pi \\eta r}',
  description:
    'Einstein’s relation with Stokes’s drag on a sphere, ζ = 6πηr: small particles in thin fluids diffuse fastest.',
  unit: 5,
  symbols: {
    D: 'Dcoef',
    T: 'T',
    eta: 'etaVisc',
    r: { quantity: 'L', latex: 'r', name: 'Particle radius' },
  },
  constants: ['k_B'],
  solve: {
    D: ({ T, eta, r }, { k_B }) => (k_B * T) / (6 * Math.PI * eta * r),
    T: ({ D, eta, r }, { k_B }) => (D * 6 * Math.PI * eta * r) / k_B,
    eta: ({ D, T, r }, { k_B }) => (k_B * T) / (6 * Math.PI * D * r),
    r: ({ D, T, eta }, { k_B }) => (k_B * T) / (6 * Math.PI * eta * D),
  },
  validity: 'A sphere much larger than the fluid molecules, at low Reynolds number.',
  derivedFrom: ['einstein-relation'],
  examples: [
    {
      given: { T: 298.15, eta: 0.89e-3, r: 0.5e-6 },
      expect: { D: 4.907_462_190_889_036e-13 },
      note: 'A 1 µm bead in water at 25 °C: D ≈ 0.49 µm²/s',
      source: MPMATH,
    },
  ],
});

/** Unit 5 equations in teaching order. */
export const UNIT5_EQUATIONS = [
  fourierLaw,
  conductionResistance,
  resistanceHeatFlow,
  thermalDiffusivity,
  biotNumber,
  lumpedTimeConstant,
  newtonCooling,
  planckLaw,
  stefanBoltzmann,
  wienDisplacement,
  radiativeExchange,
  meanSquaredDisplacement,
  einsteinRelation,
  stokesEinstein,
] as const;
