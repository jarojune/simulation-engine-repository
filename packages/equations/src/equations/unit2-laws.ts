/**
 * Unit 2: The laws of thermodynamics.
 * Sign convention (decisions D7): W is work done ON the system, so ΔU = Q + W.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { defineEquation, exact } from '@simengr/kernel';
import { lnGamma } from '@simengr/kernel';

const INDEPENDENT = 'Computed independently from the SI defining constants';

/** ln Ω(q, N) for the Einstein solid, through the gamma function. */
const lnOmegaEinstein = (q: number, N: number) => lnGamma(q + N) - lnGamma(q + 1) - lnGamma(N);

/** Solve an increasing function f(x) = target for x in [lo, hi] by bisection in log space. */
function invertIncreasing(f: (x: number) => number, target: number, lo: number, hi: number) {
  let a = exact.log(lo),
    b = exact.log(hi);
  for (let i = 0; i < 200; i++) {
    const m = 0.5 * (a + b);
    if (f(exact.exp(m)) < target) a = m;
    else b = m;
  }
  return exact.exp(0.5 * (a + b));
}

export const firstLaw = defineEquation({
  id: 'first-law',
  name: 'First law of thermodynamics',
  latex: '\\Delta U = Q + W',
  description:
    'Energy is conserved: the internal energy changes by exactly the heat and work that cross the boundary.',
  unit: 2,
  symbols: {
    dU: { quantity: 'U', latex: '\\Delta U', name: 'Change in internal energy', signed: true },
    Q: { quantity: 'Q', signed: true },
    W: { quantity: 'W', signed: true },
  },
  solve: {
    dU: ({ Q, W }) => Q + W,
    Q: ({ dU, W }) => dU - W,
    W: ({ dU, Q }) => dU - Q,
  },
  validity: 'Always, for a closed system (no matter crossing the boundary).',
  examples: [
    {
      given: { Q: 100, W: -40 },
      expect: { dU: 60 },
      note: 'A gas absorbs 100 J of heat while doing 40 J of work on its surroundings',
      source: 'Hand calculation',
    },
  ],
  sample: (rng) => ({ Q: rng.uniform(-1e3, 1e3), W: rng.uniform(-1e3, 1e3) }),
});

export const isothermalWork = defineEquation({
  id: 'isothermal-work',
  name: 'Work in a reversible isothermal process (ideal gas)',
  latex: 'W = -nRT \\ln\\frac{V_2}{V_1}',
  unit: 2,
  symbols: {
    W: { quantity: 'W', signed: true },
    n: 'n',
    T: 'T',
    V1: { quantity: 'V', latex: 'V_1', name: 'Initial volume' },
    V2: { quantity: 'V', latex: 'V_2', name: 'Final volume' },
  },
  constants: ['R'],
  solve: {
    W: ({ n, T, V1, V2 }, { R }) => -n * R * T * exact.log(V2 / V1),
    n: ({ W, T, V1, V2 }, { R }) => -W / (R * T * exact.log(V2 / V1)),
    T: ({ W, n, V1, V2 }, { R }) => -W / (n * R * exact.log(V2 / V1)),
    V2: ({ W, n, T, V1 }, { R }) => V1 * exact.exp(-W / (n * R * T)),
    V1: ({ W, n, T, V2 }, { R }) => V2 * exact.exp(W / (n * R * T)),
  },
  validity: 'Ideal gas, quasi-static (reversible) process at constant temperature.',
  derivedFrom: ['ideal-gas-law'],
  examples: [
    {
      given: { n: 1, T: 300, V1: 0.01, V2: 0.02 },
      expect: { W: -1728.943_896_493_193_7 },
      note: 'One mole doubling its volume at 300 K does about 1.73 kJ of work on the surroundings',
      source: INDEPENDENT,
    },
  ],
  sample: (rng) => {
    const V1 = exact.exp(rng.uniform(exact.log(1e-4), exact.log(1)));
    return { V1, V2: V1 * exact.exp(rng.uniform(-2, 2)) };
  },
});

export const adiabaticRelation = defineEquation({
  id: 'adiabatic-relation',
  name: 'Reversible adiabatic process (ideal gas)',
  latex: 'P_1 V_1^{\\gamma} = P_2 V_2^{\\gamma}',
  unit: 2,
  symbols: {
    P1: { quantity: 'P', latex: 'P_1', name: 'Initial pressure' },
    V1: { quantity: 'V', latex: 'V_1', name: 'Initial volume' },
    P2: { quantity: 'P', latex: 'P_2', name: 'Final pressure' },
    V2: { quantity: 'V', latex: 'V_2', name: 'Final volume' },
    gamma: 'gamma',
  },
  solve: {
    P2: ({ P1, V1, V2, gamma }) => P1 * exact.pow(V1 / V2, gamma),
    P1: ({ P2, V1, V2, gamma }) => P2 * exact.pow(V2 / V1, gamma),
    V2: ({ P1, V1, P2, gamma }) => V1 * exact.pow(P1 / P2, 1 / gamma),
    V1: ({ P1, P2, V2, gamma }) => V2 * exact.pow(P2 / P1, 1 / gamma),
    gamma: ({ P1, V1, P2, V2 }) => exact.log(P2 / P1) / exact.log(V1 / V2),
  },
  validity: 'Ideal gas with constant heat capacities, quasi-static process with no heat exchange.',
  derivedFrom: ['first-law', 'ideal-gas-law'],
  examples: [
    {
      given: { P1: 1e5, V1: 1e-3, V2: 5e-4, gamma: 5 / 3 },
      expect: { P2: 317_480.210_393_639_9 },
      note: 'Halving the volume of a monatomic gas adiabatically multiplies its pressure by 2^{5/3} ≈ 3.17',
      source: 'Hand calculation',
    },
  ],
  sample: (rng) => {
    const V1 = exact.exp(rng.uniform(exact.log(1e-4), exact.log(1)));
    return { V1, V2: V1 * exact.exp(rng.uniform(0.1, 1.5) * (rng.next() < 0.5 ? -1 : 1)) };
  },
});

export const mayerRelation = defineEquation({
  id: 'mayer-relation',
  name: 'Mayer relation',
  latex: 'C_{P,m} - C_{V,m} = R',
  unit: 2,
  symbols: {
    Cp: { quantity: 'Cm', latex: 'C_{P,m}', name: 'Molar heat capacity at constant pressure' },
    Cv: { quantity: 'Cm', latex: 'C_{V,m}', name: 'Molar heat capacity at constant volume' },
  },
  constants: ['R'],
  solve: {
    Cp: ({ Cv }, { R }) => Cv + R,
    Cv: ({ Cp }, { R }) => Cp - R,
  },
  validity: 'Ideal gas.',
  derivedFrom: ['first-law', 'ideal-gas-law'],
  examples: [
    {
      given: { Cv: 12.471_693_927_229_86 },
      expect: { Cp: 20.786_156_545_383_1 },
      note: 'Monatomic ideal gas: C_V,m = 3R/2, so C_P,m = 5R/2',
      source: INDEPENDENT,
    },
  ],
});

export const heatCapacityRatio = defineEquation({
  id: 'heat-capacity-ratio',
  name: 'Heat capacity ratio',
  latex: '\\gamma = \\frac{C_{P,m}}{C_{V,m}}',
  unit: 2,
  symbols: {
    gamma: 'gamma',
    Cp: { quantity: 'Cm', latex: 'C_{P,m}', name: 'Molar heat capacity at constant pressure' },
    Cv: { quantity: 'Cm', latex: 'C_{V,m}', name: 'Molar heat capacity at constant volume' },
  },
  solve: {
    gamma: ({ Cp, Cv }) => Cp / Cv,
    Cp: ({ gamma, Cv }) => gamma * Cv,
    Cv: ({ gamma, Cp }) => Cp / gamma,
  },
  validity: 'Definition.',
  examples: [
    {
      given: { Cp: 20.786_156_545_383_1, Cv: 12.471_693_927_229_86 },
      expect: { gamma: 5 / 3 },
      note: 'Monatomic ideal gas',
      source: 'Hand calculation: (5R/2)/(3R/2)',
    },
  ],
});

export const equilibriumTemperature = defineEquation({
  id: 'equilibrium-temperature',
  name: 'Final temperature of two bodies in thermal contact',
  latex: 'T_f = \\frac{C_1 T_1 + C_2 T_2}{C_1 + C_2}',
  description:
    'Two bodies brought into contact (and isolated from everything else) end at a common temperature: the zeroth law. Energy conservation fixes what that temperature is.',
  unit: 2,
  symbols: {
    Tf: { quantity: 'T', latex: 'T_f', name: 'Final temperature' },
    C1: { quantity: 'C', latex: 'C_1', name: 'Heat capacity of body 1' },
    T1: { quantity: 'T', latex: 'T_1', name: 'Initial temperature of body 1' },
    C2: { quantity: 'C', latex: 'C_2', name: 'Heat capacity of body 2' },
    T2: { quantity: 'T', latex: 'T_2', name: 'Initial temperature of body 2' },
  },
  solve: {
    Tf: ({ C1, T1, C2, T2 }) => (C1 * T1 + C2 * T2) / (C1 + C2),
    T1: ({ Tf, C1, C2, T2 }) => (Tf * (C1 + C2) - C2 * T2) / C1,
    T2: ({ Tf, C1, T1, C2 }) => (Tf * (C1 + C2) - C1 * T1) / C2,
    C1: ({ Tf, T1, C2, T2 }) => (C2 * (T2 - Tf)) / (Tf - T1),
    C2: ({ Tf, C1, T1, T2 }) => (C1 * (T1 - Tf)) / (Tf - T2),
  },
  validity: 'Constant heat capacities; no heat exchanged with anything else; no work done.',
  derivedFrom: ['first-law'],
  examples: [
    {
      given: { C1: 100, T1: 350, C2: 100, T2: 290 },
      expect: { Tf: 320 },
      note: 'Equal heat capacities meet halfway',
      source: 'Hand calculation',
    },
    {
      given: { C1: 4184, T1: 293.15, C2: 450, T2: 373.15 },
      expect: { Tf: 300.918_666_378_938_27 },
      rtol: 1e-9,
      note: '1 kg of water at 20 °C with a 1 kg iron block at 100 °C',
      source: 'Hand calculation',
    },
  ],
  sample: (rng) => ({ T1: rng.uniform(200, 400), T2: rng.uniform(450, 800) }),
});

export const conductionHeatFlow = defineEquation({
  id: 'conduction-heat-flow',
  name: 'Heat flow through a thermal contact',
  latex: '\\dot{Q} = G\\,(T_1 - T_2)',
  description:
    'Heat flows through a contact at a rate proportional to the temperature difference across it, from the hotter side to the colder. G is the contact’s thermal conductance.',
  unit: 2,
  symbols: {
    Qdot: { quantity: 'Qdot', signed: true, name: 'Heat flow rate from body 1 to body 2' },
    G: 'G',
    T1: { quantity: 'T', latex: 'T_1', name: 'Temperature of body 1' },
    T2: { quantity: 'T', latex: 'T_2', name: 'Temperature of body 2' },
  },
  solve: {
    Qdot: ({ G, T1, T2 }) => G * (T1 - T2),
    G: ({ Qdot, T1, T2 }) => Qdot / (T1 - T2),
    T1: ({ Qdot, G, T2 }) => T2 + Qdot / G,
    T2: ({ Qdot, G, T1 }) => T1 - Qdot / G,
  },
  validity:
    'Small temperature differences, or a conductance that does not depend on temperature (Newton’s law of cooling). Radiation (Unit 5) behaves differently.',
  examples: [
    {
      given: { G: 10, T1: 360, T2: 280 },
      expect: { Qdot: 800 },
      note: 'The default Thermal Network contact',
      source: 'Hand calculation',
    },
  ],
  sample: (rng) => {
    const T2 = rng.uniform(150, 600);
    return { T2, T1: T2 + rng.uniform(5, 300) * (rng.next() < 0.5 ? -1 : 1) };
  },
});

export const thermalRelaxationTime = defineEquation({
  id: 'thermal-relaxation-time',
  name: 'Time constant of two bodies coming to equilibrium',
  latex: '\\tau = \\frac{C_1 C_2}{G\\,(C_1 + C_2)}',
  description:
    'The temperature difference between two bodies in contact decays exponentially, falling by a factor e every τ. The smaller body sets the pace.',
  unit: 2,
  symbols: {
    tau: { quantity: 't', latex: '\\tau', name: 'Time constant' },
    C1: { quantity: 'C', latex: 'C_1', name: 'Heat capacity of body 1' },
    C2: { quantity: 'C', latex: 'C_2', name: 'Heat capacity of body 2' },
    G: 'G',
  },
  solve: {
    tau: ({ C1, C2, G }) => (C1 * C2) / (G * (C1 + C2)),
    G: ({ tau, C1, C2 }) => (C1 * C2) / (tau * (C1 + C2)),
    C1: ({ tau, C2, G }) => (tau * G * C2) / (C2 - tau * G),
    C2: ({ tau, C1, G }) => (tau * G * C1) / (C1 - tau * G),
  },
  validity:
    'Constant heat capacities and conductance; the two bodies exchange heat with nothing else.',
  derivedFrom: ['conduction-heat-flow', 'equilibrium-temperature'],
  examples: [
    {
      given: { C1: 4184, C2: 4184, G: 10 },
      expect: { tau: 209.2 },
      note: 'Two litres of water, one in each body, through a 10 W/K contact',
      source: 'Hand calculation',
    },
    {
      given: { C1: 450, C2: 4184, G: 20 },
      expect: { tau: 20.315_062_580_923_61 },
      rtol: 1e-12,
      note: 'An iron block (1 kg) in a litre of water',
      source: 'Hand calculation',
    },
  ],
});

export const isothermalEntropyChange = defineEquation({
  id: 'isothermal-entropy-change',
  name: 'Entropy change of an ideal gas at constant temperature',
  latex: '\\Delta S = nR \\ln\\frac{V_2}{V_1}',
  description: 'Also the entropy gained in a free expansion, where no heat flows at all.',
  unit: 2,
  symbols: {
    dS: { quantity: 'S', latex: '\\Delta S', name: 'Change in entropy', signed: true },
    n: 'n',
    V1: { quantity: 'V', latex: 'V_1', name: 'Initial volume' },
    V2: { quantity: 'V', latex: 'V_2', name: 'Final volume' },
  },
  constants: ['R'],
  solve: {
    dS: ({ n, V1, V2 }, { R }) => n * R * exact.log(V2 / V1),
    n: ({ dS, V1, V2 }, { R }) => dS / (R * exact.log(V2 / V1)),
    V2: ({ dS, n, V1 }, { R }) => V1 * exact.exp(dS / (n * R)),
    V1: ({ dS, n, V2 }, { R }) => V2 * exact.exp(-dS / (n * R)),
  },
  validity: 'Ideal gas, same temperature at start and end (any path, since S is a state function).',
  derivedFrom: ['isothermal-work', 'clausius-entropy'],
  examples: [
    {
      given: { n: 1, V1: 1, V2: 2 },
      expect: { dS: 5.763_146_321_643_979 },
      note: 'One mole doubling its volume: R ln 2',
      source: INDEPENDENT,
    },
  ],
  sample: (rng) => {
    const V1 = exact.exp(rng.uniform(exact.log(1e-4), exact.log(1)));
    return { V1, V2: V1 * exact.exp(rng.uniform(0.1, 2) * (rng.next() < 0.5 ? -1 : 1)) };
  },
});

export const clausiusEntropy = defineEquation({
  id: 'clausius-entropy',
  name: 'Entropy change of a reservoir',
  latex: '\\Delta S = \\frac{Q}{T}',
  description:
    'The macroscopic definition of entropy (Clausius), applied to a body whose temperature stays fixed.',
  unit: 2,
  symbols: {
    dS: { quantity: 'S', latex: '\\Delta S', name: 'Change in entropy', signed: true },
    Q: { quantity: 'Q', signed: true },
    T: 'T',
  },
  solve: {
    dS: ({ Q, T }) => Q / T,
    Q: ({ dS, T }) => dS * T,
    T: ({ dS, Q }) => Q / dS,
  },
  validity: 'Heat Q exchanged reversibly at constant temperature T (e.g. by a large reservoir).',
  examples: [
    {
      given: { Q: 300, T: 300 },
      expect: { dS: 1 },
      note: '300 J delivered to a reservoir at 300 K',
      source: 'Hand calculation',
    },
  ],
  sample: (rng) => ({ Q: rng.uniform(-1e3, 1e3) }),
});

export const carnotEfficiency = defineEquation({
  id: 'carnot-efficiency',
  name: 'Carnot efficiency',
  latex: '\\eta_C = 1 - \\frac{T_c}{T_h}',
  description: 'The largest efficiency any heat engine working between two reservoirs can have.',
  unit: 2,
  symbols: {
    eta: { quantity: 'eta', latex: '\\eta_C', name: 'Carnot efficiency' },
    Tc: { quantity: 'T', latex: 'T_c', name: 'Cold reservoir temperature' },
    Th: { quantity: 'T', latex: 'T_h', name: 'Hot reservoir temperature' },
  },
  solve: {
    eta: ({ Tc, Th }) => 1 - Tc / Th,
    Tc: ({ eta, Th }) => Th * (1 - eta),
    Th: ({ eta, Tc }) => Tc / (1 - eta),
  },
  validity: 'Reversible engine between two reservoirs. Real engines do worse (second law).',
  derivedFrom: ['clausius-entropy', 'first-law'],
  examples: [
    {
      given: { Th: 500, Tc: 300 },
      expect: { eta: 0.4 },
      note: 'Reservoirs at 500 K and 300 K',
      source: 'Hand calculation',
    },
  ],
  sample: (rng) => {
    const Tc = rng.uniform(50, 500);
    return { Tc, Th: Tc * rng.uniform(1.05, 10) };
  },
});

export const boltzmannEntropy = defineEquation({
  id: 'boltzmann-entropy',
  name: 'Boltzmann entropy',
  latex: 'S = k_B \\ln \\Omega',
  description: 'The microscopic meaning of entropy: the log of the number of microstates.',
  unit: 2,
  symbols: { S: 'S', Omega: 'Omega' },
  constants: ['k_B'],
  solve: {
    S: ({ Omega }, { k_B }) => k_B * exact.log(Omega),
    Omega: ({ S }, { k_B }) => exact.exp(S / k_B),
  },
  validity: 'Isolated system in equilibrium, all accessible microstates equally likely.',
  examples: [
    {
      given: { Omega: exact.pow(2, 100) },
      expect: { S: 9.569_929_616_929_08e-22 },
      note: '100 coins: 2¹⁰⁰ possible sequences',
      source: INDEPENDENT,
    },
  ],
  sample: (rng) => ({ Omega: exact.exp(rng.uniform(1, 600)) }),
});

export const idealGasInternalEnergy = defineEquation({
  id: 'ideal-gas-internal-energy',
  name: 'Internal energy of an ideal gas',
  latex: 'U = \\frac{f}{2}\\, n R T',
  description:
    'Each quadratic degree of freedom holds ½k_BT per particle on average (equipartition), so the energy of an ideal gas depends on its temperature alone.',
  unit: 2,
  symbols: { U: 'U', f: 'dof', n: 'n', T: 'T' },
  constants: ['R'],
  solve: {
    U: ({ f, n, T }, { R }) => (f / 2) * n * R * T,
    T: ({ U, f, n }, { R }) => (2 * U) / (f * n * R),
    n: ({ U, f, T }, { R }) => (2 * U) / (f * R * T),
    f: ({ U, n, T }, { R }) => (2 * U) / (n * R * T),
  },
  validity:
    'Ideal gas with temperature-independent degrees of freedom (no vibration frozen in or out).',
  derivedFrom: ['equipartition-translational-3d', 'ideal-gas-law'],
  examples: [
    {
      given: { f: 3, n: 1, T: 300 },
      expect: { U: 3741.508_178_168_958 },
      note: 'One mole of a monatomic gas at 300 K holds about 3.7 kJ',
      source: INDEPENDENT,
    },
  ],
  sample: (rng) => ({ f: rng.uniform(3, 7) }),
});

export const idealGasEntropyChange = defineEquation({
  id: 'ideal-gas-entropy-change',
  name: 'Entropy change of an ideal gas',
  latex: '\\Delta S = n C_{V,m} \\ln\\frac{T_2}{T_1} + n R \\ln\\frac{V_2}{V_1}',
  description:
    'Entropy is a state function: its change depends only on the end states, whatever path joins them.',
  unit: 2,
  symbols: {
    dS: { quantity: 'S', latex: '\\Delta S', name: 'Change in entropy', signed: true },
    n: 'n',
    Cv: { quantity: 'Cm', latex: 'C_{V,m}', name: 'Molar heat capacity at constant volume' },
    T1: { quantity: 'T', latex: 'T_1', name: 'Initial temperature' },
    T2: { quantity: 'T', latex: 'T_2', name: 'Final temperature' },
    V1: { quantity: 'V', latex: 'V_1', name: 'Initial volume' },
    V2: { quantity: 'V', latex: 'V_2', name: 'Final volume' },
  },
  constants: ['R'],
  solve: {
    dS: ({ n, Cv, T1, T2, V1, V2 }, { R }) =>
      n * Cv * exact.log(T2 / T1) + n * R * exact.log(V2 / V1),
    T2: ({ dS, n, Cv, T1, V1, V2 }, { R }) =>
      T1 * exact.exp((dS / n - R * exact.log(V2 / V1)) / Cv),
    T1: ({ dS, n, Cv, T2, V1, V2 }, { R }) =>
      T2 * exact.exp(-(dS / n - R * exact.log(V2 / V1)) / Cv),
    V2: ({ dS, n, Cv, T1, T2, V1 }, { R }) =>
      V1 * exact.exp((dS / n - Cv * exact.log(T2 / T1)) / R),
    V1: ({ dS, n, Cv, T1, T2, V2 }, { R }) =>
      V2 * exact.exp(-(dS / n - Cv * exact.log(T2 / T1)) / R),
    n: ({ dS, Cv, T1, T2, V1, V2 }, { R }) =>
      dS / (Cv * exact.log(T2 / T1) + R * exact.log(V2 / V1)),
    Cv: ({ dS, n, T1, T2, V1, V2 }, { R }) =>
      (dS / n - R * exact.log(V2 / V1)) / exact.log(T2 / T1),
  },
  validity:
    'Ideal gas with constant C_V; any process, reversible or not, between equilibrium states.',
  derivedFrom: ['clausius-entropy', 'first-law', 'ideal-gas-law'],
  examples: [
    {
      given: { n: 1, Cv: 12.471_693_927_229_86, T1: 300, T2: 600, V1: 0.01, V2: 0.01 },
      expect: { dS: 8.644_719_482_465_968 },
      note: 'Heating a mole of monatomic gas from 300 K to 600 K at constant volume',
      source: INDEPENDENT,
    },
    {
      given: { n: 1, Cv: 12.471_693_927_229_86, T1: 300, T2: 600, V1: 0.01, V2: 0.02 },
      expect: { dS: 14.407_865_804_109_946 },
      note: 'The same heating while the volume doubles',
      source: INDEPENDENT,
    },
  ],
  sample: (rng) => {
    const T1 = rng.uniform(100, 1000);
    const V1 = exact.exp(rng.uniform(exact.log(1e-4), exact.log(1)));
    return {
      T1,
      T2: T1 * exact.exp(rng.uniform(0.1, 1) * (rng.next() < 0.5 ? -1 : 1)),
      V1,
      V2: V1 * exact.exp(rng.uniform(0.1, 1) * (rng.next() < 0.5 ? -1 : 1)),
      Cv: rng.uniform(12, 30),
    };
  },
});

export const ottoEfficiency = defineEquation({
  id: 'otto-efficiency',
  name: 'Efficiency of the ideal Otto cycle',
  latex: '\\eta = 1 - r^{1 - \\gamma}',
  description:
    'A petrol engine idealised: the efficiency depends only on the compression ratio r = V_max/V_min and the gas.',
  unit: 2,
  symbols: {
    eta: { quantity: 'eta', name: 'Otto efficiency' },
    r: { quantity: 'ratio', name: 'Compression ratio V_max / V_min' },
    gamma: 'gamma',
  },
  solve: {
    eta: ({ r, gamma }) => 1 - exact.pow(r, 1 - gamma),
    r: ({ eta, gamma }) => exact.pow(1 - eta, 1 / (1 - gamma)),
    gamma: ({ eta, r }) => 1 - exact.log(1 - eta) / exact.log(r),
  },
  validity:
    'Air-standard cycle: ideal gas, reversible adiabats, heat added and removed at constant volume.',
  derivedFrom: ['adiabatic-relation', 'first-law'],
  examples: [
    {
      given: { r: 8, gamma: 1.4 },
      expect: { eta: 0.564_724_718_351_937_8 },
      note: 'A compression ratio of 8 with air',
      source: INDEPENDENT,
    },
  ],
  sample: (rng) => ({ r: rng.uniform(2, 20), gamma: rng.uniform(1.1, 1.7) }),
});

export const dieselEfficiency = defineEquation({
  id: 'diesel-efficiency',
  name: 'Efficiency of the ideal Diesel cycle',
  latex: '\\eta = 1 - \\frac{r_c^{\\gamma} - 1}{\\gamma\\,(r_c - 1)\\,r^{\\gamma - 1}}',
  description:
    'Fuel burns at constant pressure while the piston moves out, until the volume has grown by the cutoff ratio r_c.',
  unit: 2,
  symbols: {
    eta: { quantity: 'eta', name: 'Diesel efficiency' },
    r: { quantity: 'ratio', name: 'Compression ratio V_max / V_min' },
    rc: { quantity: 'ratio', latex: 'r_c', name: 'Cutoff ratio V₃ / V₂' },
    gamma: 'gamma',
  },
  solve: {
    eta: ({ r, rc, gamma }) =>
      1 - (exact.pow(rc, gamma) - 1) / (gamma * (rc - 1) * exact.pow(r, gamma - 1)),
    r: ({ eta, rc, gamma }) =>
      exact.pow((exact.pow(rc, gamma) - 1) / (gamma * (rc - 1) * (1 - eta)), 1 / (gamma - 1)),
  },
  validity:
    'Air-standard cycle: ideal gas, reversible adiabats, heat added at constant pressure and removed at constant volume.',
  derivedFrom: ['adiabatic-relation', 'first-law'],
  examples: [
    {
      given: { r: 18, rc: 2, gamma: 1.4 },
      expect: { eta: 0.631_577_531_443_777_9 },
      note: 'A typical diesel: compression 18, cutoff 2, air',
      source: INDEPENDENT,
    },
  ],
  sample: (rng) => ({
    r: rng.uniform(12, 24),
    rc: rng.uniform(1.2, 3),
    gamma: rng.uniform(1.25, 1.67),
  }),
});

export const braytonEfficiency = defineEquation({
  id: 'brayton-efficiency',
  name: 'Efficiency of the ideal Brayton cycle',
  latex: '\\eta = 1 - r_p^{(1 - \\gamma)/\\gamma}',
  description:
    'A gas turbine idealised: compress, heat at constant pressure, expand, cool at constant pressure. Only the pressure ratio matters.',
  unit: 2,
  symbols: {
    eta: { quantity: 'eta', name: 'Brayton efficiency' },
    rp: { quantity: 'ratio', latex: 'r_p', name: 'Pressure ratio P_max / P_min' },
    gamma: 'gamma',
  },
  solve: {
    eta: ({ rp, gamma }) => 1 - exact.pow(rp, (1 - gamma) / gamma),
    rp: ({ eta, gamma }) => exact.pow(1 - eta, gamma / (1 - gamma)),
    gamma: ({ eta, rp }) => 1 / (1 + exact.log(1 - eta) / exact.log(rp)),
  },
  validity:
    'Air-standard cycle: ideal gas, reversible adiabats, heat exchanged at constant pressure.',
  derivedFrom: ['adiabatic-relation', 'first-law'],
  examples: [
    {
      given: { rp: 10, gamma: 1.4 },
      expect: { eta: 0.482_052_532_076_878_8 },
      note: 'A pressure ratio of 10 with air',
      source: INDEPENDENT,
    },
  ],
  sample: (rng) => ({ rp: rng.uniform(2, 40), gamma: rng.uniform(1.1, 1.7) }),
});

export const refrigeratorCop = defineEquation({
  id: 'refrigerator-cop',
  name: 'Best possible coefficient of performance of a refrigerator',
  latex: '\\mathrm{COP}_R = \\frac{T_c}{T_h - T_c}',
  description:
    'Heat pulled out of the cold space per joule of work, for a reversible (Carnot) refrigerator. Real ones do worse.',
  unit: 2,
  symbols: {
    COP: { quantity: 'COP', latex: '\\mathrm{COP}_R', name: 'Refrigerator COP (Carnot limit)' },
    Tc: { quantity: 'T', latex: 'T_c', name: 'Cold space temperature' },
    Th: { quantity: 'T', latex: 'T_h', name: 'Warm surroundings temperature' },
  },
  solve: {
    COP: ({ Tc, Th }) => Tc / (Th - Tc),
    Tc: ({ COP, Th }) => (COP * Th) / (1 + COP),
    Th: ({ COP, Tc }) => Tc * (1 + 1 / COP),
  },
  validity: 'Reversible cycle between two reservoirs; an upper bound for any refrigerator.',
  derivedFrom: ['carnot-efficiency'],
  examples: [
    {
      given: { Tc: 255, Th: 300 },
      expect: { COP: 5.666_666_666_666_667 },
      note: 'A freezer at −18 °C in a 27 °C kitchen',
      source: 'Hand calculation: 255/45',
    },
  ],
  sample: (rng) => {
    const Tc = rng.uniform(50, 400);
    return { Tc, Th: Tc * rng.uniform(1.02, 4) };
  },
});

export const heatPumpCop = defineEquation({
  id: 'heat-pump-cop',
  name: 'Best possible coefficient of performance of a heat pump',
  latex: '\\mathrm{COP}_{HP} = \\frac{T_h}{T_h - T_c}',
  description:
    'Heat delivered to the warm space per joule of work, for a reversible heat pump. Always more than 1.',
  unit: 2,
  symbols: {
    COP: { quantity: 'COP', latex: '\\mathrm{COP}_{HP}', name: 'Heat pump COP (Carnot limit)' },
    Th: { quantity: 'T', latex: 'T_h', name: 'Warm space temperature' },
    Tc: { quantity: 'T', latex: 'T_c', name: 'Cold outside temperature' },
  },
  solve: {
    COP: ({ Tc, Th }) => Th / (Th - Tc),
    Th: ({ COP, Tc }) => (COP * Tc) / (COP - 1),
    Tc: ({ COP, Th }) => Th * (1 - 1 / COP),
  },
  validity: 'Reversible cycle between two reservoirs; an upper bound for any heat pump.',
  derivedFrom: ['carnot-efficiency'],
  examples: [
    {
      given: { Th: 300, Tc: 270 },
      expect: { COP: 10 },
      note: 'Heating a house to 27 °C from −3 °C outside',
      source: 'Hand calculation: 300/30',
    },
  ],
  sample: (rng) => {
    const Tc = rng.uniform(50, 400);
    return { Tc, Th: Tc * rng.uniform(1.02, 4) };
  },
});

export const einsteinMultiplicity = defineEquation({
  id: 'einstein-multiplicity',
  name: 'Multiplicity of an Einstein solid',
  latex: '\\Omega = \\frac{(q + N - 1)!}{q!\\,(N - 1)!}',
  description:
    'The number of ways to share q identical quanta among N oscillators: arrange q dots and N − 1 dividers in a row.',
  unit: 2,
  symbols: {
    Omega: 'Omega',
    q: { quantity: 'num', latex: 'q', name: 'Number of energy quanta' },
    N: { quantity: 'N', name: 'Number of oscillators' },
  },
  solve: {
    // Through the gamma function, so solving for N or q numerically sees a smooth curve.
    Omega: ({ q, N }) => exact.exp(lnOmegaEinstein(q, N)),
    // Ω grows with N (for q > 0) and with q (for N > 1): bisect on ln Ω.
    N: ({ Omega, q }) => invertIncreasing((N) => lnOmegaEinstein(q, N), exact.log(Omega), 1, 1e12),
    q: ({ Omega, N }) =>
      invertIncreasing((q) => lnOmegaEinstein(q, N), exact.log(Omega), 1e-9, 1e12),
  },
  validity:
    'Identical, independent quantum oscillators with equally spaced levels (Einstein model).',
  examples: [
    {
      given: { q: 3, N: 3 },
      expect: { Omega: 10 },
      note: 'Three quanta in three oscillators: the textbook table',
      source: 'Hand count',
    },
    {
      given: { q: 50, N: 50 },
      expect: { Omega: 5.044_567_227_278_209e28 },
      rtol: 1e-9,
      note: '50 quanta in 50 oscillators: C(99, 50)',
      source: 'Exact integer C(99, 50) = 50445672272782096667406248628',
    },
  ],
  sample: (rng) => ({ q: 1 + rng.int(40), N: 2 + rng.int(40) }),
});

export const freeExpansionEntropy = defineEquation({
  id: 'free-expansion-entropy',
  name: 'Entropy gained in a free expansion',
  latex: '\\Delta S = N k_B \\ln\\frac{V_2}{V_1}',
  description:
    'A gas let into more room, with no work and no heat: each particle has V₂/V₁ times as many places to be, so Ω grows by (V₂/V₁)^N.',
  unit: 2,
  symbols: {
    dS: { quantity: 'S', latex: '\\Delta S', name: 'Change in entropy' },
    N: 'N',
    V1: { quantity: 'V', latex: 'V_1', name: 'Initial volume' },
    V2: { quantity: 'V', latex: 'V_2', name: 'Final volume' },
  },
  constants: ['k_B'],
  solve: {
    dS: ({ N, V1, V2 }, { k_B }) => N * k_B * exact.log(V2 / V1),
    N: ({ dS, V1, V2 }, { k_B }) => dS / (k_B * exact.log(V2 / V1)),
    V2: ({ dS, N, V1 }, { k_B }) => V1 * exact.exp(dS / (N * k_B)),
    V1: ({ dS, N, V2 }, { k_B }) => V2 * exact.exp(-dS / (N * k_B)),
  },
  validity:
    'Ideal gas, initial and final equilibrium states at the same temperature. In 2D, read V as area.',
  derivedFrom: ['boltzmann-entropy'],
  examples: [
    {
      given: { N: 1000, V1: 1e-3, V2: 2e-3 },
      expect: { dS: 9.569_929_616_929_08e-21 },
      note: 'A thousand particles doubling their volume',
      source: INDEPENDENT,
    },
  ],
  sample: (rng) => {
    const V1 = exact.exp(rng.uniform(exact.log(1e-4), exact.log(1)));
    return { V1, V2: V1 * exact.exp(rng.uniform(0.1, 2)), N: exact.exp(rng.uniform(1, 50)) };
  },
});

export const mixingEntropy = defineEquation({
  id: 'mixing-entropy',
  name: 'Entropy of mixing two ideal gases',
  latex: '\\Delta S = -N k_B\\,\\big(x \\ln x + (1 - x) \\ln(1 - x)\\big)',
  description:
    'Two different gases at the same temperature and pressure, once the wall between them goes: each spreads into the other’s volume.',
  unit: 2,
  symbols: {
    dS: { quantity: 'S', latex: '\\Delta S', name: 'Entropy of mixing' },
    N: { quantity: 'N', name: 'Total number of particles' },
    x: { quantity: 'prob', latex: 'x', name: 'Fraction of particles of the first gas' },
  },
  constants: ['k_B'],
  solve: {
    dS: ({ N, x }, { k_B }) => -N * k_B * (x * exact.log(x) + (1 - x) * exact.log(1 - x)),
    N: ({ dS, x }, { k_B }) => -dS / (k_B * (x * exact.log(x) + (1 - x) * exact.log(1 - x))),
  },
  validity:
    'Ideal gases of different kinds, same temperature and pressure. Identical gases do not mix in this sense (Gibbs paradox): ΔS = 0.',
  derivedFrom: ['free-expansion-entropy'],
  examples: [
    {
      given: { N: 100, x: 0.5 },
      expect: { dS: 9.569_929_616_929_08e-22 },
      note: 'Equal amounts: k_B ln 2 per particle',
      source: INDEPENDENT,
    },
  ],
  sample: (rng) => ({ x: rng.uniform(0.05, 0.45), N: exact.exp(rng.uniform(1, 50)) }),
});

/** Unit 2 equations in teaching order. */
export const UNIT2_EQUATIONS = [
  equilibriumTemperature,
  conductionHeatFlow,
  thermalRelaxationTime,
  firstLaw,
  idealGasInternalEnergy,
  isothermalWork,
  mayerRelation,
  heatCapacityRatio,
  adiabaticRelation,
  clausiusEntropy,
  isothermalEntropyChange,
  idealGasEntropyChange,
  boltzmannEntropy,
  einsteinMultiplicity,
  freeExpansionEntropy,
  mixingEntropy,
  carnotEfficiency,
  ottoEfficiency,
  dieselEfficiency,
  braytonEfficiency,
  refrigeratorCop,
  heatPumpCop,
] as const;
