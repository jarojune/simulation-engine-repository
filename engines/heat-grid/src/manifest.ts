/**
 * Heat Grid's contract v2 manifest (ADR 0011): what the engine computes, in which units, what
 * it conserves and how closely, where its claims were verified, what a step costs, and the
 * sources behind it. Plain data: the gallery renders it and hosts read it.
 *
 * It imports nothing from the engine, so scenes, materials and boundaries appear as numbers
 * (see HEAT_SCENES, MAT and HEAT_BOUNDARY in heat-grid.ts); the tests check them by name.
 */

import type { EngineManifest } from '@simengr/kernel';

/** More substeps per step than this is reported as `heavy-substepping`. */
export const HEAVY_SUBSTEPS = 10;

/** Per metre of depth: heat J/m, heat flow W/m, entropy J/(K·m), entropy rate W/(K·m). */
const heatPerDepth = { kg: 1, m: 1, s: -2 };
const powerPerDepth = { kg: 1, m: 1, s: -3 };
const entropyPerDepth = { kg: 1, m: 1, s: -2, K: -1 };
const entropyRatePerDepth = { kg: 1, m: 1, s: -3, K: -1 };

export const HEAT_GRID_MANIFEST: EngineManifest = {
  id: 'heat-grid',
  version: '0.1.1',
  contract: '2',
  model:
    'Two-dimensional heat conduction in a plate of painted materials, per metre of depth: finite volumes on a square grid, explicit Euler in flux form, with substeps as stability needs',
  observables: [
    { key: 't', quantity: 't', kind: 'instant', label: 'Time' },
    {
      key: 'Tmean',
      quantity: 'T',
      kind: 'instant',
      label: 'Mean temperature',
      description: 'Of the free cells, weighted by heat capacity.',
    },
    {
      key: 'Tmin',
      quantity: 'T',
      kind: 'instant',
      label: 'Lowest temperature',
      description: 'Over all cells, heaters and coolers included.',
    },
    {
      key: 'Tmax',
      quantity: 'T',
      kind: 'instant',
      label: 'Highest temperature',
      description: 'Over all cells, heaters and coolers included.',
    },
    { key: 'Tc', quantity: 'T', kind: 'instant', label: 'Temperature of the centre cell' },
    {
      key: 'flowHot',
      dimension: powerPerDepth,
      unit: 'W/m',
      kind: 'instant',
      label: 'Heat flow from the heaters',
      description: 'Heat the hot cells deliver per second, W/m, during the last substep.',
    },
    {
      key: 'flowCold',
      dimension: powerPerDepth,
      unit: 'W/m',
      kind: 'instant',
      label: 'Heat flow into the coolers',
      description: 'Heat the cold cells absorb per second, W/m, during the last substep.',
    },
    {
      key: 'flowBnd',
      dimension: powerPerDepth,
      unit: 'W/m',
      kind: 'instant',
      label: 'Heat flow out through the edges',
      description: 'W/m, during the last substep. Zero with insulated edges.',
    },
    {
      key: 'Qhot',
      dimension: heatPerDepth,
      unit: 'J/m',
      kind: 'cumulative',
      label: 'Heat delivered by the heaters',
      description: 'J/m since the start.',
    },
    {
      key: 'Qcold',
      dimension: heatPerDepth,
      unit: 'J/m',
      kind: 'cumulative',
      label: 'Heat absorbed by the coolers',
      description: 'J/m since the start.',
    },
    {
      key: 'Qbnd',
      dimension: heatPerDepth,
      unit: 'J/m',
      kind: 'cumulative',
      label: 'Heat lost through the edges',
      description: 'J/m since the start.',
    },
    {
      key: 'balance',
      dimension: heatPerDepth,
      unit: 'J/m',
      kind: 'instant',
      label: 'Energy balance residual',
      description:
        'Energy of the free cells, minus their energy at the start, minus the net heat they received (Q_hot − Q_cold − Q_bnd). Zero up to rounding.',
    },
    {
      key: 'Sgen',
      dimension: entropyRatePerDepth,
      unit: 'W/(m·K)',
      kind: 'instant',
      label: 'Entropy production rate',
      description:
        'Entropy produced per second by heat flowing down temperature differences, over every face and edge, W/(K·m). Never negative.',
    },
    {
      key: 'Sexport',
      dimension: entropyRatePerDepth,
      unit: 'W/(m·K)',
      kind: 'instant',
      label: 'Entropy export rate',
      description:
        'Entropy per second carried out to the coolers and surroundings, less that brought in by the heaters, W/(K·m).',
    },
    {
      key: 'SgenTotal',
      dimension: entropyPerDepth,
      unit: 'J/(m·K)',
      kind: 'cumulative',
      label: 'Entropy produced',
      description: 'J/(K·m) since the start.',
    },
    {
      key: 'SexpTotal',
      dimension: entropyPerDepth,
      unit: 'J/(m·K)',
      kind: 'cumulative',
      label: 'Entropy exported',
      description: 'J/(K·m) since the start.',
    },
    {
      key: 'entropyBalance',
      dimension: entropyPerDepth,
      unit: 'J/(m·K)',
      kind: 'instant',
      label: 'Entropy balance residual',
      description:
        'Entropy of the free cells (Σ C ln T), minus its value at the start, minus the entropy produced less the entropy exported. Slightly negative while temperatures change, by an amount proportional to the substep: explicit steps move T linearly, and ln T is concave.',
    },
    {
      key: 'spread2',
      dimension: { m: 2 },
      kind: 'instant',
      label: 'Spread of the excess heat',
      description:
        'Variance along one axis of the heat above T₀, about its centroid, m². For a hot spot far from the edges it grows as σ₀² + 2αt. Not a number when there is no excess heat.',
    },
    {
      key: 'substeps',
      dimension: {},
      kind: 'instant',
      label: 'Substeps in the last step',
      description: 'How many stable explicit substeps the last step was split into.',
    },
  ],
  inputs: [
    {
      key: 'Thot',
      quantity: 'T',
      min: 250,
      max: 1500,
      default: 373.15,
      param: 'Thot',
      label: 'Hot temperature',
      description: 'Temperature of the heater cells.',
    },
    {
      key: 'Tcold',
      quantity: 'T',
      min: 200,
      max: 1000,
      default: 273.15,
      param: 'Tcold',
      label: 'Cold temperature',
      description: 'Temperature of the cooler cells.',
    },
    {
      key: 'T0',
      quantity: 'T',
      min: 200,
      max: 1000,
      default: 293.15,
      param: 'T0',
      label: 'Ambient temperature',
      description:
        'What held edges are held at and convective edges are cooled towards. Changing it does not change the plate’s starting temperature, which the param sets at init.',
    },
    {
      key: 'hconv',
      quantity: 'hconv',
      min: 1,
      max: 1e4,
      default: 25,
      param: 'hconv',
      label: 'Heat transfer coefficient',
      description: 'Of the air film at convective edges.',
    },
  ],
  ledgers: [
    {
      id: 'energy',
      equation: 'U − U₀ = Q_hot − Q_cold − Q_bnd, for the free cells, per metre of depth',
      residual: 'balance',
      flows: ['Qhot', 'Qcold', 'Qbnd'],
      tolerance: { class: 'rounding', bound: 1e-3 },
    },
    {
      id: 'entropy',
      equation: 'S − S₀ = S_gen − S_export, with S = Σ C ln T over the free cells',
      residual: 'entropyBalance',
      flows: ['SgenTotal', 'SexpTotal'],
      tolerance: { class: 'order', order: 1, bound: 0.5, scale: 'SgenTotal' },
    },
  ],
  snapshot: {
    type: 'float32',
    header: [
      { key: 'nx', dimension: {}, description: 'Cells across.' },
      { key: 'ny', dimension: {}, description: 'Cells down.' },
      { key: 'h', quantity: 'L', description: 'Cell side.' },
      { key: 't', quantity: 't' },
      { key: 'Thot', quantity: 'T', description: 'Temperature of the heater cells.' },
      { key: 'Tcold', quantity: 'T', description: 'Temperature of the cooler cells.' },
      { key: 'Tamb', quantity: 'T', description: 'Ambient temperature at the edges.' },
      { key: 'substeps', dimension: {}, description: 'Substeps in the last step.' },
    ],
    arrays: [
      {
        key: 'T',
        count: ['nx', 'ny'],
        description: 'Cell temperatures, K, row by row: cell (i, j) is at j·nx + i.',
      },
      {
        key: 'codes',
        count: ['nx', 'ny'],
        description:
          'Material index + 16 × cell kind (0 free, 1 heater, 2 cooler), in the same order. Materials: 0 air, 1 foam, 2 wood, 3 water, 4 brick, 5 glass, 6 steel, 7 aluminium, 8 copper.',
      },
    ],
  },
  envelope: {
    params: {
      Thot: { min: 250, max: 400 },
      T0: { min: 250, max: 400 },
    },
    inputs: {
      Thot: { min: 250, max: 400 },
      Tcold: { min: 250, max: 400 },
      T0: { min: 250, max: 400 },
    },
    notes: [
      'Material properties are constants at room temperature (CRC Handbook, Incropera), so the reference-data claim holds only from 250 K to 400 K, and that is the verified range of the temperatures. Nothing melts, freezes or burns: water is liquid only from 273.15 K to 373.15 K.',
      'The inputs bound the temperatures in effect. The params Thot and T0 are bounded too, because they also set starting temperatures: the plate starts at T0, and the hot spot and the block start at Thot.',
      'The ledgers and claims hold for any number of substeps. More than 10 substeps per step is reported as heavy substepping: it costs time, not accuracy.',
      'Ledger bounds were measured over 400 random runs of 200 steps in this envelope, and runs of up to 50 000 steps on the largest plates. Energy: at most 5 × 10⁻⁴ J/m, about 2 × 10⁻¹³ of the plate’s energy. Entropy: at most 0.28 of the entropy produced, in the first steps after a sharp start; below 0.05 once the temperature profile is smooth.',
      'Painting and equalize start the ledgers afresh: they hold from the last such action on.',
    ],
  },
  cost: {
    per: 'cell × substep',
    ns: [18, 35],
    machine: 'Intel Xeon 2.10 GHz cloud VM (4 vCPUs), Linux 6.18, Node 22.23.5',
    measured: '2026-12-11',
    notes:
      'A step costs cells × substeps of this: about 60 µs at 64 cells with one substep. The scene’s timestep needs one substep; painting in a more conductive material needs more (copper in a wood plate: 521, so a 64-cell step takes 24–42 ms, longer than a 60 Hz frame). observe sums over the grid: 40–60 µs at 64 cells; snapshot 7–11 µs.',
  },
  references: [
    {
      key: 'incropera',
      locator: 'chs. 2–5 and appendix A',
      supports:
        'the heat equation, thermal resistances in series and parallel, lumped cooling and finite-difference energy balances; material properties',
    },
    {
      key: 'lienhard',
      locator: 'chs. 2 and 4–5',
      supports: 'conduction, thermal resistance and lumped cooling',
    },
    {
      key: 'patankar',
      locator: 'ch. 4',
      supports: 'finite volumes, and the harmonic-mean conductance of a face between two materials',
    },
    { key: 'crc', supports: 'material properties at room temperature' },
    {
      key: 'kondepudi-prigogine',
      supports: 'entropy production by heat flow down a temperature gradient',
    },
    { key: 'fourier-1822', supports: 'the theory of heat conduction' },
    { key: 'newton-1701', supports: 'Newton’s law of cooling' },
  ],
  presets: [
    {
      id: 'slab',
      label: 'Steel slab between a heater and a cooler',
      description:
        'The default: heat flows across a steel plate from a hot column to a cold one and settles into a straight-line profile.',
      params: { scene: 1, material: 6 },
    },
    {
      id: 'hot-spot',
      label: 'A hot spot spreads in copper',
      description: 'A disc at 373 K in a copper plate at 293 K spreads and flattens out.',
      params: { scene: 0, material: 8 },
    },
    {
      id: 'series',
      label: 'Brick and foam in series',
      description: 'Two layers between a heater and a cooler: the foam takes almost all the drop.',
      params: { scene: 2 },
    },
    {
      id: 'parallel',
      label: 'Aluminium and steel side by side',
      description: 'Two strips between a heater and a cooler: their conductances add.',
      params: { scene: 3 },
    },
    {
      id: 'block-in-air',
      label: 'Hot aluminium block cooled by air',
      description:
        'A hot block in still air, in a plate whose edges lose heat to air at 293 K. The air around the block only conducts: the model has no convection inside the plate, which in a real room would carry heat away from the block much faster.',
      params: { scene: 4, boundary: 2, hconv: 25 },
    },
  ],
};
