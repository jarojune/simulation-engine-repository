/**
 * Unit 2: The laws of thermodynamics.
 * Sign convention (decisions D7): W is work done ON the system, so ΔU = Q + W.
 */

import { defineEquation } from './define';

const INDEPENDENT = 'Computed independently from the SI defining constants';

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
    W: ({ n, T, V1, V2 }, { R }) => -n * R * T * Math.log(V2 / V1),
    n: ({ W, T, V1, V2 }, { R }) => -W / (R * T * Math.log(V2 / V1)),
    T: ({ W, n, V1, V2 }, { R }) => -W / (n * R * Math.log(V2 / V1)),
    V2: ({ W, n, T, V1 }, { R }) => V1 * Math.exp(-W / (n * R * T)),
    V1: ({ W, n, T, V2 }, { R }) => V2 * Math.exp(W / (n * R * T)),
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
    const V1 = Math.exp(rng.uniform(Math.log(1e-4), Math.log(1)));
    return { V1, V2: V1 * Math.exp(rng.uniform(-2, 2)) };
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
    P2: ({ P1, V1, V2, gamma }) => P1 * Math.pow(V1 / V2, gamma),
    P1: ({ P2, V1, V2, gamma }) => P2 * Math.pow(V2 / V1, gamma),
    V2: ({ P1, V1, P2, gamma }) => V1 * Math.pow(P1 / P2, 1 / gamma),
    V1: ({ P1, P2, V2, gamma }) => V2 * Math.pow(P2 / P1, 1 / gamma),
    gamma: ({ P1, V1, P2, V2 }) => Math.log(P2 / P1) / Math.log(V1 / V2),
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
    const V1 = Math.exp(rng.uniform(Math.log(1e-4), Math.log(1)));
    return { V1, V2: V1 * Math.exp(rng.uniform(0.1, 1.5) * (rng.next() < 0.5 ? -1 : 1)) };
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
    dS: ({ n, V1, V2 }, { R }) => n * R * Math.log(V2 / V1),
    n: ({ dS, V1, V2 }, { R }) => dS / (R * Math.log(V2 / V1)),
    V2: ({ dS, n, V1 }, { R }) => V1 * Math.exp(dS / (n * R)),
    V1: ({ dS, n, V2 }, { R }) => V2 * Math.exp(-dS / (n * R)),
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
    const V1 = Math.exp(rng.uniform(Math.log(1e-4), Math.log(1)));
    return { V1, V2: V1 * Math.exp(rng.uniform(0.1, 2) * (rng.next() < 0.5 ? -1 : 1)) };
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
    S: ({ Omega }, { k_B }) => k_B * Math.log(Omega),
    Omega: ({ S }, { k_B }) => Math.exp(S / k_B),
  },
  validity: 'Isolated system in equilibrium, all accessible microstates equally likely.',
  examples: [
    {
      given: { Omega: 2 ** 100 },
      expect: { S: 9.569_929_616_929_08e-22 },
      note: '100 coins: 2¹⁰⁰ possible sequences',
      source: INDEPENDENT,
    },
  ],
  sample: (rng) => ({ Omega: Math.exp(rng.uniform(1, 600)) }),
});

/** Unit 2 equations in teaching order. */
export const UNIT2_EQUATIONS = [
  equilibriumTemperature,
  conductionHeatFlow,
  thermalRelaxationTime,
  firstLaw,
  isothermalWork,
  mayerRelation,
  heatCapacityRatio,
  adiabaticRelation,
  clausiusEntropy,
  isothermalEntropyChange,
  boltzmannEntropy,
  carnotEfficiency,
] as const;
