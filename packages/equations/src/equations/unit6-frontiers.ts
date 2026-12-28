/**
 * Unit 6: Frontiers — entropy production, fluctuations, information, real-fluid cycles.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { defineEquation, exact } from '@simengr/kernel';
import { brent } from '@simengr/kernel';

const MPMATH = 'Computed independently with mpmath (40 digits) from CODATA 2022 / SI values';
const COOLPROP = 'Enthalpies from CoolProp 8.1 (IAPWS-95 water, R134a), rounded; ratio by hand';

// --- Entropy production -------------------------------------------------------------------

export const entropyProductionRate = defineEquation({
  id: 'entropy-production-rate',
  name: 'Entropy production by heat flow',
  latex: '\\dot S_{\\mathrm{gen}} = \\frac{\\dot Q}{T_c} - \\frac{\\dot Q}{T_h}',
  description:
    'Heat Q̇ leaving a reservoir at T_h removes entropy Q̇/T_h; arriving at T_c it adds Q̇/T_c. The difference is created by the flow itself, and it is positive whenever heat runs downhill. In a steady state the conductor in between stores nothing, so all of it is exported.',
  unit: 6,
  symbols: {
    S: { quantity: 'Sdot', latex: '\\dot S_{\\mathrm{gen}}', name: 'Entropy production rate' },
    Q: { quantity: 'Qdot', latex: '\\dot Q', name: 'Heat flow rate' },
    Tc: { quantity: 'T', latex: 'T_c', name: 'Cold reservoir temperature' },
    Th: { quantity: 'T', latex: 'T_h', name: 'Hot reservoir temperature' },
  },
  solve: {
    S: ({ Q, Tc, Th }) => Q * (1 / Tc - 1 / Th),
    Q: ({ S, Tc, Th }) => S / (1 / Tc - 1 / Th),
    Tc: ({ S, Q, Th }) => 1 / (S / Q + 1 / Th),
    Th: ({ S, Q, Tc }) => 1 / (1 / Tc - S / Q),
  },
  validity: 'Heat flowing between two reservoirs at fixed temperatures, through anything.',
  derivedFrom: ['clausius-entropy'],
  examples: [
    {
      given: { Q: 100, Th: 400, Tc: 300 },
      expect: { S: 1 / 12 },
      note: '100 W through a wall from 400 K to 300 K creates 0.083 W/K',
      source: MPMATH,
    },
  ],
  sample: (rng) => {
    const Tc = rng.uniform(100, 1000);
    return {
      Tc,
      Th: Tc * rng.uniform(1.05, 4),
      Q: exact.exp(rng.uniform(exact.log(1e-3), exact.log(1e4))),
    };
  },
});

// --- Fluctuation theorems -----------------------------------------------------------------

export const jarzynskiEquality = defineEquation({
  id: 'jarzynski-equality',
  name: 'Jarzynski equality',
  latex: '\\Delta F = -k_B T \\ln \\langle e^{-W/k_B T} \\rangle',
  description:
    'Repeat a process many times, however fast, starting each run in equilibrium. The exponential average of the work done gives the free-energy difference exactly, although the plain average ⟨W⟩ exceeds it. Rare runs with W < ΔF carry the average.',
  unit: 6,
  symbols: {
    dF: { quantity: 'Fhelm', latex: '\\Delta F', name: 'Free-energy difference', signed: true },
    T: 'T',
    X: {
      quantity: 'num',
      latex: '\\langle e^{-W/k_B T} \\rangle',
      name: 'Exponential average of the work',
    },
  },
  constants: ['k_B'],
  solve: {
    dF: ({ T, X }, { k_B }) => -k_B * T * exact.log(X),
    X: ({ dF, T }, { k_B }) => exact.exp(-dF / (k_B * T)),
    T: ({ dF, X }, { k_B }) => -dF / (k_B * exact.log(X)),
  },
  validity:
    'Any process driven by an external parameter, from equilibrium at temperature T; the system stays in contact with a bath at T.',
  examples: [
    {
      given: { T: 300, X: 0.25 },
      expect: { dF: 5.741_957_770_157_448e-21 },
      note: 'An average of e^{−W/kT} of 1/4 means ΔF = kT ln 4 ≈ 1.39 kT',
      source: MPMATH,
    },
  ],
  sample: (rng) => ({ T: rng.uniform(1, 1000), X: exact.exp(rng.uniform(-8, 8)) }),
  references: ['C. Jarzynski, Phys. Rev. Lett. 78, 2690 (1997)'],
});

export const crooksTheorem = defineEquation({
  id: 'crooks-theorem',
  name: 'Crooks fluctuation theorem',
  latex: '\\frac{P_F(W)}{P_R(-W)} = e^{(W - \\Delta F)/k_B T}',
  description:
    'Compare how often the forward process costs work W with how often the reversed process yields it back. The ratio grows exponentially with the dissipated work W − ΔF, so the two work histograms cross exactly at W = ΔF.',
  unit: 6,
  symbols: {
    r: {
      quantity: 'ratio',
      latex: '\\frac{P_F(W)}{P_R(-W)}',
      name: 'Forward over reverse probability density',
    },
    W: { quantity: 'W', latex: 'W', name: 'Work done in the forward process', signed: true },
    dF: { quantity: 'Fhelm', latex: '\\Delta F', name: 'Free-energy difference', signed: true },
    T: 'T',
  },
  constants: ['k_B'],
  solve: {
    r: ({ W, dF, T }, { k_B }) => exact.exp((W - dF) / (k_B * T)),
    W: ({ r, dF, T }, { k_B }) => dF + k_B * T * exact.log(r),
    dF: ({ r, W, T }, { k_B }) => W - k_B * T * exact.log(r),
    T: ({ r, W, dF }, { k_B }) => (W - dF) / (k_B * exact.log(r)),
  },
  validity: 'Time-reversal symmetric microscopic dynamics, both processes starting in equilibrium.',
  derivedFrom: ['boltzmann-factor'],
  examples: [
    {
      given: { W: 5e-21, dF: 2e-21, T: 300 },
      expect: { r: 2.063_280_210_561_512 },
      note: 'Dissipating 0.72 kT makes the forward work twice as likely as its reverse',
      source: MPMATH,
    },
  ],
  sample: (rng) => {
    const T = rng.uniform(1, 1000);
    const kT = 1.380649e-23 * T;
    const dF = rng.uniform(-5, 5) * kT;
    let dW = rng.uniform(-6, 6);
    if (Math.abs(dW) < 0.05) dW = 0.5;
    return { T, dF, W: dF + dW * kT };
  },
  references: ['G. E. Crooks, Phys. Rev. E 60, 2721 (1999)'],
});

// --- Information ---------------------------------------------------------------------------

export const landauerBound = defineEquation({
  id: 'landauer-bound',
  name: 'Landauer’s bound',
  latex: 'W_{\\min} = N k_B T \\ln 2',
  description:
    'Erasing N bits of memory — resetting them to a known state whatever they held — costs at least N k_B T ln 2 of work, released as heat. Reading a bit can be free; forgetting it cannot.',
  unit: 6,
  symbols: {
    W: { quantity: 'W', latex: 'W_{\\min}', name: 'Minimum work to erase' },
    N: 'bits',
    T: 'T',
  },
  constants: ['k_B'],
  solve: {
    W: ({ N, T }, { k_B }) => N * k_B * T * Math.LN2,
    N: ({ W, T }, { k_B }) => W / (k_B * T * Math.LN2),
    T: ({ W, N }, { k_B }) => W / (N * k_B * Math.LN2),
  },
  validity:
    'Logically irreversible erasure of N bits, each equally likely to be 0 or 1, into a bath at T.',
  derivedFrom: ['boltzmann-entropy'],
  examples: [
    {
      given: { N: 1, T: 300 },
      expect: { W: 2.870_978_885_078_724e-21 },
      note: 'One bit at room temperature: 2.9 zJ, about 0.018 eV',
      source: MPMATH,
    },
  ],
  references: ['R. Landauer, IBM J. Res. Dev. 5, 183 (1961)'],
});

export const szilardWork = defineEquation({
  id: 'szilard-work',
  name: 'Work from a Szilard engine',
  latex: 'W = -\\left( f \\ln(f) + (1 - f) \\ln(1 - f) \\right) k_B T',
  description:
    'One molecule, a partition slid in at a fraction f of the box, a look to see which side it is on, then an isothermal expansion of that side. The average work per cycle equals k_BT times the information the look delivered: at most k_BT ln 2, for f = ½.',
  unit: 6,
  symbols: {
    W: { quantity: 'W', latex: 'W', name: 'Average work per cycle' },
    T: 'T',
    f: { quantity: 'prob', latex: 'f', name: 'Fraction of the box left of the partition (≤ ½)' },
  },
  constants: ['k_B'],
  solve: {
    W: ({ T, f }, { k_B }) => -k_B * T * (f * exact.log(f) + (1 - f) * exact.log(1 - f)),
    T: ({ W, f }, { k_B }) => -W / (k_B * (f * exact.log(f) + (1 - f) * exact.log(1 - f))),
    f: ({ W, T }, { k_B }) => {
      const H = W / (k_B * T);
      const g = (f: number) => -(f * exact.log(f) + (1 - f) * exact.log(1 - f)) - H;
      return brent(g, 1e-15, 0.5).root;
    },
  },
  validity: 'An ideal one-molecule gas, a frictionless partition and a perfect measurement; f ≤ ½.',
  derivedFrom: ['landauer-bound'],
  examples: [
    {
      given: { T: 300, f: 0.25 },
      expect: { W: 2.329_162_365_248_439e-21 },
      note: 'An off-centre partition yields 0.81 bit per look, so 81 % of kT ln 2',
      source: MPMATH,
    },
  ],
  sample: (rng) => ({ T: rng.uniform(1, 1000), f: rng.uniform(0.01, 0.49) }),
  references: ['L. Szilard, Z. Phys. 53, 840 (1929)'],
});

// --- Real-fluid cycles ---------------------------------------------------------------------

export const vapourQuality = defineEquation({
  id: 'vapour-quality',
  name: 'Quality of a liquid–vapour mixture',
  latex: 'x = \\frac{h - h_f}{h_g - h_f}',
  description:
    'Inside the dome a boiling fluid is a mixture of saturated liquid (h_f) and saturated vapour (h_g) at the same temperature and pressure. Its enthalpy lies between them in proportion to the vapour fraction x; entropy and volume mix the same way.',
  unit: 6,
  symbols: {
    x: 'quality',
    h: { quantity: 'hspec', latex: 'h', name: 'Specific enthalpy of the mixture' },
    hf: { quantity: 'hspec', latex: 'h_f', name: 'Saturated liquid enthalpy' },
    hg: { quantity: 'hspec', latex: 'h_g', name: 'Saturated vapour enthalpy' },
  },
  solve: {
    x: ({ h, hf, hg }) => (h - hf) / (hg - hf),
    h: ({ x, hf, hg }) => hf + x * (hg - hf),
    hf: ({ x, h, hg }) => (h - x * hg) / (1 - x),
    hg: ({ x, h, hf }) => hf + (h - hf) / x,
  },
  validity: 'Saturated mixtures (0 ≤ x ≤ 1) in equilibrium.',
  examples: [
    {
      given: { h: 2_130_200, hf: 191_800, hg: 2_583_900 },
      expect: { x: 0.810_334_016_136_449_1 },
      note: 'Steam leaving an ideal turbine at 10 kPa is 81 % vapour',
      source: COOLPROP,
    },
  ],
  sample: (rng) => {
    const hf = rng.uniform(1e4, 1e6);
    const hg = hf + rng.uniform(2e5, 2.5e6);
    return { hf, hg, x: rng.uniform(0.02, 0.98) };
  },
});

export const turbineEfficiency = defineEquation({
  id: 'isentropic-efficiency',
  name: 'Isentropic efficiency of a turbine',
  latex: '\\eta_t = \\frac{h_3 - h_4}{h_3 - h_{4s}}',
  description:
    'A real turbine delivers less work than an ideal one expanding at constant entropy to the same pressure. Friction and turbulence leave the exhaust hotter (h_4 > h_{4s}).',
  unit: 6,
  symbols: {
    eta: { quantity: 'eta', latex: '\\eta_t', name: 'Isentropic efficiency' },
    h3: { quantity: 'hspec', latex: 'h_3', name: 'Inlet enthalpy' },
    h4: { quantity: 'hspec', latex: 'h_4', name: 'Actual exit enthalpy' },
    h4s: { quantity: 'hspec', latex: 'h_{4s}', name: 'Exit enthalpy of the ideal expansion' },
  },
  solve: {
    eta: ({ h3, h4, h4s }) => (h3 - h4) / (h3 - h4s),
    h4: ({ eta, h3, h4s }) => h3 - eta * (h3 - h4s),
    h3: ({ eta, h4, h4s }) => (h4 - eta * h4s) / (1 - eta),
    h4s: ({ eta, h3, h4 }) => h3 - (h3 - h4) / eta,
  },
  validity: 'Adiabatic steady-flow expansion; kinetic and potential energy changes neglected.',
  examples: [
    {
      given: { eta: 0.85, h3: 3_399_500, h4s: 2_130_200 },
      expect: { h4: 2_320_595 },
      note: 'Steam at 8 MPa, 500 °C through an 85 % turbine to 10 kPa',
      source: COOLPROP,
    },
  ],
  sample: (rng) => {
    const h4s = rng.uniform(1e6, 2.5e6);
    return { h4s, h3: h4s + rng.uniform(1e5, 1.5e6), eta: rng.uniform(0.5, 0.95) };
  },
});

export const rankineEfficiency = defineEquation({
  id: 'rankine-efficiency',
  name: 'Efficiency of a Rankine cycle',
  latex: '\\eta = \\frac{w_t - w_p}{q_{\\mathrm{in}}}',
  description:
    'A steam power plant pumps water to boiler pressure, boils and superheats it, expands it through a turbine and condenses it. Net work per kilogram over heat in per kilogram; all three come from enthalpy differences.',
  unit: 6,
  symbols: {
    eta: 'eta',
    wt: { quantity: 'qspec', latex: 'w_t', name: 'Turbine work per kilogram' },
    wp: { quantity: 'qspec', latex: 'w_p', name: 'Pump work per kilogram' },
    qin: {
      quantity: 'qspec',
      latex: 'q_{\\mathrm{in}}',
      name: 'Heat added in the boiler per kilogram',
    },
  },
  solve: {
    eta: ({ wt, wp, qin }) => (wt - wp) / qin,
    wt: ({ eta, wp, qin }) => eta * qin + wp,
    wp: ({ eta, wt, qin }) => wt - eta * qin,
    qin: ({ eta, wt, wp }) => (wt - wp) / eta,
  },
  validity: 'Steady flow; heat enters only in the boiler; kinetic energy changes neglected.',
  derivedFrom: ['first-law'],
  examples: [
    {
      given: { wt: 1_269_300, wp: 8_060, qin: 3_199_600 },
      expect: { eta: 0.394_186_773_346_668_3 },
      note: 'Ideal cycle, 8 MPa and 500 °C to 10 kPa: 39 %, against Carnot’s 58 %',
      source: COOLPROP,
    },
  ],
  sample: (rng) => {
    const qin = rng.uniform(1e6, 3.5e6);
    const wt = qin * rng.uniform(0.2, 0.45);
    return { qin, wt, wp: wt * rng.uniform(0.002, 0.05) };
  },
});

export const vaporCompressionCop = defineEquation({
  id: 'vapor-compression-cop',
  name: 'COP of a vapour-compression refrigerator',
  latex: '\\mathrm{COP} = \\frac{h_1 - h_4}{h_2 - h_1}',
  description:
    'Refrigerant evaporates in the cold space (4 → 1), taking h_1 − h_4 per kilogram, and the compressor (1 → 2) spends h_2 − h_1 on it. The expansion valve does no work: h_4 = h_3.',
  unit: 6,
  symbols: {
    COP: 'COP',
    h1: { quantity: 'hspec', latex: 'h_1', name: 'Compressor inlet enthalpy' },
    h2: { quantity: 'hspec', latex: 'h_2', name: 'Compressor exit enthalpy' },
    h4: { quantity: 'hspec', latex: 'h_4', name: 'Evaporator inlet enthalpy' },
  },
  solve: {
    COP: ({ h1, h2, h4 }) => (h1 - h4) / (h2 - h1),
    h1: ({ COP, h2, h4 }) => (COP * h2 + h4) / (COP + 1),
    h2: ({ COP, h1, h4 }) => h1 + (h1 - h4) / COP,
    h4: ({ COP, h1, h2 }) => h1 - COP * (h2 - h1),
  },
  validity: 'Steady flow; the expansion valve is adiabatic; kinetic energy changes neglected.',
  derivedFrom: ['refrigerator-cop'],
  examples: [
    {
      given: { h1: 392_700, h2: 426_500, h4: 256_400 },
      expect: { COP: 4.032_544_378_698_225 },
      note: 'R134a between −10 °C and 40 °C with an ideal compressor',
      source: COOLPROP,
    },
  ],
  sample: (rng) => {
    const h4 = rng.uniform(1.5e5, 3e5);
    const h1 = h4 + rng.uniform(5e4, 2e5);
    return { h4, h1, h2: h1 + rng.uniform(1e4, 1e5) };
  },
});

/** Unit 6 equations in teaching order. */
export const UNIT6_EQUATIONS = [
  entropyProductionRate,
  jarzynskiEquality,
  crooksTheorem,
  landauerBound,
  szilardWork,
  vapourQuality,
  turbineEfficiency,
  rankineEfficiency,
  vaporCompressionCop,
] as const;
