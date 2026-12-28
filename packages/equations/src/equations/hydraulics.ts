/**
 * Pipe hydraulics (phase 5, step 4): the head-loss laws of full pipes, in their textbook SI
 * forms. `pipe-network` uses EPANET's versions of the same laws, in `models/head-loss`; the
 * claims in models/head-loss.test.ts compare the two.
 *
 * These are toolkit equations (unit 0), not part of thermo-explore's curriculum. Head loss is
 * a head, so a length; flows are volumetric. Hazen–Williams C is a pure number and the
 * constant k_HW carries the formula's units, as engineers quote it; Manning's n carries
 * s/m^(1/3), so its SI coefficient is 1.
 */

import { defineEquation, type Rng, exact } from '@simengr/kernel';

const INDEPENDENT = 'Computed independently in double precision from the formula';

/** Log-uniform draw from [lo, hi]. */
const logUniform = (rng: Rng, lo: number, hi: number) =>
  exact.exp(rng.uniform(exact.log(lo), exact.log(hi)));

/** A pipe: length 1 m to 10 km, diameter 1 cm to 2 m. */
const samplePipe = (rng: Rng) => ({ L: logUniform(rng, 1, 1e4), D: logUniform(rng, 0.01, 2) });

/** Colebrook–White's f for Re and ε/D, by fixed-point iteration (for sampling only). */
function colebrookF(re: number, rel: number): number {
  let f = 0.02;
  for (let i = 0; i < 60; i++) {
    const x = -2 * exact.log10(rel / 3.7 + 2.51 / (re * Math.sqrt(f)));
    f = 1 / (x * x);
  }
  return f;
}

const HEAD_LOSS = { quantity: 'head', latex: 'h', name: 'Head loss' } as const;
const PIPE_LENGTH = { quantity: 'L', name: 'Pipe length' } as const;

export const reynoldsPipe = defineEquation({
  id: 'reynolds-pipe',
  name: 'Reynolds number of a full pipe',
  latex: '\\mathrm{Re} = \\frac{4 Q}{\\pi D \\nu}',
  description:
    'Inertial over viscous forces for flow Q in a pipe of diameter D: v D/ν with v = 4Q/(πD²).',
  unit: 0,
  symbols: { Re: 'Re', Q: 'qflow', D: 'dpipe', nu: 'nuKin' },
  solve: {
    Re: ({ Q, D, nu }) => (4 * Q) / (Math.PI * D * nu),
    Q: ({ Re, D, nu }) => (Re * Math.PI * D * nu) / 4,
    D: ({ Re, Q, nu }) => (4 * Q) / (Math.PI * Re * nu),
    nu: ({ Re, Q, D }) => (4 * Q) / (Math.PI * Re * D),
  },
  validity: 'A pipe of circular section flowing full; Q is the magnitude of the flow.',
  examples: [
    {
      given: { Q: 0.01, D: 0.1, nu: 1e-6 },
      expect: { Re: 127323.95447351626 },
      note: '10 L/s of water at 20 °C in a 100 mm pipe: turbulent',
      source: INDEPENDENT,
    },
  ],
  references: ['O. Reynolds, Phil. Trans. R. Soc. 174, 935 (1883)'],
});

export const darcyWeisbach = defineEquation({
  id: 'darcy-weisbach',
  name: 'Darcy–Weisbach head loss',
  latex: 'h = \\frac{8 f L Q^2}{\\pi^2 g_n D^5}',
  description:
    'Head lost to wall friction along a full pipe: f (L/D) v²/(2g), written with the flow Q.',
  unit: 0,
  symbols: { h: HEAD_LOSS, f: 'fDarcy', L: PIPE_LENGTH, Q: 'qflow', D: 'dpipe' },
  constants: ['g_n'],
  solve: {
    h: ({ f, L, Q, D }, { g_n }) => (8 * f * L * Q * Q) / (Math.PI ** 2 * g_n * exact.pow(D, 5)),
    f: ({ h, L, Q, D }, { g_n }) => (h * Math.PI ** 2 * g_n * exact.pow(D, 5)) / (8 * L * Q * Q),
    L: ({ h, f, Q, D }, { g_n }) => (h * Math.PI ** 2 * g_n * exact.pow(D, 5)) / (8 * f * Q * Q),
    Q: ({ h, f, L, D }, { g_n }) =>
      Math.sqrt((h * Math.PI ** 2 * g_n * exact.pow(D, 5)) / (8 * f * L)),
    D: ({ h, f, L, Q }, { g_n }) =>
      exact.pow((8 * f * L * Q * Q) / (Math.PI ** 2 * g_n * h), 1 / 5),
  },
  validity:
    'Any fluid and any regime, given the friction factor f for the flow’s Reynolds number and the wall’s roughness. EPANET uses g = 32.2 ft/s² (models/head-loss).',
  examples: [
    {
      given: { f: 0.02, L: 100, Q: 0.01, D: 0.1 },
      expect: { h: 1.6531016588512941 },
      note: '10 L/s through 100 m of 100 mm pipe with f = 0.02 loses about 1.65 m',
      source: INDEPENDENT,
    },
  ],
  sample: (rng) => samplePipe(rng),
  references: [
    'H. Darcy, Recherches expérimentales relatives au mouvement de l’eau dans les tuyaux (1857)',
    'L. A. Rossman et al., EPANET 2.2 User Manual, EPA/600/R-20/133 (2020), §3.1',
  ],
});

export const laminarFrictionFactor = defineEquation({
  id: 'laminar-friction-factor',
  name: 'Friction factor of laminar pipe flow',
  latex: 'f = \\frac{64}{\\mathrm{Re}}',
  unit: 0,
  symbols: { f: 'fDarcy', Re: 'Re' },
  solve: {
    f: ({ Re }) => 64 / Re,
    Re: ({ f }) => 64 / f,
  },
  validity: 'Laminar flow in a full pipe, Re below about 2000; independent of roughness.',
  derivedFrom: ['darcy-weisbach'],
  examples: [
    {
      given: { Re: 1000 },
      expect: { f: 0.064 },
      note: 'At Re = 1000 the friction factor is 0.064',
      source: 'Hand calculation: 64/1000',
    },
  ],
  sample: (rng) => ({ Re: logUniform(rng, 1, 2000) }),
});

export const hagenPoiseuille = defineEquation({
  id: 'hagen-poiseuille',
  name: 'Hagen–Poiseuille head loss',
  latex: 'h = \\frac{128 \\nu L Q}{\\pi g_n D^4}',
  description:
    'Head lost along a pipe in laminar flow: linear in the flow, from Darcy–Weisbach with f = 64/Re.',
  unit: 0,
  symbols: { h: HEAD_LOSS, nu: 'nuKin', L: PIPE_LENGTH, Q: 'qflow', D: 'dpipe' },
  constants: ['g_n'],
  solve: {
    h: ({ nu, L, Q, D }, { g_n }) => (128 * nu * L * Q) / (Math.PI * g_n * exact.pow(D, 4)),
    nu: ({ h, L, Q, D }, { g_n }) => (h * Math.PI * g_n * exact.pow(D, 4)) / (128 * L * Q),
    L: ({ h, nu, Q, D }, { g_n }) => (h * Math.PI * g_n * exact.pow(D, 4)) / (128 * nu * Q),
    Q: ({ h, nu, L, D }, { g_n }) => (h * Math.PI * g_n * exact.pow(D, 4)) / (128 * nu * L),
    D: ({ h, nu, L, Q }, { g_n }) => exact.pow((128 * nu * L * Q) / (Math.PI * g_n * h), 1 / 4),
  },
  validity: 'Laminar flow (Re below about 2000) of a Newtonian fluid in a full pipe.',
  derivedFrom: ['darcy-weisbach', 'laminar-friction-factor', 'reynolds-pipe'],
  examples: [
    {
      given: { nu: 1e-6, L: 10, Q: 1e-6, D: 0.01 },
      expect: { h: 0.004154697621667461 },
      note: '1 mL/s of water through 10 m of 10 mm tube (Re ≈ 127) loses about 4.2 mm',
      source: INDEPENDENT,
    },
  ],
  sample: (rng) => samplePipe(rng),
  references: [
    'G. Hagen, Ann. Phys. Chem. 46, 423 (1839)',
    'J. L. M. Poiseuille, C. R. Acad. Sci. 11, 961 (1840)',
  ],
});

export const colebrookWhite = defineEquation({
  id: 'colebrook-white',
  name: 'Colebrook–White friction factor',
  latex:
    '\\frac{1}{\\sqrt{f}} = -2 \\log_{10}\\left(\\frac{\\varepsilon}{3.7 D} + \\frac{2.51}{\\mathrm{Re} \\sqrt{f}}\\right)',
  description:
    'The friction factor of turbulent flow in commercial pipes, implicit in f; the basis of the Moody chart.',
  unit: 0,
  symbols: { eps: 'rough', f: 'fDarcy', D: 'dpipe', Re: 'Re' },
  solve: {
    eps: ({ f, D, Re }) =>
      3.7 * D * (exact.pow(10, -1 / (2 * Math.sqrt(f))) - 2.51 / (Re * Math.sqrt(f))),
    D: ({ eps, f, Re }) =>
      eps / (3.7 * (exact.pow(10, -1 / (2 * Math.sqrt(f))) - 2.51 / (Re * Math.sqrt(f)))),
    Re: ({ eps, f, D }) =>
      2.51 / (Math.sqrt(f) * (exact.pow(10, -1 / (2 * Math.sqrt(f))) - eps / (3.7 * D))),
  },
  validity:
    'Turbulent flow in a full pipe, Re above about 4000, with equivalent sand-grain roughness ε. f has no closed form; it is solved numerically.',
  derivedFrom: ['darcy-weisbach'],
  examples: [
    {
      given: { eps: 1e-5, D: 0.1, Re: 1e5 },
      expect: { f: 0.018513866077471644 },
      rtol: 1e-8,
      note: 'Re = 10⁵ in a pipe with ε/D = 10⁻⁴: f ≈ 0.0185, as read off the Moody chart',
      source: INDEPENDENT,
    },
  ],
  sample: (rng) => {
    const D = logUniform(rng, 0.01, 2);
    const rel = logUniform(rng, 1e-6, 1e-2);
    const Re = logUniform(rng, 4000, 1e8);
    return { D, Re, f: colebrookF(Re, rel) };
  },
  references: ['C. F. Colebrook, J. Inst. Civ. Eng. 11, 133 (1939)'],
});

export const swameeJain = defineEquation({
  id: 'swamee-jain',
  name: 'Swamee–Jain friction factor',
  latex:
    'f = \\frac{0.25}{\\left(\\log_{10}\\left(\\frac{\\varepsilon}{3.7 D} + \\frac{5.74}{\\mathrm{Re}^{0.9}}\\right)\\right)^2}',
  description:
    'An explicit approximation of Colebrook–White, the one EPANET uses for turbulent flow.',
  unit: 0,
  symbols: { f: 'fDarcy', eps: 'rough', D: 'dpipe', Re: 'Re' },
  solve: {
    f: ({ eps, D, Re }) => 0.25 / exact.log10(eps / (3.7 * D) + 5.74 / exact.pow(Re, 0.9)) ** 2,
    eps: ({ f, D, Re }) =>
      3.7 * D * (exact.pow(10, -0.5 / Math.sqrt(f)) - 5.74 / exact.pow(Re, 0.9)),
    D: ({ f, eps, Re }) =>
      eps / (3.7 * (exact.pow(10, -0.5 / Math.sqrt(f)) - 5.74 / exact.pow(Re, 0.9))),
    Re: ({ f, eps, D }) =>
      exact.pow(5.74 / (exact.pow(10, -0.5 / Math.sqrt(f)) - eps / (3.7 * D)), 1 / 0.9),
  },
  validity:
    'Turbulent flow, Re from about 4000 to 10⁸ and ε/D up to about 0.01; within about 3 % of Colebrook–White there (claim head-loss/swamee-jain).',
  derivedFrom: ['colebrook-white'],
  examples: [
    {
      given: { eps: 1e-5, D: 0.1, Re: 1e5 },
      expect: { f: 0.01845244530756638 },
      note: 'The same pipe as the Colebrook–White example: 0.33 % below it',
      source: INDEPENDENT,
    },
  ],
  sample: (rng) => {
    const D = logUniform(rng, 0.01, 2);
    return { D, eps: D * logUniform(rng, 1e-6, 1e-2), Re: logUniform(rng, 4000, 1e8) };
  },
  references: ['P. K. Swamee and A. K. Jain, J. Hydraul. Div. ASCE 102, 657 (1976)'],
});

export const hazenWilliams = defineEquation({
  id: 'hazen-williams',
  name: 'Hazen–Williams formula',
  latex:
    'Q = k_\\text{HW} C \\frac{\\pi D^2}{4} \\left(\\frac{D}{4}\\right)^{0.63} \\left(\\frac{h}{L}\\right)^{0.54}',
  description:
    'Empirical flow of water through a full pipe: v = k C R^0.63 S^0.54, with hydraulic radius R = D/4 and slope S = h/L. Rearranged, h ≈ 10.67 L Q^1.852 C^-1.852 D^-4.87.',
  unit: 0,
  symbols: { Q: 'qflow', C: 'cHW', D: 'dpipe', h: HEAD_LOSS, L: PIPE_LENGTH },
  constants: ['k_HW'],
  solve: {
    Q: ({ C, D, h, L }, { k_HW }) =>
      ((k_HW * C * Math.PI * D * D) / 4) * exact.pow(D / 4, 0.63) * exact.pow(h / L, 0.54),
    C: ({ Q, D, h, L }, { k_HW }) =>
      Q / (((k_HW * Math.PI * D * D) / 4) * exact.pow(D / 4, 0.63) * exact.pow(h / L, 0.54)),
    h: ({ Q, C, D, L }, { k_HW }) =>
      L * exact.pow(Q / (((k_HW * C * Math.PI * D * D) / 4) * exact.pow(D / 4, 0.63)), 1 / 0.54),
    L: ({ Q, C, D, h }, { k_HW }) =>
      h / exact.pow(Q / (((k_HW * C * Math.PI * D * D) / 4) * exact.pow(D / 4, 0.63)), 1 / 0.54),
    D: ({ Q, C, h, L }, { k_HW }) =>
      exact.pow(
        Q / (((k_HW * C * Math.PI) / 4) * exact.pow(4, -0.63) * exact.pow(h / L, 0.54)),
        1 / 2.63,
      ),
  },
  validity:
    'Water near room temperature in turbulent flow through pipes of about 50 mm and more; C depends on the pipe, not on Re. EPANET’s rounded form is in models/head-loss.',
  examples: [
    {
      given: { C: 130, D: 0.3, L: 1000, Q: 0.1 },
      expect: { h: 6.432579034837159 },
      note: '100 L/s through 1 km of 300 mm pipe with C = 130 loses about 6.4 m',
      source: INDEPENDENT,
    },
  ],
  sample: (rng) => {
    const { L, D } = samplePipe(rng);
    return { L, D, h: L * logUniform(rng, 1e-5, 0.1) };
  },
  references: [
    'G. S. Williams and A. Hazen, Hydraulic Tables, Wiley (1905)',
    'L. A. Rossman et al., EPANET 2.2 User Manual, EPA/600/R-20/133 (2020), Table 3.1',
  ],
});

export const chezyManning = defineEquation({
  id: 'chezy-manning',
  name: 'Chezy–Manning formula for a full pipe',
  latex:
    'Q = \\frac{1}{n} \\frac{\\pi D^2}{4} \\left(\\frac{D}{4}\\right)^{2/3} \\left(\\frac{h}{L}\\right)^{1/2}',
  description:
    'Manning’s formula v = R^(2/3) S^(1/2) / n for a pipe flowing full, with R = D/4 and S = h/L. Rearranged, h = 10.29 n² L Q² D^(-16/3).',
  unit: 0,
  symbols: { Q: 'qflow', n: 'nManning', D: 'dpipe', h: HEAD_LOSS, L: PIPE_LENGTH },
  solve: {
    Q: ({ n, D, h, L }) =>
      ((Math.PI * D * D) / (4 * n)) * exact.pow(D / 4, 2 / 3) * Math.sqrt(h / L),
    n: ({ Q, D, h, L }) =>
      ((Math.PI * D * D) / (4 * Q)) * exact.pow(D / 4, 2 / 3) * Math.sqrt(h / L),
    h: ({ Q, n, D, L }) => L * ((4 * n * Q) / (Math.PI * D * D * exact.pow(D / 4, 2 / 3))) ** 2,
    L: ({ Q, n, D, h }) => h / ((4 * n * Q) / (Math.PI * D * D * exact.pow(D / 4, 2 / 3))) ** 2,
    D: ({ Q, n, h, L }) =>
      exact.pow((4 * n * Q * exact.pow(4, 2 / 3)) / (Math.PI * Math.sqrt(h / L)), 3 / 8),
  },
  validity:
    'Fully rough turbulent flow; more often used for open channels than for pipes. n depends on the wall only.',
  examples: [
    {
      given: { n: 0.013, D: 0.3, L: 1000, Q: 0.1 },
      expect: { h: 10.694001445816053 },
      note: '100 L/s through 1 km of 300 mm pipe with n = 0.013 loses about 10.7 m',
      source: INDEPENDENT,
    },
  ],
  sample: (rng) => {
    const { L, D } = samplePipe(rng);
    return { L, D, h: L * logUniform(rng, 1e-5, 0.1) };
  },
  references: [
    'R. Manning, Trans. Inst. Civ. Eng. Ireland 20, 161 (1891)',
    'L. A. Rossman et al., EPANET 2.2 User Manual, EPA/600/R-20/133 (2020), Table 3.1',
  ],
});

export const minorLoss = defineEquation({
  id: 'minor-loss',
  name: 'Minor head loss',
  latex: 'h = \\frac{8 K Q^2}{\\pi^2 g_n D^4}',
  description:
    'Head lost at a fitting, bend or valve: K velocity heads, K v²/(2g), with v = 4Q/(πD²).',
  unit: 0,
  symbols: { h: HEAD_LOSS, K: 'Kloss', Q: 'qflow', D: 'dpipe' },
  constants: ['g_n'],
  solve: {
    h: ({ K, Q, D }, { g_n }) => (8 * K * Q * Q) / (Math.PI ** 2 * g_n * exact.pow(D, 4)),
    K: ({ h, Q, D }, { g_n }) => (h * Math.PI ** 2 * g_n * exact.pow(D, 4)) / (8 * Q * Q),
    Q: ({ h, K, D }, { g_n }) => Math.sqrt((h * Math.PI ** 2 * g_n * exact.pow(D, 4)) / (8 * K)),
    D: ({ h, K, Q }, { g_n }) => exact.pow((8 * K * Q * Q) / (Math.PI ** 2 * g_n * h), 1 / 4),
  },
  validity: 'Turbulent flow; K is a property of the fitting, referred to the pipe’s velocity.',
  examples: [
    {
      given: { K: 0.5, Q: 0.05, D: 0.2 },
      expect: { h: 0.06457428354887867 },
      note: 'A sharp-edged entrance (K = 0.5) at 50 L/s into a 200 mm pipe costs about 65 mm',
      source: INDEPENDENT,
    },
  ],
  sample: (rng) => ({ D: logUniform(rng, 0.01, 2) }),
  references: ['L. A. Rossman et al., EPANET 2.2 User Manual, EPA/600/R-20/133 (2020), §3.1'],
});

/** Pipe hydraulics, in the order above. */
export const HYDRAULICS_EQUATIONS = [
  reynoldsPipe,
  darcyWeisbach,
  laminarFrictionFactor,
  hagenPoiseuille,
  colebrookWhite,
  swameeJain,
  hazenWilliams,
  chezyManning,
  minorLoss,
] as const;
