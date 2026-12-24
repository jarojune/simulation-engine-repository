/**
 * The quantity registry: one definition per physical quantity used anywhere on the site,
 * so notation stays consistent across every page (architecture §3.1). The glossary, symbol
 * tooltips, axis labels and generated controls all read from here.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { type Dimension, DIM, DIMENSIONLESS, dim } from '../units/dimension.js';

export interface Quantity {
  readonly id: string;
  /** LaTeX symbol. */
  readonly symbol: string;
  readonly name: string;
  readonly dimension: Dimension;
  /** SI unit as written for display. */
  readonly siUnit: string;
  /** Alternative units offered in the UI (all must have this quantity's dimension). */
  readonly displayUnits: readonly string[];
  readonly kind: 'intensive' | 'extensive' | 'count' | 'dimensionless' | 'process';
  readonly description: string;
  /**
   * A representative range used to sample random test inputs (log-uniform when both ends are
   * positive). It is not a hard limit.
   */
  readonly typical: readonly [number, number];
}

const registry = new Map<string, Quantity>();

export function defineQuantity(q: Quantity): Quantity {
  if (registry.has(q.id)) throw new Error(`Duplicate quantity id "${q.id}"`);
  if (!(q.typical[0] < q.typical[1]))
    throw new Error(`Quantity "${q.id}": typical range must be increasing`);
  const frozen = Object.freeze({ ...q, displayUnits: Object.freeze([...q.displayUnits]) });
  registry.set(q.id, frozen);
  return frozen;
}

export function getQuantity(id: string): Quantity | undefined {
  return registry.get(id);
}

export function requireQuantity(id: string): Quantity {
  const q = registry.get(id);
  if (!q) throw new Error(`Unknown quantity "${id}"`);
  return q;
}

export function allQuantities(): Quantity[] {
  return [...registry.values()];
}

// --- State variables -----------------------------------------------------------------

export const T = defineQuantity({
  id: 'T',
  symbol: 'T',
  name: 'Temperature',
  dimension: DIM.temperature,
  siUnit: 'K',
  displayUnits: ['K', '°C', '°F'],
  kind: 'intensive',
  description:
    'Absolute (thermodynamic) temperature. Microscopically, a measure of the average kinetic energy per degree of freedom.',
  typical: [1, 3000],
});

export const P = defineQuantity({
  id: 'P',
  symbol: 'P',
  name: 'Pressure',
  dimension: DIM.pressure,
  siUnit: 'Pa',
  displayUnits: ['Pa', 'kPa', 'MPa', 'bar', 'atm'],
  kind: 'intensive',
  description:
    'Force per unit area exerted on a boundary; microscopically, the momentum flux of particles hitting it.',
  typical: [1e2, 1e7],
});

export const P2 = defineQuantity({
  id: 'P2',
  symbol: 'P',
  name: 'Pressure (2D)',
  dimension: DIM.pressure2d,
  siUnit: 'N/m',
  displayUnits: ['N/m'],
  kind: 'intensive',
  description:
    'In a two-dimensional gas, pressure is force per unit length of boundary. Used by the 2D Particle Lab.',
  typical: [1e-12, 1e-3],
});

export const V = defineQuantity({
  id: 'V',
  symbol: 'V',
  name: 'Volume',
  dimension: DIM.volume,
  siUnit: 'm³',
  displayUnits: ['m³', 'L', 'mL'],
  kind: 'extensive',
  description: 'The space a system occupies.',
  typical: [1e-6, 10],
});

export const A = defineQuantity({
  id: 'A',
  symbol: 'A',
  name: 'Area',
  dimension: DIM.area,
  siUnit: 'm²',
  displayUnits: ['m²'],
  kind: 'extensive',
  description: 'Area. In the 2D Particle Lab, area plays the role that volume plays in 3D.',
  typical: [1e-18, 1e-12],
});

export const L = defineQuantity({
  id: 'L',
  symbol: 'L',
  name: 'Length',
  dimension: DIM.length,
  siUnit: 'm',
  displayUnits: ['m', 'nm', 'Å'],
  kind: 'extensive',
  description: 'A length, such as the side of a container.',
  typical: [1e-10, 10],
});

export const d = defineQuantity({
  id: 'd',
  symbol: 'd',
  name: 'Particle diameter',
  dimension: DIM.length,
  siUnit: 'm',
  displayUnits: ['Å', 'nm', 'm'],
  kind: 'intensive',
  description: 'Effective diameter of one particle: how close two centres can come.',
  typical: [1e-10, 1e-9],
});

export const t = defineQuantity({
  id: 't',
  symbol: 't',
  name: 'Time',
  dimension: DIM.time,
  siUnit: 's',
  displayUnits: ['s', 'ms', 'ns', 'ps'],
  kind: 'extensive',
  description: 'Elapsed time.',
  typical: [1e-12, 1e4],
});

export const n = defineQuantity({
  id: 'n',
  symbol: 'n',
  name: 'Amount of substance',
  dimension: DIM.amount,
  siUnit: 'mol',
  displayUnits: ['mol', 'mmol'],
  kind: 'extensive',
  description: 'Number of particles counted in moles: n = N / N_A.',
  typical: [1e-3, 1e3],
});

export const N = defineQuantity({
  id: 'N',
  symbol: 'N',
  name: 'Number of particles',
  dimension: DIM.none,
  siUnit: '1',
  displayUnits: ['1'],
  kind: 'count',
  description: 'Number of particles (atoms or molecules) in the system.',
  typical: [10, 1e26],
});

export const m = defineQuantity({
  id: 'm',
  symbol: 'm',
  name: 'Particle mass',
  dimension: DIM.mass,
  siUnit: 'kg',
  displayUnits: ['kg', 'u'],
  kind: 'intensive',
  description: 'Mass of one particle.',
  typical: [1e-27, 1e-24],
});

export const M = defineQuantity({
  id: 'M',
  symbol: 'M',
  name: 'Molar mass',
  dimension: DIM.molarMass,
  siUnit: 'kg/mol',
  displayUnits: ['kg/mol', 'g/mol'],
  kind: 'intensive',
  description: 'Mass per mole of substance.',
  typical: [1e-3, 0.5],
});

export const v = defineQuantity({
  id: 'v',
  symbol: 'v',
  name: 'Speed',
  dimension: DIM.speed,
  siUnit: 'm/s',
  displayUnits: ['m/s', 'km/s'],
  kind: 'intensive',
  description: 'Particle speed (magnitude of velocity).',
  typical: [1, 1e4],
});

export const v2 = defineQuantity({
  id: 'v2',
  symbol: '\\langle v^2 \\rangle',
  name: 'Mean square speed',
  dimension: dim({ m: 2, s: -2 }),
  siUnit: 'm²/s²',
  displayUnits: ['m²/s²'],
  kind: 'intensive',
  description: 'Average of the squared speed over all particles.',
  typical: [1, 1e8],
});

export const vx2 = defineQuantity({
  id: 'vx2',
  symbol: '\\langle v_x^2 \\rangle',
  name: 'Mean square x-velocity',
  dimension: dim({ m: 2, s: -2 }),
  siUnit: 'm²/s²',
  displayUnits: ['m²/s²'],
  kind: 'intensive',
  description: 'Average of the squared x-component of velocity over all particles.',
  typical: [1, 1e8],
});

export const num = defineQuantity({
  id: 'num',
  symbol: 'x',
  name: 'Pure number',
  dimension: DIMENSIONLESS,
  siUnit: '1',
  displayUnits: ['1'],
  kind: 'dimensionless',
  description:
    'A number with no unit, such as a ratio, a count of outcomes or a standard deviation of counts.',
  typical: [1e-3, 1e3],
});

export const prob = defineQuantity({
  id: 'prob',
  symbol: 'p',
  name: 'Probability',
  dimension: DIMENSIONLESS,
  siUnit: '1',
  displayUnits: ['%', '1'],
  kind: 'dimensionless',
  description: 'How likely an outcome is: the fraction of many trials in which it happens.',
  typical: [1e-3, 1],
});

// --- Mechanics --------------------------------------------------------------------------

export const p = defineQuantity({
  id: 'p',
  symbol: 'p',
  name: 'Momentum',
  dimension: dim({ kg: 1, m: 1, s: -1 }),
  siUnit: 'kg·m/s',
  displayUnits: ['kg·m/s', 'N·s'],
  kind: 'extensive',
  description: 'Mass times velocity: the "quantity of motion" that collisions pass around.',
  typical: [1e-25, 1e3],
});

export const F = defineQuantity({
  id: 'F',
  symbol: 'F',
  name: 'Force',
  dimension: DIM.force,
  siUnit: 'N',
  displayUnits: ['N', 'kN', 'mN'],
  kind: 'extensive',
  description: 'Rate of change of momentum: what a push or a pull delivers each second.',
  typical: [1e-12, 1e4],
});

export const J = defineQuantity({
  id: 'J',
  symbol: 'J',
  name: 'Impulse',
  dimension: dim({ kg: 1, m: 1, s: -1 }),
  siUnit: 'N·s',
  displayUnits: ['N·s', 'kg·m/s'],
  kind: 'extensive',
  description: 'Force applied over a time: the momentum it transfers.',
  typical: [1e-25, 1e3],
});

// Vibration (phase 5, P5-D4): the spring and damper of a mass–spring–damper, and the
// angular frequency of a vibration or a drive.

export const kspring = defineQuantity({
  id: 'kspring',
  symbol: 'k',
  name: 'Stiffness',
  dimension: dim({ kg: 1, s: -2 }),
  siUnit: 'N/m',
  displayUnits: ['N/m', 'kN/m', 'N/mm'],
  kind: 'intensive',
  description: 'Force a spring or structure exerts per unit of deflection: F = −k x.',
  typical: [1e-3, 1e9],
});

export const cdamp = defineQuantity({
  id: 'cdamp',
  symbol: 'c',
  name: 'Damping coefficient',
  dimension: dim({ kg: 1, s: -1 }),
  siUnit: 'N·s/m',
  displayUnits: ['N·s/m', 'kg/s'],
  kind: 'intensive',
  description:
    'Force a viscous damper exerts per unit of speed: F = −c v. Critical damping is c = 2√(k m).',
  typical: [1e-4, 1e6],
});

export const omega = defineQuantity({
  id: 'omega',
  symbol: '\\omega',
  name: 'Angular frequency',
  dimension: dim({ s: -1 }),
  siUnit: 'rad/s',
  displayUnits: ['rad/s'],
  kind: 'intensive',
  description:
    'Rate of change of phase, 2π times the frequency: ω₀ = √(k/m) for a mass on a spring.',
  typical: [1e-3, 1e6],
});

// Rotation (phase 5, P5-D4): the shafts, gears and clutches of a driveline. Torque has the
// dimension of energy and an angle has none; the registry tells them apart by id.

export const torque = defineQuantity({
  id: 'torque',
  symbol: '\\tau',
  name: 'Torque',
  dimension: dim({ kg: 1, m: 2, s: -2 }),
  siUnit: 'N·m',
  displayUnits: ['N·m', 'kN·m'],
  kind: 'intensive',
  description: 'Turning effect of a force about an axis: τ = r × F. It changes angular momentum.',
  typical: [1e-6, 1e6],
});

export const inertia = defineQuantity({
  id: 'inertia',
  symbol: 'J',
  name: 'Moment of inertia',
  dimension: dim({ kg: 1, m: 2 }),
  siUnit: 'kg·m²',
  displayUnits: ['kg·m²'],
  kind: 'extensive',
  description: 'Resistance of a body to angular acceleration about an axis: τ = J α.',
  typical: [1e-8, 1e4],
});

export const theta = defineQuantity({
  id: 'theta',
  symbol: '\\theta',
  name: 'Angle',
  dimension: DIMENSIONLESS,
  siUnit: 'rad',
  displayUnits: ['rad'],
  kind: 'dimensionless',
  description: 'Angle turned by a shaft or body, in radians.',
  typical: [1e-6, 1e4],
});

export const angvel = defineQuantity({
  id: 'angvel',
  symbol: '\\dot\\theta',
  name: 'Angular velocity',
  dimension: dim({ s: -1 }),
  siUnit: 'rad/s',
  displayUnits: ['rad/s'],
  kind: 'intensive',
  description:
    'Rate at which a shaft turns, dθ/dt. Same dimension as angular frequency, which is a rate of phase.',
  typical: [1e-3, 1e4],
});

export const ktors = defineQuantity({
  id: 'ktors',
  symbol: 'k_\\theta',
  name: 'Torsional stiffness',
  dimension: dim({ kg: 1, m: 2, s: -2 }),
  siUnit: 'N·m/rad',
  displayUnits: ['N·m/rad'],
  kind: 'intensive',
  description: 'Torque a shaft or torsion spring exerts per unit of twist: τ = −k_θ θ.',
  typical: [1e-3, 1e7],
});

export const ctors = defineQuantity({
  id: 'ctors',
  symbol: 'c_\\theta',
  name: 'Torsional damping',
  dimension: dim({ kg: 1, m: 2, s: -1 }),
  siUnit: 'N·m·s/rad',
  displayUnits: ['N·m·s/rad'],
  kind: 'intensive',
  description: 'Torque a rotary damper exerts per unit of relative angular velocity: τ = −c_θ ω.',
  typical: [1e-6, 1e4],
});

// Beams (phase 6, step 2): what `beam` is described by. Each is one number for the section, so an
// engine needs neither its shape nor its material.

export const EI = defineQuantity({
  id: 'EI',
  symbol: 'EI',
  name: 'Flexural rigidity',
  dimension: dim({ kg: 1, m: 3, s: -2 }),
  siUnit: 'N·m²',
  displayUnits: ['N·m²', 'kN·m²'],
  kind: 'intensive',
  description:
    'Bending moment a beam carries per unit of curvature: Young’s modulus times the second moment of area, M = EI κ.',
  typical: [1e-3, 1e10],
});

export const rhoA = defineQuantity({
  id: 'rhoA',
  symbol: '\\rho A',
  name: 'Mass per unit length',
  dimension: dim({ kg: 1, m: -1 }),
  siUnit: 'kg/m',
  displayUnits: ['kg/m', 'g/m'],
  kind: 'intensive',
  description:
    'Mass of a beam, shaft or string per unit of its length: density times the area of its section.',
  typical: [1e-3, 1e4],
});

export const qload = defineQuantity({
  id: 'qload',
  symbol: 'q',
  name: 'Load per unit length',
  dimension: dim({ kg: 1, s: -2 }),
  siUnit: 'N/m',
  displayUnits: ['N/m', 'kN/m'],
  kind: 'intensive',
  description:
    'Force spread along a beam, per unit of its length: its own weight, snow or a row of boxes. Not a stiffness, which has the same unit.',
  typical: [1e-1, 1e5],
});

// Pipe hydraulics (phase 5, step 4): the head-loss laws of full pipes that `pipe-network`
// solves with. Head and head loss are lengths, as in hydraulics; the registry gives them their
// own id so that a manifest can say which length it means.

export const qflow = defineQuantity({
  id: 'qflow',
  symbol: 'Q',
  name: 'Volumetric flow rate',
  dimension: dim({ m: 3, s: -1 }),
  siUnit: 'm³/s',
  displayUnits: ['m³/s', 'L/s', 'm³/h'],
  kind: 'extensive',
  description:
    'Volume of fluid passing a section per unit time. In a pipe its sign says which way the fluid flows.',
  typical: [1e-5, 10],
});

export const head = defineQuantity({
  id: 'head',
  symbol: 'H',
  name: 'Hydraulic head',
  dimension: DIM.length,
  siUnit: 'm',
  displayUnits: ['m', 'mm', 'km'],
  kind: 'intensive',
  description:
    'Energy of a fluid per unit weight, as a height: elevation plus p/(ρg). Head loss h is the head a pipe uses up.',
  typical: [1e-3, 1e3],
});

export const dpipe = defineQuantity({
  id: 'dpipe',
  symbol: 'D',
  name: 'Pipe diameter',
  dimension: DIM.length,
  siUnit: 'm',
  displayUnits: ['m', 'mm'],
  kind: 'intensive',
  description: 'Inside diameter of a pipe that flows full.',
  typical: [0.01, 2],
});

export const nuKin = defineQuantity({
  id: 'nuKin',
  symbol: '\\nu',
  name: 'Kinematic viscosity',
  dimension: DIM.diffusivity,
  siUnit: 'm²/s',
  displayUnits: ['m²/s', 'mm²/s'],
  kind: 'intensive',
  description:
    'Viscosity divided by density, ν = η/ρ: about 1.0 mm²/s for water at 20 °C, 15 mm²/s for air.',
  typical: [1e-7, 1e-4],
});

export const rough = defineQuantity({
  id: 'rough',
  symbol: '\\varepsilon',
  name: 'Roughness height',
  dimension: DIM.length,
  siUnit: 'm',
  displayUnits: ['mm', 'm', 'µm'],
  kind: 'intensive',
  description:
    'Equivalent sand-grain roughness of a pipe wall: about 0.0015 mm for plastic, 0.26 mm for cast iron.',
  typical: [1e-6, 1e-2],
});

export const fDarcy = defineQuantity({
  id: 'fDarcy',
  symbol: 'f',
  name: 'Darcy friction factor',
  dimension: DIM.none,
  siUnit: '1',
  displayUnits: ['1'],
  kind: 'dimensionless',
  description:
    'Wall shear in a full pipe made dimensionless, the f of Darcy–Weisbach: 64/Re in laminar flow, about 0.01 to 0.05 in turbulent flow.',
  typical: [0.008, 0.08],
});

export const Re = defineQuantity({
  id: 'Re',
  symbol: '\\mathrm{Re}',
  name: 'Reynolds number',
  dimension: DIM.none,
  siUnit: '1',
  displayUnits: ['1'],
  kind: 'dimensionless',
  description:
    'Inertial over viscous forces, v D/ν for a pipe: laminar below about 2000, turbulent above about 4000.',
  typical: [1, 1e8],
});

export const cHW = defineQuantity({
  id: 'cHW',
  symbol: 'C',
  name: 'Hazen–Williams coefficient',
  dimension: DIM.none,
  siUnit: '1',
  displayUnits: ['1'],
  kind: 'dimensionless',
  description:
    'Smoothness of a pipe in the Hazen–Williams formula: about 150 for plastic, 100 to 140 for cast iron. Quoted as a pure number; the formula’s coefficient k carries the units.',
  typical: [40, 160],
});

export const nManning = defineQuantity({
  id: 'nManning',
  symbol: 'n',
  name: 'Manning coefficient',
  dimension: dim({ m: -1 / 3, s: 1 }),
  siUnit: 's/m^(1/3)',
  displayUnits: [],
  kind: 'intensive',
  description:
    'Roughness in the Chezy–Manning formula, quoted in SI as a number of s/m^(1/3): about 0.011 for smooth concrete, 0.013 to 0.015 for cast iron.',
  typical: [0.008, 0.03],
});

export const Kloss = defineQuantity({
  id: 'Kloss',
  symbol: 'K',
  name: 'Minor-loss coefficient',
  dimension: DIM.none,
  siUnit: '1',
  displayUnits: ['1'],
  kind: 'dimensionless',
  description:
    'Head lost at a fitting, bend or valve in velocity heads, h = K v²/(2g): about 0.3 for a long-radius elbow, 1 for an exit into a tank.',
  typical: [0.05, 20],
});

// --- Energy ---------------------------------------------------------------------------

export const E = defineQuantity({
  id: 'E',
  symbol: 'E',
  name: 'Energy',
  dimension: DIM.energy,
  siUnit: 'J',
  displayUnits: ['J', 'kJ', 'eV'],
  kind: 'extensive',
  description: 'Energy in general.',
  typical: [1e-3, 1e6],
});

export const Ek = defineQuantity({
  id: 'Ek',
  symbol: '\\langle E_k \\rangle',
  name: 'Mean kinetic energy per particle',
  dimension: DIM.energy,
  siUnit: 'J',
  displayUnits: ['J', 'eV'],
  kind: 'intensive',
  description: 'Average translational kinetic energy of one particle, ⟨½mv²⟩.',
  typical: [1e-23, 1e-18],
});

export const U = defineQuantity({
  id: 'U',
  symbol: 'U',
  name: 'Internal energy',
  dimension: DIM.energy,
  siUnit: 'J',
  displayUnits: ['J', 'kJ'],
  kind: 'extensive',
  description:
    'Total microscopic energy of a system (kinetic + potential energy of its particles). A state function.',
  typical: [1e-3, 1e6],
});

export const Q = defineQuantity({
  id: 'Q',
  symbol: 'Q',
  name: 'Heat',
  dimension: DIM.energy,
  siUnit: 'J',
  displayUnits: ['J', 'kJ', 'cal'],
  kind: 'process',
  description:
    'Energy transferred into the system because of a temperature difference. Depends on the path, not just the end states.',
  typical: [1e-3, 1e6],
});

export const W = defineQuantity({
  id: 'W',
  symbol: 'W',
  name: 'Work',
  dimension: DIM.energy,
  siUnit: 'J',
  displayUnits: ['J', 'kJ'],
  kind: 'process',
  description:
    'Energy transferred into the system by a macroscopic force acting through a distance (work done ON the system; see decisions D7). Depends on the path.',
  typical: [1e-3, 1e6],
});

// --- Entropy and heat capacity -------------------------------------------------------

export const S = defineQuantity({
  id: 'S',
  symbol: 'S',
  name: 'Entropy',
  dimension: DIM.entropy,
  siUnit: 'J/K',
  displayUnits: ['J/K'],
  kind: 'extensive',
  description: 'A state function. Macroscopically dS = δQ_rev/T; microscopically S = k_B ln Ω.',
  typical: [1e-3, 1e4],
});

export const C = defineQuantity({
  id: 'C',
  symbol: 'C',
  name: 'Heat capacity',
  dimension: DIM.heatCapacity,
  siUnit: 'J/K',
  displayUnits: ['J/K', 'kJ/K'],
  kind: 'extensive',
  description: 'Energy needed to raise the temperature of a body by one kelvin.',
  typical: [1e-2, 1e5],
});

export const G = defineQuantity({
  id: 'G',
  symbol: 'G',
  name: 'Thermal conductance',
  dimension: DIM.thermalConductance,
  siUnit: 'W/K',
  displayUnits: ['W/K'],
  kind: 'intensive',
  description:
    'Heat that flows per second through a contact for each kelvin of temperature difference across it.',
  typical: [1e-2, 1e3],
});

export const Qdot = defineQuantity({
  id: 'Qdot',
  symbol: '\\dot{Q}',
  name: 'Heat flow rate',
  dimension: DIM.power,
  siUnit: 'W',
  displayUnits: ['W', 'kW'],
  kind: 'process',
  description: 'Heat crossing a boundary per unit time.',
  typical: [1e-2, 1e4],
});

export const Cm = defineQuantity({
  id: 'Cm',
  symbol: 'C_m',
  name: 'Molar heat capacity',
  dimension: DIM.molarHeatCapacity,
  siUnit: 'J/(mol·K)',
  displayUnits: ['J/(mol·K)'],
  kind: 'intensive',
  description: 'Heat capacity per mole (C_V,m at constant volume, C_P,m at constant pressure).',
  typical: [1, 100],
});

export const gamma = defineQuantity({
  id: 'gamma',
  symbol: '\\gamma',
  name: 'Heat capacity ratio',
  dimension: DIM.none,
  siUnit: '1',
  displayUnits: ['1'],
  kind: 'dimensionless',
  description:
    'γ = C_P / C_V. 5/3 for a monatomic 3D ideal gas, 7/5 for a diatomic gas near room temperature.',
  typical: [1.05, 2],
});

export const eta = defineQuantity({
  id: 'eta',
  symbol: '\\eta',
  name: 'Efficiency',
  dimension: DIM.none,
  siUnit: '1',
  displayUnits: ['1', '%'],
  kind: 'dimensionless',
  description: 'Fraction of heat taken in that a heat engine delivers as work: η = W_out / Q_h.',
  typical: [0.01, 0.99],
});

export const COP = defineQuantity({
  id: 'COP',
  symbol: '\\mathrm{COP}',
  name: 'Coefficient of performance',
  dimension: DIM.none,
  siUnit: '1',
  displayUnits: ['1'],
  kind: 'dimensionless',
  description:
    'What a refrigerator or heat pump delivers per unit of work: heat moved (or heat supplied) divided by work in. It can exceed 1.',
  typical: [0.1, 50],
});

export const ratio = defineQuantity({
  id: 'ratio',
  symbol: 'r',
  name: 'Ratio',
  dimension: DIM.none,
  siUnit: '1',
  displayUnits: ['1'],
  kind: 'dimensionless',
  description:
    'A ratio of two like quantities, such as a compression ratio V_max/V_min or a pressure ratio.',
  typical: [1.05, 30],
});

export const dof = defineQuantity({
  id: 'dof',
  symbol: 'f',
  name: 'Degrees of freedom',
  dimension: DIM.none,
  siUnit: '1',
  displayUnits: ['1'],
  kind: 'count',
  description:
    'Quadratic degrees of freedom per particle, each holding ½k_BT on average: 3 for a monatomic gas, 5 for a diatomic gas near room temperature.',
  typical: [1, 7],
});

export const Omega = defineQuantity({
  id: 'Omega',
  symbol: '\\Omega',
  name: 'Multiplicity',
  dimension: DIM.none,
  siUnit: '1',
  displayUnits: ['1'],
  kind: 'count',
  description: 'Number of microstates consistent with a macrostate.',
  typical: [1, 1e300],
});

// --- Statistical mechanics -------------------------------------------------------------

export const Z = defineQuantity({
  id: 'Z',
  symbol: 'Z',
  name: 'Partition function',
  dimension: DIM.none,
  siUnit: '1',
  displayUnits: ['1'],
  kind: 'dimensionless',
  description:
    'The sum of Boltzmann factors e^{−E/k_BT} over a system’s states: roughly, the number of states it can reach at temperature T. Everything else follows from it.',
  typical: [1, 1e6],
});

export const degeneracy = defineQuantity({
  id: 'g_deg',
  symbol: 'g',
  name: 'Degeneracy',
  dimension: DIM.none,
  siUnit: '1',
  displayUnits: ['1'],
  kind: 'count',
  description: 'The number of distinct states that share one energy level.',
  typical: [1, 50],
});

export const accel = defineQuantity({
  id: 'accel',
  symbol: 'g',
  name: 'Gravitational acceleration',
  dimension: DIM.acceleration,
  siUnit: 'm/s²',
  displayUnits: ['m/s²'],
  kind: 'intensive',
  description: 'The acceleration of a falling body: 9.81 m/s² at the Earth’s surface.',
  typical: [0.1, 100],
});

export const B = defineQuantity({
  id: 'B',
  symbol: 'B',
  name: 'Magnetic field',
  dimension: DIM.magneticField,
  siUnit: 'T',
  displayUnits: ['T', 'mT'],
  kind: 'intensive',
  description:
    'Magnetic flux density, in tesla. A fridge magnet gives about 5 mT, a hospital MRI scanner 1.5–3 T.',
  typical: [1e-3, 30],
});

export const mu = defineQuantity({
  id: 'mu',
  symbol: '\\mu',
  name: 'Magnetic moment',
  dimension: DIM.magneticMoment,
  siUnit: 'J/T',
  displayUnits: ['J/T'],
  kind: 'intensive',
  description:
    'How strongly a tiny magnet (an electron, an atom) is turned by a field: its energy in field B is −μB when aligned, +μB when opposed.',
  typical: [1e-26, 1e-22],
});

export const Mag = defineQuantity({
  id: 'Mag',
  symbol: 'M',
  name: 'Magnetization',
  dimension: DIM.magneticMoment,
  siUnit: 'J/T',
  displayUnits: ['J/T'],
  kind: 'extensive',
  description:
    'The total magnetic moment of a sample: the sum of its elementary moments, counted with their directions.',
  typical: [1e-26, 1e3],
});

// --- Radiation -----------------------------------------------------------------------

export const j = defineQuantity({
  id: 'j',
  symbol: 'j',
  name: 'Radiant exitance',
  dimension: DIM.irradiance,
  siUnit: 'W/m²',
  displayUnits: ['W/m²', 'kW/m²'],
  kind: 'intensive',
  description: 'Power radiated per unit area of a surface.',
  typical: [1e-3, 1e8],
});

export const lambda = defineQuantity({
  id: 'lambda',
  symbol: '\\lambda',
  name: 'Wavelength',
  dimension: DIM.length,
  siUnit: 'm',
  displayUnits: ['m', 'µm', 'nm'],
  kind: 'intensive',
  description: 'Wavelength of electromagnetic radiation.',
  typical: [1e-9, 1e-2],
});

// --- Potentials and phases -----------------------------------------------------------

export const Vm = defineQuantity({
  id: 'Vm',
  symbol: 'V_m',
  name: 'Molar volume',
  dimension: DIM.molarVolume,
  siUnit: 'm³/mol',
  displayUnits: ['m³/mol', 'L/mol', 'cm³/mol'],
  kind: 'intensive',
  description:
    'Volume per mole of substance: 22.4 L/mol for a gas at 0 °C and 1 atm, about 18 cm³/mol for liquid water.',
  typical: [2e-5, 1],
});

export const vdwA = defineQuantity({
  id: 'vdwA',
  symbol: 'a',
  name: 'van der Waals attraction constant',
  dimension: DIM.vdwA,
  siUnit: 'Pa·m⁶/mol²',
  displayUnits: ['Pa·m⁶/mol²', 'L²·bar/mol²'],
  kind: 'intensive',
  description:
    'How strongly the molecules of a gas attract one another: the attraction lowers the pressure by a n²/V².',
  typical: [3e-3, 2],
});

export const vdwB = defineQuantity({
  id: 'vdwB',
  symbol: 'b',
  name: 'van der Waals excluded volume',
  dimension: DIM.molarVolume,
  siUnit: 'm³/mol',
  displayUnits: ['m³/mol', 'L/mol', 'cm³/mol'],
  kind: 'intensive',
  description:
    'The volume per mole taken up by the molecules themselves, which the others cannot enter.',
  typical: [1e-5, 2e-4],
});

export const Zc = defineQuantity({
  id: 'Zc',
  symbol: 'Z',
  name: 'Compressibility factor',
  dimension: DIM.none,
  siUnit: '1',
  displayUnits: ['1'],
  kind: 'dimensionless',
  description:
    'PV/(nRT): exactly 1 for an ideal gas, below 1 when attraction dominates, above 1 when the molecules’ own size does.',
  typical: [0.2, 3],
});

export const Lm = defineQuantity({
  id: 'Lm',
  symbol: 'L',
  name: 'Molar latent heat',
  dimension: DIM.molarEnergy,
  siUnit: 'J/mol',
  displayUnits: ['J/mol', 'kJ/mol'],
  kind: 'intensive',
  description:
    'Heat absorbed per mole at constant temperature and pressure when a substance changes phase: 40.7 kJ/mol to boil water at 100 °C.',
  typical: [50, 1e5],
});

export const dPdT = defineQuantity({
  id: 'dPdT',
  symbol: '\\frac{dP}{dT}',
  name: 'Slope of the coexistence curve',
  dimension: DIM.pressurePerTemperature,
  siUnit: 'Pa/K',
  displayUnits: ['Pa/K', 'kPa/K'],
  kind: 'intensive',
  description: 'How fast the pressure at which two phases coexist rises with temperature.',
  typical: [1, 1e7],
});

export const H = defineQuantity({
  id: 'H',
  symbol: 'H',
  name: 'Enthalpy',
  dimension: DIM.energy,
  siUnit: 'J',
  displayUnits: ['J', 'kJ'],
  kind: 'extensive',
  description:
    'H = U + PV: the heat taken in at constant pressure, including the work done pushing the surroundings back.',
  typical: [1, 1e6],
});

export const Fhelm = defineQuantity({
  id: 'Fhelm',
  symbol: 'F',
  name: 'Helmholtz free energy',
  dimension: DIM.energy,
  siUnit: 'J',
  displayUnits: ['J', 'kJ'],
  kind: 'extensive',
  description:
    'F = U − TS: the most work a system can deliver at constant temperature; it is a minimum in equilibrium at fixed T and V.',
  typical: [1, 1e6],
});

export const Ggibbs = defineQuantity({
  id: 'Ggibbs',
  symbol: 'G',
  name: 'Gibbs free energy',
  dimension: DIM.energy,
  siUnit: 'J',
  displayUnits: ['J', 'kJ'],
  kind: 'extensive',
  description:
    'G = H − TS = U + PV − TS: a minimum in equilibrium at fixed temperature and pressure, which makes it the potential of chemistry and phase changes.',
  typical: [1, 1e6],
});

export const chem = defineQuantity({
  id: 'chem',
  symbol: '\\mu',
  name: 'Chemical potential',
  dimension: DIM.molarEnergy,
  siUnit: 'J/mol',
  displayUnits: ['J/mol', 'kJ/mol'],
  kind: 'intensive',
  description:
    'Gibbs free energy per mole: matter flows from high μ to low μ, and two phases coexist when their μ are equal.',
  typical: [10, 1e5],
});

// --- Heat transfer and diffusion -----------------------------------------------------

export const kth = defineQuantity({
  id: 'kth',
  symbol: 'k',
  name: 'Thermal conductivity',
  dimension: DIM.thermalConductivity,
  siUnit: 'W/(m·K)',
  displayUnits: ['W/(m·K)'],
  kind: 'intensive',
  description:
    'Heat flux carried through a material for each kelvin per metre of temperature gradient: about 0.03 for still air, 1 for brick, 400 for copper.',
  typical: [1e-2, 500],
});

export const hconv = defineQuantity({
  id: 'hconv',
  symbol: 'h',
  name: 'Heat transfer coefficient',
  dimension: DIM.heatTransferCoefficient,
  siUnit: 'W/(m²·K)',
  displayUnits: ['W/(m²·K)'],
  kind: 'intensive',
  description:
    'Heat flux from a surface into a fluid per kelvin of temperature difference: about 10 for still air, 100 for a breeze, thousands for flowing water.',
  typical: [1, 1e4],
});

export const Rth = defineQuantity({
  id: 'Rth',
  symbol: 'R',
  name: 'Thermal resistance',
  dimension: DIM.thermalResistance,
  siUnit: 'K/W',
  displayUnits: ['K/W'],
  kind: 'extensive',
  description:
    'Temperature difference needed to push one watt through a layer; resistances in series add, like electrical ones.',
  typical: [1e-3, 1e3],
});

export const qflux = defineQuantity({
  id: 'qflux',
  symbol: 'q',
  name: 'Heat flux',
  dimension: DIM.irradiance,
  siUnit: 'W/m²',
  displayUnits: ['W/m²', 'kW/m²'],
  kind: 'intensive',
  description: 'Heat flow rate per unit area of the surface it crosses.',
  typical: [1e-1, 1e6],
});

export const alphaT = defineQuantity({
  id: 'alphaT',
  symbol: '\\alpha',
  name: 'Thermal diffusivity',
  dimension: DIM.diffusivity,
  siUnit: 'm²/s',
  displayUnits: ['m²/s', 'mm²/s'],
  kind: 'intensive',
  description:
    'How fast temperature changes spread through a material: conductivity divided by heat capacity per volume.',
  typical: [1e-8, 1e-3],
});

export const rho = defineQuantity({
  id: 'rho',
  symbol: '\\rho',
  name: 'Density',
  dimension: DIM.density,
  siUnit: 'kg/m³',
  displayUnits: ['kg/m³'],
  kind: 'intensive',
  description: 'Mass per unit volume.',
  typical: [1, 2e4],
});

export const cp = defineQuantity({
  id: 'cp',
  symbol: 'c',
  name: 'Specific heat capacity',
  dimension: DIM.specificHeat,
  siUnit: 'J/(kg·K)',
  displayUnits: ['J/(kg·K)', 'kJ/(kg·K)'],
  kind: 'intensive',
  description: 'Heat needed to warm one kilogram by one kelvin.',
  typical: [100, 5000],
});

export const Bi = defineQuantity({
  id: 'Bi',
  symbol: '\\mathrm{Bi}',
  name: 'Biot number',
  dimension: DIM.none,
  siUnit: '1',
  displayUnits: ['1'],
  kind: 'dimensionless',
  description:
    'Internal conduction resistance over surface convection resistance. Below about 0.1 a body stays nearly uniform in temperature as it cools.',
  typical: [1e-3, 1e2],
});

export const Mlambda = defineQuantity({
  id: 'Mlambda',
  symbol: 'M_\\lambda',
  name: 'Spectral exitance',
  dimension: DIM.spectralExitance,
  siUnit: 'W/m³',
  displayUnits: ['W/(m²·µm)', 'W/(m²·nm)'],
  kind: 'intensive',
  description:
    'Power radiated per unit area of a surface per unit wavelength: the height of the Planck spectrum.',
  typical: [1e-3, 1e14],
});

export const emis = defineQuantity({
  id: 'emis',
  symbol: '\\varepsilon',
  name: 'Emissivity',
  dimension: DIM.none,
  siUnit: '1',
  displayUnits: ['1'],
  kind: 'dimensionless',
  description:
    'Fraction of black-body radiation a surface emits (and, for a gray surface, absorbs): 1 for a black body, about 0.03 for polished silver.',
  typical: [0.02, 1],
});

export const Dcoef = defineQuantity({
  id: 'Dcoef',
  symbol: 'D',
  name: 'Diffusion coefficient',
  dimension: DIM.diffusivity,
  siUnit: 'm²/s',
  displayUnits: ['m²/s', 'µm²/s'],
  kind: 'intensive',
  description:
    'How fast particles spread by random motion: the mean squared displacement grows by 2D per second along each axis.',
  typical: [1e-14, 1e-4],
});

export const msd = defineQuantity({
  id: 'msd',
  symbol: '\\langle r^2 \\rangle',
  name: 'Mean squared displacement',
  dimension: DIM.area,
  siUnit: 'm²',
  displayUnits: ['m²', 'µm²'],
  kind: 'intensive',
  description: 'Average of the squared distance particles have moved from where they started.',
  typical: [1e-14, 1e-2],
});

export const ndim = defineQuantity({
  id: 'ndim',
  symbol: 'd',
  name: 'Number of dimensions',
  dimension: DIM.none,
  siUnit: '1',
  displayUnits: ['1'],
  kind: 'count',
  description: 'Number of spatial directions a particle can move in: 1, 2 or 3.',
  typical: [1, 3],
});

export const zeta = defineQuantity({
  id: 'zeta',
  symbol: '\\zeta',
  name: 'Drag coefficient',
  dimension: DIM.dragCoefficient,
  siUnit: 'kg/s',
  displayUnits: ['kg/s'],
  kind: 'intensive',
  description:
    'Friction force on a particle per unit speed through the fluid; for a sphere, Stokes found ζ = 6πηr.',
  typical: [1e-13, 1e-5],
});

export const etaVisc = defineQuantity({
  id: 'etaVisc',
  symbol: '\\eta',
  name: 'Viscosity',
  dimension: DIM.viscosity,
  siUnit: 'Pa·s',
  displayUnits: ['Pa·s', 'mPa·s'],
  kind: 'intensive',
  description: 'Resistance of a fluid to shear: about 1 mPa·s for water, 18 µPa·s for air.',
  typical: [1e-5, 1],
});

// --- Unit 6: frontiers ------------------------------------------------------------------------

export const Sdot = defineQuantity({
  id: 'Sdot',
  symbol: '\\dot S_{\\mathrm{gen}}',
  name: 'Entropy production rate',
  dimension: DIM.entropyRate,
  siUnit: 'W/K',
  displayUnits: ['W/K', 'mW/K'],
  kind: 'extensive',
  description:
    'Entropy created each second by irreversible processes such as heat flowing down a temperature difference. Never negative.',
  typical: [1e-6, 1e3],
});

export const hspec = defineQuantity({
  id: 'hspec',
  symbol: 'h',
  name: 'Specific enthalpy',
  dimension: DIM.specificEnergy,
  siUnit: 'J/kg',
  displayUnits: ['kJ/kg', 'J/kg'],
  kind: 'intensive',
  description:
    'Enthalpy per kilogram of a working fluid. Only differences matter: steam tables and refrigerant tables fix their own zero.',
  typical: [1e4, 4e6],
});

export const qspec = defineQuantity({
  id: 'qspec',
  symbol: 'q',
  name: 'Specific heat or work',
  dimension: DIM.specificEnergy,
  siUnit: 'J/kg',
  displayUnits: ['kJ/kg', 'J/kg'],
  kind: 'intensive',
  description:
    'Heat or work per kilogram of working fluid passing through a device in a steady-flow cycle.',
  typical: [1e3, 4e6],
});

export const sspec = defineQuantity({
  id: 'sspec',
  symbol: 's',
  name: 'Specific entropy',
  dimension: DIM.specificHeat,
  siUnit: 'J/(kg·K)',
  displayUnits: ['kJ/(kg·K)', 'J/(kg·K)'],
  kind: 'intensive',
  description: 'Entropy per kilogram of a working fluid. Like h, its zero is a table convention.',
  typical: [10, 1e4],
});

export const quality = defineQuantity({
  id: 'quality',
  symbol: 'x',
  name: 'Vapour quality',
  dimension: DIM.none,
  siUnit: '1',
  displayUnits: ['1', '%'],
  kind: 'dimensionless',
  description:
    'The mass fraction of vapour in a boiling liquid–vapour mixture: 0 for saturated liquid, 1 for saturated vapour.',
  typical: [1e-3, 1],
});

export const bits = defineQuantity({
  id: 'bits',
  symbol: 'N',
  name: 'Information',
  dimension: DIM.none,
  siUnit: 'bit',
  displayUnits: ['bit'],
  kind: 'dimensionless',
  description:
    'Amount of information in bits: the number of yes/no answers it takes to specify which of the possibilities holds.',
  typical: [1, 1e12],
});
