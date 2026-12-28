/**
 * Unit 3: Statistical mechanics. A system in contact with a heat bath at temperature T:
 * the Boltzmann distribution, the partition function, equipartition and its failure, the
 * two-state paramagnet and the Ising model.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { defineEquation, exact } from '@simengr/kernel';
import { invertMonotonic } from '@simengr/kernel';

const MPMATH = 'Computed independently with mpmath (40 digits) from CODATA 2022 / SI values';

/** x²eˣ/(eˣ − 1)²: the heat capacity of one quantum oscillator in units of k_B, x = θ/T. */
const einsteinC = (x: number) => {
  if (x > 700) return 0;
  const em1 = exact.expm1(x);
  return (x * x * exact.exp(x)) / (em1 * em1);
};
/** Invert einsteinC (decreasing in x) for x = θ/T. */
const einsteinX = (c: number) => invertMonotonic(einsteinC, c, 1e-8, 700);

/** x/(eˣ − 1): the mean oscillator energy in units of k_BT (decreasing in x). */
const planckG = (x: number) => x / exact.expm1(x);

export const boltzmannFactor = defineEquation({
  id: 'boltzmann-factor',
  name: 'Boltzmann factor',
  latex: '\\frac{p_2}{p_1} = e^{-\\Delta E/(k_B T)}',
  description:
    'In contact with a heat bath at temperature T, a state with energy ΔE more than another is less likely by the factor e^{−ΔE/k_BT}.',
  unit: 3,
  symbols: {
    r: {
      quantity: 'num',
      latex: '\\frac{p_2}{p_1}',
      name: 'Ratio of the probabilities of two single states',
    },
    dE: { quantity: 'E', latex: '\\Delta E', name: 'Energy of state 2 above state 1' },
    T: 'T',
  },
  constants: ['k_B'],
  solve: {
    r: ({ dE, T }, { k_B }) => exact.exp(-dE / (k_B * T)),
    dE: ({ r, T }, { k_B }) => -k_B * T * exact.log(r),
    T: ({ r, dE }, { k_B }) => -dE / (k_B * exact.log(r)),
  },
  validity: 'System in thermal equilibrium with a much larger reservoir at temperature T.',
  examples: [
    {
      given: { dE: 1.602_176_634e-20, T: 300 },
      expect: { r: 0.020_896_518_618_090_262 },
      note: 'A state 0.1 eV higher, at room temperature: about 1 in 48',
      source: MPMATH,
    },
  ],
  sample: (rng) => {
    const T = rng.uniform(1, 3000);
    return { T, dE: 1.380_649e-23 * T * rng.uniform(0.05, 20) };
  },
});

export const boltzmannProbability = defineEquation({
  id: 'boltzmann-probability',
  name: 'Boltzmann distribution',
  latex: 'p = \\frac{g\\, e^{-E/(k_B T)}}{Z}',
  description:
    'The probability that a system in contact with a heat bath is found in a level of energy E shared by g states. Z makes the probabilities add up to 1.',
  unit: 3,
  symbols: {
    p: { quantity: 'prob', name: 'Probability of the level' },
    g: 'g_deg',
    E: { quantity: 'E', name: 'Energy of the level' },
    T: 'T',
    Z: 'Z',
  },
  constants: ['k_B'],
  solve: {
    p: ({ g, E, T, Z }, { k_B }) => (g * exact.exp(-E / (k_B * T))) / Z,
    g: ({ p, E, T, Z }, { k_B }) => (p * Z) / exact.exp(-E / (k_B * T)),
    Z: ({ p, g, E, T }, { k_B }) => (g * exact.exp(-E / (k_B * T))) / p,
    E: ({ p, g, T, Z }, { k_B }) => -k_B * T * exact.log((p * Z) / g),
    T: ({ p, g, E, Z }, { k_B }) => -E / (k_B * exact.log((p * Z) / g)),
  },
  validity:
    'Thermal equilibrium with a reservoir at temperature T (canonical ensemble). Energies are measured from any fixed zero, the same one used in Z.',
  derivedFrom: ['boltzmann-factor'],
  examples: [
    {
      given: { g: 2, E: 2.870978885078724e-21, T: 300, Z: 4 },
      expect: { p: 0.25 },
      note: 'E = k_BT ln 2, so each of the two states has weight ½; with Z = 4 the level holds a quarter',
      source: 'Hand calculation: 2 × ½ / 4',
    },
  ],
  sample: (rng) => {
    const T = rng.uniform(1, 3000);
    const x = rng.uniform(0.01, 8);
    const g = 1 + rng.int(6);
    return { T, g, E: 1.380_649e-23 * T * x, Z: g * exact.exp(-x) * rng.uniform(1.1, 50) };
  },
});

export const barometricFormula = defineEquation({
  id: 'barometric-formula',
  name: 'Barometric formula',
  latex: 'P = P_0\\, e^{-m g h/(k_B T)}',
  description:
    'In an isothermal atmosphere a molecule at height h has extra energy mgh, so the density, and the pressure, fall by its Boltzmann factor.',
  unit: 3,
  symbols: {
    P: { quantity: 'P', name: 'Pressure at height h' },
    P0: { quantity: 'P', latex: 'P_0', name: 'Pressure at the bottom' },
    m: 'm',
    g: 'accel',
    h: { quantity: 'L', latex: 'h', name: 'Height' },
    T: 'T',
  },
  constants: ['k_B'],
  solve: {
    P: ({ P0, m, g, h, T }, { k_B }) => P0 * exact.exp((-m * g * h) / (k_B * T)),
    P0: ({ P, m, g, h, T }, { k_B }) => P * exact.exp((m * g * h) / (k_B * T)),
    h: ({ P, P0, m, g, T }, { k_B }) => ((k_B * T) / (m * g)) * exact.log(P0 / P),
    m: ({ P, P0, g, h, T }, { k_B }) => ((k_B * T) / (g * h)) * exact.log(P0 / P),
    g: ({ P, P0, m, h, T }, { k_B }) => ((k_B * T) / (m * h)) * exact.log(P0 / P),
    T: ({ P, P0, m, g, h }, { k_B }) => (m * g * h) / (k_B * exact.log(P0 / P)),
  },
  validity:
    'Ideal gas at one temperature throughout, in uniform gravity. The real atmosphere cools with height, so it is only a first approximation there.',
  derivedFrom: ['boltzmann-factor'],
  examples: [
    {
      given: { P0: 101_325, m: 4.651734515328353e-26, g: 9.806_65, h: 1000, T: 288.15 },
      expect: { P: 90347.86888963697 },
      note: 'Nitrogen 1 km up, if the air stayed at 15 °C',
      source: MPMATH,
    },
  ],
  sample: (rng) => {
    const T = rng.uniform(50, 1000);
    const m = exact.exp(rng.uniform(exact.log(1e-27), exact.log(1e-24)));
    const g = rng.uniform(1, 30);
    // Heights up to a few scale heights k_BT/mg.
    const h = ((1.380_649e-23 * T) / (m * g)) * rng.uniform(0.05, 5);
    return { T, m, g, h, P0: exact.exp(rng.uniform(exact.log(1e2), exact.log(1e7))) };
  },
});

export const twoLevelPartitionFunction = defineEquation({
  id: 'two-level-partition-function',
  name: 'Partition function of a two-level system',
  latex: 'Z = 1 + e^{-\\varepsilon/(k_B T)}',
  description:
    'Two states, at energy 0 and ε. When cold, Z ≈ 1: only the ground state counts. When hot, Z → 2: both are equally likely.',
  unit: 3,
  symbols: {
    Z: 'Z',
    eps: { quantity: 'E', latex: '\\varepsilon', name: 'Energy gap' },
    T: 'T',
  },
  constants: ['k_B'],
  solve: {
    Z: ({ eps, T }, { k_B }) => 1 + exact.exp(-eps / (k_B * T)),
    eps: ({ Z, T }, { k_B }) => -k_B * T * exact.log(Z - 1),
    T: ({ Z, eps }, { k_B }) => -eps / (k_B * exact.log(Z - 1)),
  },
  validity: 'Two non-degenerate states in equilibrium with a heat bath.',
  derivedFrom: ['boltzmann-probability'],
  examples: [
    {
      given: { eps: 1e-21, T: 300 },
      expect: { Z: 1.7855019407779342 },
      note: 'A gap a quarter of k_BT at room temperature: both states well used',
      source: MPMATH,
    },
  ],
  sample: (rng) => {
    const T = rng.uniform(1, 3000);
    return { T, eps: 1.380_649e-23 * T * rng.uniform(0.05, 20) };
  },
});

export const helmholtzFreeEnergy = defineEquation({
  id: 'helmholtz-free-energy',
  name: 'Free energy from the partition function',
  latex: 'F = -k_B T \\ln Z',
  description:
    'The bridge from counting to thermodynamics: from F follow the entropy S = −∂F/∂T, the energy U = F + TS, and the pressure P = −∂F/∂V.',
  unit: 3,
  symbols: {
    F: { quantity: 'E', latex: 'F', name: 'Helmholtz free energy', signed: true },
    T: 'T',
    Z: 'Z',
  },
  constants: ['k_B'],
  solve: {
    F: ({ T, Z }, { k_B }) => -k_B * T * exact.log(Z),
    T: ({ F, Z }, { k_B }) => -F / (k_B * exact.log(Z)),
    Z: ({ F, T }, { k_B }) => exact.exp(-F / (k_B * T)),
  },
  validity: 'Canonical ensemble: fixed temperature, volume and number of particles.',
  derivedFrom: ['boltzmann-probability'],
  examples: [
    {
      given: { T: 300, Z: 1e30 },
      expect: { F: -2.861155625451423e-19 },
      note: 'Z = 10³⁰: F = −69 k_BT',
      source: MPMATH,
    },
  ],
  sample: (rng) => ({
    T: rng.uniform(1, 3000),
    Z: exact.exp(rng.uniform(0.01, 600)),
  }),
});

export const oscillatorMeanEnergy = defineEquation({
  id: 'oscillator-mean-energy',
  name: 'Mean energy of a quantum oscillator',
  latex: '\\langle E \\rangle = \\frac{\\varepsilon}{e^{\\varepsilon/(k_B T)} - 1}',
  description:
    'An oscillator whose levels are spaced by ε = hf, measured from its ground state. When k_BT ≫ ε it holds k_BT, as equipartition says; when k_BT ≪ ε it holds almost nothing: it is frozen out.',
  unit: 3,
  symbols: {
    E: { quantity: 'E', latex: '\\langle E \\rangle', name: 'Mean energy above the ground state' },
    eps: { quantity: 'E', latex: '\\varepsilon', name: 'Level spacing' },
    T: 'T',
  },
  constants: ['k_B'],
  solve: {
    E: ({ eps, T }, { k_B }) => eps / exact.expm1(eps / (k_B * T)),
    T: ({ E, eps }, { k_B }) => eps / (k_B * exact.log1p(eps / E)),
    // ⟨E⟩/k_BT = x/(eˣ − 1) with x = ε/k_BT, decreasing in x.
    eps: ({ E, T }, { k_B }) => k_B * T * invertMonotonic(planckG, E / (k_B * T), 1e-12, 700),
  },
  validity: 'One quantum harmonic oscillator in equilibrium with a heat bath (Planck, Einstein).',
  derivedFrom: ['boltzmann-probability'],
  examples: [
    {
      given: { eps: 1e-20, T: 300 },
      expect: { E: 9.821057293907266e-22 },
      note: 'A spacing of 2.4 k_BT: the oscillator holds a quarter of k_BT',
      source: MPMATH,
    },
  ],
  sample: (rng) => {
    const T = rng.uniform(1, 3000);
    return { T, eps: 1.380_649e-23 * T * rng.uniform(0.05, 20) };
  },
});

export const equipartitionEnergy = defineEquation({
  id: 'equipartition-energy',
  name: 'Equipartition of energy',
  latex: '\\langle E \\rangle = \\frac{f}{2}\\, k_B T',
  description:
    'Each quadratic term in a molecule’s energy (each ½mv², ½Iω², ½kx²) holds ½k_BT on average, provided the temperature is high enough for that motion to be active.',
  unit: 3,
  symbols: {
    E: { quantity: 'E', latex: '\\langle E \\rangle', name: 'Mean energy per molecule' },
    f: 'dof',
    T: 'T',
  },
  constants: ['k_B'],
  solve: {
    E: ({ f, T }, { k_B }) => (f / 2) * k_B * T,
    f: ({ E, T }, { k_B }) => (2 * E) / (k_B * T),
    T: ({ E, f }, { k_B }) => (2 * E) / (f * k_B),
  },
  validity:
    'Classical limit: every active degree of freedom has level spacings much smaller than k_BT.',
  derivedFrom: ['equipartition-translational-3d', 'oscillator-mean-energy'],
  examples: [
    {
      given: { f: 5, T: 300 },
      expect: { E: 1.035_486_75e-20 },
      note: 'A diatomic molecule at room temperature: 3 translational and 2 rotational terms',
      source: 'Hand calculation: 2.5 × 1.380649×10⁻²³ × 300',
    },
  ],
});

export const einsteinHeatCapacity = defineEquation({
  id: 'einstein-heat-capacity',
  name: 'Heat capacity of an Einstein solid',
  latex:
    'C = 3 N k_B \\frac{\\theta_E^2}{T^2} \\frac{e^{\\theta_E/T}}{\\big(e^{\\theta_E/T} - 1\\big)^2}',
  description:
    'Each atom vibrates as three quantum oscillators of one frequency f, with θ_E = hf/k_B. Hot, C → 3Nk_B (Dulong–Petit); cold, it falls exponentially, faster than real solids do.',
  unit: 3,
  symbols: {
    C: 'C',
    N: { quantity: 'N', name: 'Number of atoms' },
    theta: { quantity: 'T', latex: '\\theta_E', name: 'Einstein temperature' },
    T: 'T',
  },
  constants: ['k_B'],
  solve: {
    C: ({ N, theta, T }, { k_B }) => 3 * N * k_B * einsteinC(theta / T),
    N: ({ C, theta, T }, { k_B }) => C / (3 * k_B * einsteinC(theta / T)),
    T: ({ C, N, theta }, { k_B }) => theta / einsteinX(C / (3 * N * k_B)),
    theta: ({ C, N, T }, { k_B }) => T * einsteinX(C / (3 * N * k_B)),
  },
  validity:
    'Einstein’s model of a solid: independent oscillators of a single frequency. Good when hot, too steep when cold.',
  derivedFrom: ['oscillator-mean-energy'],
  references: ['A. Einstein, Ann. Phys. 22, 180 (1907)'],
  examples: [
    {
      given: { N: 6.022_140_76e23, theta: 1320, T: 300 },
      expect: { C: 6.077081177137607 },
      note: 'A mole of diamond at room temperature (θ_E = 1320 K, Einstein’s own fit): under a quarter of 3R',
      source: MPMATH,
    },
  ],
  sample: (rng) => {
    const T = rng.uniform(5, 2000);
    return { T, theta: T * rng.uniform(0.3, 8), N: exact.exp(rng.uniform(1, 55)) };
  },
});

export const debyeT3Law = defineEquation({
  id: 'debye-t3-law',
  name: 'Debye T³ law',
  latex: 'C = \\frac{12\\pi^4}{5}\\, N k_B \\frac{T^3}{\\theta_D^3}',
  description:
    'At low temperature a solid’s vibrations are long-wavelength sound waves, whose number grows as T³. Debye’s model replaces Einstein’s single frequency with this spectrum and matches real solids.',
  unit: 3,
  symbols: {
    C: 'C',
    N: { quantity: 'N', name: 'Number of atoms' },
    T: 'T',
    theta: { quantity: 'T', latex: '\\theta_D', name: 'Debye temperature' },
  },
  constants: ['k_B'],
  solve: {
    C: ({ N, T, theta }, { k_B }) =>
      ((12 * exact.pow(Math.PI, 4)) / 5) * N * k_B * exact.pow(T / theta, 3),
    N: ({ C, T, theta }, { k_B }) =>
      C / (((12 * exact.pow(Math.PI, 4)) / 5) * k_B * exact.pow(T / theta, 3)),
    T: ({ C, N, theta }, { k_B }) =>
      theta * exact.cbrt(C / (((12 * exact.pow(Math.PI, 4)) / 5) * N * k_B)),
    theta: ({ C, N, T }, { k_B }) =>
      T / exact.cbrt(C / (((12 * exact.pow(Math.PI, 4)) / 5) * N * k_B)),
  },
  validity: 'Crystalline solids well below their Debye temperature (T ≲ θ_D/50).',
  references: [
    'P. Debye, Ann. Phys. 39, 789 (1912)',
    'Debye temperatures: C. Kittel, Introduction to Solid State Physics, 8th ed., Table 5.1',
  ],
  examples: [
    {
      given: { N: 6.022_140_76e23, T: 10, theta: 343 },
      expect: { C: 0.048168437348591865 },
      note: 'A mole of copper (θ_D = 343 K) at 10 K: 0.05 J/K, against 25 J/K at room temperature',
      source: MPMATH,
    },
  ],
  sample: (rng) => {
    const theta = rng.uniform(80, 2500);
    return { theta, T: theta * rng.uniform(1e-3, 0.03), N: exact.exp(rng.uniform(1, 55)) };
  },
});

export const paramagnetMagnetization = defineEquation({
  id: 'paramagnet-magnetization',
  name: 'Magnetization of a two-state paramagnet',
  latex: 'M = N \\mu \\tanh\\big(\\mu B/(k_B T)\\big)',
  description:
    'N independent magnetic moments, each either along the field (energy −μB) or against it (+μB). Cold or in a strong field they all line up, M → Nμ; hot, they point at random.',
  unit: 3,
  symbols: {
    M: 'Mag',
    N: { quantity: 'N', name: 'Number of moments' },
    mu: 'mu',
    B: 'B',
    T: 'T',
  },
  constants: ['k_B'],
  solve: {
    M: ({ N, mu, B, T }, { k_B }) => N * mu * exact.tanh((mu * B) / (k_B * T)),
    N: ({ M, mu, B, T }, { k_B }) => M / (mu * exact.tanh((mu * B) / (k_B * T))),
    B: ({ M, N, mu, T }, { k_B }) => ((k_B * T) / mu) * exact.atanh(M / (N * mu)),
    T: ({ M, N, mu, B }, { k_B }) => (mu * B) / (k_B * exact.atanh(M / (N * mu))),
    // M B/(N k_B T) = y tanh y with y = μB/k_BT, increasing in y.
    mu: ({ M, N, B, T }, { k_B }) =>
      ((k_B * T) / B) *
      invertMonotonic((y) => y * exact.tanh(y), (M * B) / (N * k_B * T), 1e-12, 700),
  },
  validity: 'Non-interacting spin-½ moments (an ideal paramagnet) in equilibrium at temperature T.',
  derivedFrom: ['boltzmann-probability'],
  examples: [
    {
      given: { N: 1e23, mu: 9.274_010_065_7e-24, B: 1, T: 1 },
      expect: { M: 0.543_555_384_783_202_4 },
      note: '10²³ electron spins (μ = μ_B) in 1 T at 1 K: 59% aligned',
      source: MPMATH,
    },
  ],
  sample: (rng) => {
    const T = rng.uniform(0.1, 1000);
    const mu = exact.exp(rng.uniform(exact.log(1e-26), exact.log(1e-22)));
    // y = μB/k_BT between 0.05 and 4
    const B = (rng.uniform(0.05, 4) * 1.380_649e-23 * T) / mu;
    return { T, mu, B, N: exact.exp(rng.uniform(1, 55)) };
  },
});

export const curieLaw = defineEquation({
  id: 'curie-law',
  name: 'Curie’s law',
  latex: 'M = \\frac{N \\mu^2 B}{k_B T}',
  description:
    'The high-temperature (weak-field) limit of the paramagnet: tanh y ≈ y, so the magnetization is proportional to B/T.',
  unit: 3,
  symbols: {
    M: 'Mag',
    N: { quantity: 'N', name: 'Number of moments' },
    mu: 'mu',
    B: 'B',
    T: 'T',
  },
  constants: ['k_B'],
  solve: {
    M: ({ N, mu, B, T }, { k_B }) => (N * mu * mu * B) / (k_B * T),
    N: ({ M, mu, B, T }, { k_B }) => (M * k_B * T) / (mu * mu * B),
    mu: ({ M, N, B, T }, { k_B }) => Math.sqrt((M * k_B * T) / (N * B)),
    B: ({ M, N, mu, T }, { k_B }) => (M * k_B * T) / (N * mu * mu),
    T: ({ M, N, mu, B }, { k_B }) => (N * mu * mu * B) / (M * k_B),
  },
  validity: 'μB ≪ k_BT, which holds for ordinary fields at room temperature.',
  derivedFrom: ['paramagnet-magnetization'],
  references: ['P. Curie, Ann. Chim. Phys. 5, 289 (1895)'],
  examples: [
    {
      given: { N: 1e23, mu: 9.274_010_065_7e-24, B: 1, T: 300 },
      expect: { M: 0.002076493559640066 },
      note: 'The same spins at room temperature: only 0.2% of full alignment',
      source: MPMATH,
    },
  ],
});

export const spinPopulationRatio = defineEquation({
  id: 'spin-population-ratio',
  name: 'Spin populations and temperature',
  latex: '\\frac{N_\\uparrow}{N_\\downarrow} = e^{2\\mu B/(k_B T)}',
  description:
    'The ratio of moments along and against the field is a Boltzmann factor for the energy 2μB that separates them. Read backwards, the populations define T, and if more moments point against the field than along it, T is negative.',
  unit: 3,
  symbols: {
    r: {
      quantity: 'num',
      latex: '\\frac{N_\\uparrow}{N_\\downarrow}',
      name: 'Ratio of moments along to against the field',
    },
    mu: 'mu',
    B: 'B',
    T: { quantity: 'T', signed: true },
  },
  constants: ['k_B'],
  solve: {
    r: ({ mu, B, T }, { k_B }) => exact.exp((2 * mu * B) / (k_B * T)),
    T: ({ r, mu, B }, { k_B }) => (2 * mu * B) / (k_B * exact.log(r)),
    B: ({ r, mu, T }, { k_B }) => (k_B * T * exact.log(r)) / (2 * mu),
    mu: ({ r, B, T }, { k_B }) => (k_B * T * exact.log(r)) / (2 * B),
  },
  validity:
    'Ideal two-state paramagnet. Negative T describes a population inversion, possible only because each moment’s energy is bounded above.',
  derivedFrom: ['boltzmann-factor'],
  examples: [
    {
      given: { mu: 9.274_010_065_7e-24, B: 1, T: 1 },
      expect: { r: 3.8321562312106487 },
      note: 'Electron spins in 1 T at 1 K: nearly four along the field for each one against',
      source: MPMATH,
    },
  ],
  sample: (rng) => {
    const T = rng.uniform(0.1, 1000) * (rng.next() < 0.5 ? -1 : 1);
    const mu = exact.exp(rng.uniform(exact.log(1e-26), exact.log(1e-22)));
    const B = (rng.uniform(0.05, 4) * 1.380_649e-23 * Math.abs(T)) / mu;
    return { T, mu, B };
  },
});

export const isingCriticalTemperature = defineEquation({
  id: 'ising-critical-temperature',
  name: 'Critical temperature of the 2D Ising model',
  latex: 'k_B T_c = \\frac{2J}{\\ln\\big(1 + \\sqrt{2}\\big)}',
  description:
    'Onsager’s exact result for spins on a square lattice coupled to their four neighbours with strength J. Below T_c the spins order spontaneously; above it they do not.',
  unit: 3,
  symbols: {
    Tc: { quantity: 'T', latex: 'T_c', name: 'Critical temperature' },
    J: { quantity: 'E', latex: 'J', name: 'Coupling between neighbouring spins' },
  },
  constants: ['k_B'],
  solve: {
    Tc: ({ J }, { k_B }) => (2 * J) / (k_B * exact.log(1 + Math.SQRT2)),
    J: ({ Tc }, { k_B }) => (k_B * Tc * exact.log(1 + Math.SQRT2)) / 2,
  },
  validity: 'Square lattice, nearest-neighbour coupling, zero field, infinitely large.',
  references: ['L. Onsager, Phys. Rev. 65, 117 (1944)'],
  examples: [
    {
      given: { J: 1e-21 },
      expect: { Tc: 164.356423262757 },
      note: 'A coupling of 10⁻²¹ J (6 meV) orders below 164 K',
      source: MPMATH,
    },
  ],
  sample: (rng) => ({ J: 1.380_649e-23 * rng.uniform(1, 1000) }),
});

export const isingSpontaneousMagnetization = defineEquation({
  id: 'ising-spontaneous-magnetization',
  name: 'Spontaneous magnetization of the 2D Ising model',
  latex: 'm = \\Big(1 - \\sinh^{-4}\\big(2J/(k_B T)\\big)\\Big)^{1/8}',
  description:
    'The fraction of spins that line up on their own, with no field, below T_c (Onsager 1948, proved by Yang 1952). It falls to zero at T_c as (T_c − T)^{1/8}.',
  unit: 3,
  symbols: {
    m: {
      quantity: 'prob',
      latex: 'm',
      name: 'Magnetization per spin, as a fraction of full alignment',
    },
    J: { quantity: 'E', latex: 'J', name: 'Coupling between neighbouring spins' },
    T: 'T',
  },
  constants: ['k_B'],
  solve: {
    m: ({ J, T }, { k_B }) => exact.pow(1 - exact.pow(exact.sinh((2 * J) / (k_B * T)), -4), 1 / 8),
    // sinh(2J/k_BT) = (1 − m⁸)^{−1/4}
    T: ({ m, J }, { k_B }) => (2 * J) / (k_B * exact.asinh(exact.pow(1 - exact.pow(m, 8), -0.25))),
    J: ({ m, T }, { k_B }) => (k_B * T * exact.asinh(exact.pow(1 - exact.pow(m, 8), -0.25))) / 2,
  },
  validity: 'Square lattice, zero field, T below T_c, infinitely large.',
  derivedFrom: ['ising-critical-temperature'],
  references: ['C. N. Yang, Phys. Rev. 85, 808 (1952)'],
  examples: [
    {
      given: { J: 1.380_649e-21, T: 100 },
      expect: { m: 0.999_275_751_957_061_2 },
      note: 'At k_BT = J, well below T_c ≈ 2.27 J/k_B: almost fully ordered',
      source: MPMATH,
    },
  ],
  sample: (rng) => {
    const J = 1.380_649e-23 * rng.uniform(1, 1000);
    return { J, T: (J / 1.380_649e-23) * rng.uniform(0.8, 2.2) };
  },
});

/** Unit 3 equations in teaching order. */
export const UNIT3_EQUATIONS = [
  boltzmannFactor,
  boltzmannProbability,
  barometricFormula,
  twoLevelPartitionFunction,
  helmholtzFreeEnergy,
  oscillatorMeanEnergy,
  equipartitionEnergy,
  einsteinHeatCapacity,
  debyeT3Law,
  paramagnetMagnetization,
  curieLaw,
  spinPopulationRatio,
  isingCriticalTemperature,
  isingSpontaneousMagnetization,
] as const;
