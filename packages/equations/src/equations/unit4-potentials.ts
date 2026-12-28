/**
 * Unit 4: Potentials and phases. The thermodynamic potentials H, F and G, the van der Waals
 * model of a real gas, and the conditions for two phases to coexist.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { defineEquation, exact } from '@simengr/kernel';
import { cubicRealRoots } from '@simengr/kernel';

const MPMATH = 'Computed independently with mpmath (40 digits) from CODATA 2022 / SI values';
const CRC = 'van der Waals constants from the CRC Handbook of Chemistry and Physics';

/**
 * Molar volume of a van der Waals gas at (P, T): the largest root of
 *   π y³ − (π + 1) y² + α y − α = 0,  y = V_m/b, π = Pb/RT, α = a/(RTb),
 * polished with Newton steps on P itself. Above T_c it is the only root.
 */
function vdwGasMolarVolume(P: number, T: number, a: number, b: number, R: number): number {
  const pi = (P * b) / (R * T);
  const al = a / (R * T * b);
  let y = Math.max(...cubicRealRoots(pi, -(pi + 1), al, -al));
  for (let i = 0; i < 4; i++) {
    const f = 1 / (y - 1) - al / (y * y) - pi;
    const d = -1 / ((y - 1) * (y - 1)) + (2 * al) / (y * y * y);
    if (d === 0) break;
    y -= f / d;
  }
  return b * y;
}

/** Draw a, b like the real gases (CRC table) and a supercritical temperature. */
function sampleVdw(rng: { uniform(lo: number, hi: number): number }, R = 8.314_462_618) {
  const a = exact.exp(rng.uniform(exact.log(3e-3), exact.log(2)));
  const b = rng.uniform(1.5e-5, 1.5e-4);
  const Tc = (8 * a) / (27 * R * b);
  return { a, b, T: Tc * rng.uniform(2, 20) };
}

export const enthalpy = defineEquation({
  id: 'enthalpy',
  name: 'Enthalpy',
  latex: 'H = U + P V',
  description:
    'Enthalpy adds to the internal energy the work PV it took to push the surroundings aside to make room for the system. At constant pressure the heat taken in equals the rise in H.',
  unit: 4,
  symbols: { H: 'H', U: 'U', P: 'P', V: 'V' },
  solve: {
    H: ({ U, P, V }) => U + P * V,
    U: ({ H, P, V }) => H - P * V,
    P: ({ H, U, V }) => (H - U) / V,
    V: ({ H, U, P }) => (H - U) / P,
  },
  validity: 'Any system in equilibrium with a well-defined pressure.',
  examples: [
    {
      given: { U: 3741.508178168958, P: 1e5, V: 0.024_943_387_854_459_72 },
      expect: { H: 6235.84696361493 },
      note: 'One mole of a monatomic ideal gas at 300 K and 1 bar: H = (5/2)RT',
      source: 'Hand calculation: U = (3/2)RT and PV = RT',
    },
  ],
  sample: (rng) => ({
    U: exact.exp(rng.uniform(0, exact.log(1e6))),
    P: exact.exp(rng.uniform(exact.log(1e3), exact.log(1e7))),
    V: rng.uniform(1e-4, 1),
  }),
});

export const helmholtzDefinition = defineEquation({
  id: 'helmholtz-definition',
  name: 'Helmholtz free energy',
  latex: 'F = U - T S',
  description:
    'The energy that can be extracted as work at constant temperature. A system held at fixed T and V settles where F is lowest.',
  unit: 4,
  symbols: {
    F: { quantity: 'Fhelm', signed: true },
    U: 'U',
    T: 'T',
    S: 'S',
  },
  solve: {
    F: ({ U, T, S }) => U - T * S,
    U: ({ F, T, S }) => F + T * S,
    T: ({ F, U, S }) => (U - F) / S,
    S: ({ F, U, T }) => (U - F) / T,
  },
  validity: 'Any system in equilibrium at temperature T. U and S must share the same reference.',
  derivedFrom: ['helmholtz-free-energy'],
  examples: [
    {
      given: { U: 5000, T: 300, S: 20 },
      expect: { F: -1000 },
      note: 'TS = 6000 J exceeds U, so F is negative: fine, only differences in F matter',
      source: 'Hand calculation',
    },
  ],
  sample: (rng) => ({
    U: exact.exp(rng.uniform(0, exact.log(1e6))),
    T: rng.uniform(10, 3000),
    S: exact.exp(rng.uniform(exact.log(0.1), exact.log(1e3))),
  }),
});

export const gibbsFreeEnergy = defineEquation({
  id: 'gibbs-free-energy',
  name: 'Gibbs free energy',
  latex: 'G = H - T S',
  description:
    'The potential for a system held at fixed temperature and pressure, as in an open beaker: it settles where G is lowest, and two phases coexist when their G per mole is equal.',
  unit: 4,
  symbols: {
    G: { quantity: 'Ggibbs', signed: true },
    H: 'H',
    T: 'T',
    S: 'S',
  },
  solve: {
    G: ({ H, T, S }) => H - T * S,
    H: ({ G, T, S }) => G + T * S,
    T: ({ G, H, S }) => (H - G) / S,
    S: ({ G, H, T }) => (H - G) / T,
  },
  validity: 'Any system in equilibrium at temperature T and pressure P.',
  derivedFrom: ['enthalpy', 'helmholtz-definition'],
  examples: [
    {
      given: { H: 10_000, T: 300, S: 50 },
      expect: { G: -5000 },
      note: 'TS = 15 kJ outweighs H = 10 kJ',
      source: 'Hand calculation',
    },
  ],
  sample: (rng) => ({
    H: exact.exp(rng.uniform(0, exact.log(1e6))),
    T: rng.uniform(10, 3000),
    S: exact.exp(rng.uniform(exact.log(0.1), exact.log(1e3))),
  }),
});

export const vanDerWaals = defineEquation({
  id: 'van-der-waals',
  name: 'van der Waals equation',
  latex: 'P = \\frac{n R T}{V - n b} - \\frac{a n^2}{V^2}',
  description:
    'A real-gas equation of state. Molecules take up room (b per mole is excluded from the volume) and attract one another (the a term pulls the pressure on the walls down).',
  unit: 4,
  symbols: {
    P: 'P',
    n: 'n',
    T: 'T',
    V: 'V',
    a: 'vdwA',
    b: 'vdwB',
  },
  constants: ['R'],
  solve: {
    P: ({ n, T, V, a, b }, { R }) => (n * R * T) / (V - n * b) - (a * n * n) / (V * V),
    T: ({ P, n, V, a, b }, { R }) => ((P + (a * n * n) / (V * V)) * (V - n * b)) / (n * R),
    a: ({ P, n, T, V, b }, { R }) => ((n * R * T) / (V - n * b) - P) * ((V * V) / (n * n)),
    b: ({ P, n, T, V, a }, { R }) => (V - (n * R * T) / (P + (a * n * n) / (V * V))) / n,
    // Gas branch: the largest root of the cubic, the only one above the critical temperature.
    V: ({ P, n, T, a, b }, { R }) => n * vdwGasMolarVolume(P, T, a, b, R),
    n: ({ P, T, V, a, b }, { R }) => V / vdwGasMolarVolume(P, T, a, b, R),
  },
  validity:
    'A model, not a law: good to a few percent for gases well above their boiling point and at modest density. Below the critical temperature its isotherms loop and need the Maxwell construction; there V and n are given for the gas branch.',
  derivedFrom: ['ideal-gas-law'],
  examples: [
    {
      given: { n: 1, T: 300, V: 1e-3, a: 0.364, b: 4.267e-5 },
      expect: { P: 2241516.1599928676 },
      note: 'One mole of CO₂ in a litre at 300 K: 22.4 bar, against 24.9 bar for an ideal gas',
      source: `${MPMATH}; ${CRC}`,
    },
  ],
  sample: (rng) => {
    const { a, b, T } = sampleVdw(rng);
    const n = exact.exp(rng.uniform(exact.log(1e-3), exact.log(10)));
    return { a, b, T, n, V: n * b * exact.exp(rng.uniform(exact.log(3), exact.log(1e4))) };
  },
});

export const vdwCriticalTemperature = defineEquation({
  id: 'vdw-critical-temperature',
  name: 'Critical temperature of a van der Waals gas',
  latex: 'T_c = \\frac{8 a}{27 R b}',
  description:
    'Above T_c no pressure will liquefy the gas. In the van der Waals model it is where the isotherm has an inflection with zero slope.',
  unit: 4,
  symbols: {
    Tc: { quantity: 'T', latex: 'T_c', name: 'Critical temperature' },
    a: 'vdwA',
    b: 'vdwB',
  },
  constants: ['R'],
  solve: {
    Tc: ({ a, b }, { R }) => (8 * a) / (27 * R * b),
    a: ({ Tc, b }, { R }) => (27 * R * b * Tc) / 8,
    b: ({ Tc, a }, { R }) => (8 * a) / (27 * R * Tc),
  },
  validity:
    'van der Waals model. Real T_c differ by a few percent from 8a/27Rb when a and b are fitted to other data.',
  derivedFrom: ['van-der-waals'],
  examples: [
    {
      given: { a: 0.364, b: 4.267e-5 },
      expect: { Tc: 303.9980365113995 },
      note: 'CO₂: the measured T_c is 304.13 K',
      source: `${MPMATH}; ${CRC}`,
    },
  ],
  sample: (rng) => ({
    a: exact.exp(rng.uniform(exact.log(3e-3), exact.log(2))),
    b: rng.uniform(1.5e-5, 1.5e-4),
  }),
});

export const vdwCriticalPressure = defineEquation({
  id: 'vdw-critical-pressure',
  name: 'Critical pressure of a van der Waals gas',
  latex: 'P_c = \\frac{a}{27 b^2}',
  description: 'The pressure at the critical point, where liquid and vapour become one fluid.',
  unit: 4,
  symbols: {
    Pc: { quantity: 'P', latex: 'P_c', name: 'Critical pressure' },
    a: 'vdwA',
    b: 'vdwB',
  },
  solve: {
    Pc: ({ a, b }) => a / (27 * b * b),
    a: ({ Pc, b }) => 27 * b * b * Pc,
    b: ({ Pc, a }) => Math.sqrt(a / (27 * Pc)),
  },
  validity: 'van der Waals model.',
  derivedFrom: ['van-der-waals'],
  examples: [
    {
      given: { a: 0.364, b: 4.267e-5 },
      expect: { Pc: 7_404_441.969_082_537 },
      note: 'CO₂: 74.0 bar, against 73.8 bar measured',
      source: `${MPMATH}; ${CRC}`,
    },
  ],
  sample: (rng) => ({
    a: exact.exp(rng.uniform(exact.log(3e-3), exact.log(2))),
    b: rng.uniform(1.5e-5, 1.5e-4),
  }),
});

export const compressibilityFactor = defineEquation({
  id: 'compressibility-factor',
  name: 'Compressibility factor',
  latex: 'Z = \\frac{P V}{n R T}',
  description:
    'How far a gas is from ideal: Z = 1 for an ideal gas. Attraction pulls Z below 1; the size of the molecules pushes it above.',
  unit: 4,
  symbols: {
    Z: 'Zc',
    P: 'P',
    V: 'V',
    n: 'n',
    T: 'T',
  },
  constants: ['R'],
  solve: {
    Z: ({ P, V, n, T }, { R }) => (P * V) / (n * R * T),
    P: ({ Z, V, n, T }, { R }) => (Z * n * R * T) / V,
    V: ({ Z, P, n, T }, { R }) => (Z * n * R * T) / P,
    n: ({ Z, P, V, T }, { R }) => (P * V) / (Z * R * T),
    T: ({ Z, P, V, n }, { R }) => (P * V) / (Z * n * R),
  },
  validity: 'A definition: it holds for any gas, and is the ideal gas law when Z = 1.',
  derivedFrom: ['ideal-gas-law'],
  examples: [
    {
      given: { P: 101_325, V: 0.0224, n: 1, T: 273.15 },
      expect: { Z: 0.999_376_748_282_535 },
      note: 'The textbook "22.4 L per mole at STP" is ideal to within 0.06%',
      source: MPMATH,
    },
  ],
  sample: (rng) => ({ Z: rng.uniform(0.2, 3) }),
});

export const vdwSecondVirial = defineEquation({
  id: 'vdw-second-virial',
  name: 'Second virial coefficient of a van der Waals gas',
  latex: 'B_2 = b - \\frac{a}{R T}',
  description:
    'At low density Z ≈ 1 + B₂/V_m. Repulsion (b) makes B₂ positive, attraction (a/RT) negative; attraction wins below the Boyle temperature a/(Rb).',
  unit: 4,
  symbols: {
    B2: { quantity: 'Vm', latex: 'B_2', name: 'Second virial coefficient', signed: true },
    a: 'vdwA',
    b: 'vdwB',
    T: 'T',
  },
  constants: ['R'],
  solve: {
    B2: ({ a, b, T }, { R }) => b - a / (R * T),
    a: ({ B2, b, T }, { R }) => (b - B2) * R * T,
    b: ({ B2, a, T }, { R }) => B2 + a / (R * T),
    T: ({ B2, a, b }, { R }) => a / (R * (b - B2)),
  },
  validity: 'van der Waals model, low density (the first correction to the ideal gas).',
  derivedFrom: ['van-der-waals', 'compressibility-factor'],
  examples: [
    {
      given: { a: 0.137, b: 3.87e-5, T: 300 },
      expect: { B2: -1.622437546951156e-5 },
      note: 'Nitrogen at room temperature, below its van der Waals Boyle temperature of 426 K: attraction wins',
      source: `${MPMATH}; ${CRC}`,
    },
  ],
  sample: (rng) => {
    const a = exact.exp(rng.uniform(exact.log(3e-3), exact.log(2)));
    const b = rng.uniform(1.5e-5, 1.5e-4);
    return { a, b, T: (a / (8.314 * b)) * exact.exp(rng.uniform(exact.log(0.1), exact.log(10))) };
  },
});

export const clausiusClapeyron = defineEquation({
  id: 'clausius-clapeyron',
  name: 'Clausius–Clapeyron equation',
  latex: '\\frac{dP}{dT} = \\frac{L_m}{T \\Delta V_m}',
  description:
    'The slope of a coexistence curve on the P–T diagram. Moving along it keeps the two phases at equal Gibbs free energy, which ties the slope to the latent heat and the jump in volume.',
  unit: 4,
  symbols: {
    dPdT: { quantity: 'dPdT', latex: '\\frac{dP}{dT}' },
    L: { quantity: 'Lm', latex: 'L_m' },
    T: 'T',
    dV: { quantity: 'Vm', latex: '\\Delta V_m', name: 'Change in molar volume between the phases' },
  },
  solve: {
    dPdT: ({ L, T, dV }) => L / (T * dV),
    L: ({ dPdT, T, dV }) => dPdT * T * dV,
    T: ({ dPdT, L, dV }) => L / (dPdT * dV),
    dV: ({ dPdT, L, T }) => L / (dPdT * T),
  },
  validity:
    'Any first-order transition between two phases of a pure substance (L and ΔV taken in the same direction).',
  derivedFrom: ['gibbs-free-energy'],
  examples: [
    {
      given: { L: 40_650, T: 373.15, dV: 0.030_581_2 },
      expect: { dPdT: 3562.235_119_228_991 },
      note: 'Water boiling at 1 atm: about 36 mbar per kelvin',
      source: MPMATH,
    },
  ],
  sample: (rng) => ({
    L: exact.exp(rng.uniform(exact.log(100), exact.log(1e5))),
    T: rng.uniform(10, 3000),
    dV: exact.exp(rng.uniform(exact.log(1e-6), exact.log(1))),
  }),
});

export const clausiusClapeyronIntegrated = defineEquation({
  id: 'clausius-clapeyron-integrated',
  name: 'Vapour pressure (integrated Clausius–Clapeyron)',
  latex: '\\ln\\frac{P_2}{P_1} = -\\frac{L_m}{R}\\big(\\frac{1}{T_2} - \\frac{1}{T_1}\\big)',
  description:
    'If the vapour is ideal, the liquid volume negligible and L constant, the vapour pressure rises exponentially in −1/T.',
  unit: 4,
  symbols: {
    P2: { quantity: 'P', latex: 'P_2', name: 'Vapour pressure at T₂' },
    P1: { quantity: 'P', latex: 'P_1', name: 'Vapour pressure at T₁' },
    L: { quantity: 'Lm', latex: 'L_m' },
    T2: { quantity: 'T', latex: 'T_2', name: 'Second temperature' },
    T1: { quantity: 'T', latex: 'T_1', name: 'First temperature' },
  },
  constants: ['R'],
  solve: {
    P2: ({ P1, L, T2, T1 }, { R }) => P1 * exact.exp((-L / R) * (1 / T2 - 1 / T1)),
    P1: ({ P2, L, T2, T1 }, { R }) => P2 * exact.exp((L / R) * (1 / T2 - 1 / T1)),
    L: ({ P2, P1, T2, T1 }, { R }) => (-R * exact.log(P2 / P1)) / (1 / T2 - 1 / T1),
    T2: ({ P2, P1, L, T1 }, { R }) => 1 / (1 / T1 - (R * exact.log(P2 / P1)) / L),
    T1: ({ P2, P1, L, T2 }, { R }) => 1 / (1 / T2 + (R * exact.log(P2 / P1)) / L),
  },
  validity:
    'Liquid–vapour (or solid–vapour) coexistence well below the critical point: ideal vapour, V_liquid ≪ V_gas, and L roughly constant over the range.',
  derivedFrom: ['clausius-clapeyron', 'ideal-gas-law'],
  examples: [
    {
      given: { P2: 70_000, P1: 101_325, L: 40_650, T1: 373.15 },
      expect: { T2: 362.90615805518775 },
      note: 'Water boils near 89.8 °C at 0.7 atm, about 3 km up',
      source: MPMATH,
    },
  ],
  sample: (rng) => {
    const T1 = rng.uniform(50, 1000);
    return {
      T1,
      T2: T1 * rng.uniform(0.7, 1.4),
      L: rng.uniform(5, 30) * 8.314 * T1,
      P1: exact.exp(rng.uniform(exact.log(1e2), exact.log(1e7))),
    };
  },
});

export const gibbsPhaseRule = defineEquation({
  id: 'gibbs-phase-rule',
  name: 'Gibbs phase rule',
  latex: 'F = C - \\Pi + 2',
  description:
    'How many intensive variables (T, P, compositions) can be changed freely while C components stay in Π coexisting phases.',
  unit: 4,
  symbols: {
    F: { quantity: 'num', latex: 'F', name: 'Degrees of freedom' },
    C: { quantity: 'num', latex: 'C', name: 'Number of components' },
    Pi: { quantity: 'num', latex: '\\Pi', name: 'Number of phases' },
  },
  solve: {
    F: ({ C, Pi }) => C - Pi + 2,
    C: ({ F, Pi }) => F + Pi - 2,
    Pi: ({ F, C }) => C - F + 2,
  },
  validity: 'Equilibrium with no chemical reactions among the components and no other constraints.',
  examples: [
    {
      given: { C: 1, Pi: 2 },
      expect: { F: 1 },
      note: 'Boiling water: choose T and the pressure is fixed. The coexistence curve is a line',
      source: 'Hand calculation',
    },
  ],
  sample: (rng) => {
    const C = 1 + Math.floor(rng.uniform(0, 5));
    return { C, Pi: 1 + Math.floor(rng.uniform(0, C + 1)) };
  },
});

export const chemicalPotentialIdealGas = defineEquation({
  id: 'chemical-potential-ideal-gas',
  name: 'Chemical potential of an ideal gas',
  latex: '\\mu = \\mu^\\circ + R T \\ln\\frac{P}{P^\\circ}',
  description:
    'The Gibbs free energy per mole of an ideal gas rises with the logarithm of its pressure. Matter flows from high μ to low μ.',
  unit: 4,
  symbols: {
    mu: { quantity: 'chem', signed: true },
    mu0: { quantity: 'chem', latex: '\\mu^\\circ', name: 'Chemical potential at P°', signed: true },
    T: 'T',
    P: 'P',
    P0: { quantity: 'P', latex: 'P^\\circ', name: 'Reference pressure' },
  },
  constants: ['R'],
  solve: {
    mu: ({ mu0, T, P, P0 }, { R }) => mu0 + R * T * exact.log(P / P0),
    mu0: ({ mu, T, P, P0 }, { R }) => mu - R * T * exact.log(P / P0),
    T: ({ mu, mu0, P, P0 }, { R }) => (mu - mu0) / (R * exact.log(P / P0)),
    P: ({ mu, mu0, T, P0 }, { R }) => P0 * exact.exp((mu - mu0) / (R * T)),
    P0: ({ mu, mu0, T, P }, { R }) => P / exact.exp((mu - mu0) / (R * T)),
  },
  validity:
    'Ideal gas at temperature T; μ° is its value at the reference pressure P° and the same T.',
  derivedFrom: ['gibbs-free-energy', 'ideal-gas-law'],
  examples: [
    {
      given: { mu0: 0, T: 298.15, P: 2e5, P0: 1e5 },
      expect: { mu: 1718.2820757981524 },
      note: 'Doubling the pressure at room temperature raises μ by RT ln 2 ≈ 1.7 kJ/mol',
      source: MPMATH,
    },
  ],
  sample: (rng) => {
    const P0 = 1e5;
    // Keep ln(P/P°) away from 0 so T stays well determined.
    const r = exact.exp(rng.uniform(0.1, 5) * (rng.uniform(0, 1) < 0.5 ? -1 : 1));
    return { P0, P: P0 * r, T: rng.uniform(10, 3000), mu0: rng.uniform(-1e5, 1e5) };
  },
});

/** Unit 4 equations, in page order. */
export const UNIT4_EQUATIONS = [
  enthalpy,
  helmholtzDefinition,
  gibbsFreeEnergy,
  vanDerWaals,
  compressibilityFactor,
  vdwCriticalTemperature,
  vdwCriticalPressure,
  vdwSecondVirial,
  clausiusClapeyron,
  clausiusClapeyronIntegrated,
  gibbsPhaseRule,
  chemicalPotentialIdealGas,
] as const;
