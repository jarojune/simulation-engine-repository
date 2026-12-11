import { readFileSync, readdirSync } from 'node:fs';
import { createRng, defaultInputs, defaultParams } from '@simengr/kernel';
import {
  type GoldenFile,
  type RunCase,
  checkModelCard,
  claimIdsIn,
  conformance,
  defaultCases,
} from '@simengr/verify/conformance';
import { describe, expect, it } from 'vitest';
import {
  CELL,
  HEAT_BOUNDARY,
  HEAT_MATERIALS,
  HEAT_SCENES,
  MAT,
  PAINT,
  type HeatGridInputs,
  type HeatGridParams,
  heatGrid,
  observeHeatGrid,
} from './heat-grid.js';
import { HEAVY_SUBSTEPS } from './manifest.js';

const golden = JSON.parse(
  readFileSync(new URL('../golden/heat-grid.json', import.meta.url), 'utf8'),
) as GoldenFile;
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

/** The presets, plus runs that paint, drive inputs and re-initialise. */
const cases: RunCase[] = [
  ...defaultCases(heatGrid),
  {
    name: 'wood plate painted with glass, a heater and a cooler, then repainted',
    params: { scene: HEAT_SCENES.blank, material: MAT.wood! },
    steps: 400,
    every: 50,
    events: [
      { at: 0, action: 'paint', args: [20, 12, 4, PAINT.material, MAT.glass!] },
      { at: 0, action: 'paint', args: [8, 8, 2, PAINT.hot, 0] },
      { at: 0, action: 'paint', args: [55, 30, 2, PAINT.cold, 0] },
      { at: 200, action: 'paint', args: [32, 20, 3, PAINT.temperature, 360] },
      { at: 300, action: 'equalize' },
    ],
  },
  {
    name: 'slab with convective edges, driven by inputs, then a param and a paint',
    params: { scene: HEAT_SCENES.slab, boundary: HEAT_BOUNDARY.convection },
    steps: 400,
    every: 50,
    events: [
      { at: 50, inputs: { Thot: 400 } },
      { at: 100, inputs: { Tcold: 250 } },
      { at: 150, inputs: { T0: 310 } },
      { at: 200, inputs: { hconv: 100 } },
      { at: 250, params: { boundary: HEAT_BOUNDARY.held } },
      { at: 300, action: 'paint', args: [10, 10, 2, PAINT.material, MAT.copper!] },
    ],
  },
  {
    name: 'slab, grid changed mid-run (fresh init)',
    params: { scene: HEAT_SCENES.slab },
    steps: 300,
    every: 50,
    events: [{ at: 150, params: { nx: 32 } }],
  },
];

describe('Heat Grid: golden traces', () => {
  it('were recorded from thermo-explore before the move', () => {
    expect(golden.source).toBe('jarojune/thermo-explore@d6d551c104f470b5ade3abf26f71a1175aaa7c39');
    expect(golden.traces).toHaveLength(39);
  });
});

conformance(heatGrid, {
  module: { url: new URL('./heat-grid.ts', import.meta.url).href, export: 'heatGrid' },
  cases,
  golden,
});

function setup(over: Partial<HeatGridParams> = {}) {
  const p = { ...defaultParams(heatGrid.params), ...over } as HeatGridParams;
  const rng = createRng(1);
  return { p, rng, s: heatGrid.init(p, rng) };
}

describe('Heat Grid: contract v2', () => {
  it('the model card is in step with the manifest and the claims', () => {
    const card = readFileSync(new URL('../MODEL.md', import.meta.url), 'utf8');
    const dir = new URL('./', import.meta.url);
    const tests = readdirSync(dir)
      .filter((f) => f.endsWith('.test.ts'))
      .map((f) => readFileSync(new URL(f, dir), 'utf8'));
    const claims = claimIdsIn('heat-grid', tests);
    expect(claims.length).toBeGreaterThan(5);
    expect(checkModelCard(heatGrid, card, claims)).toEqual([]);
  });

  it('the manifest names the package version', () => {
    expect(heatGrid.manifest.version).toBe(pkg.version);
  });

  it('presets and the snapshot description use the engine’s scene and material numbers', () => {
    const preset = (id: string) => heatGrid.manifest.presets!.find((x) => x.id === id)!.params;
    expect(preset('slab')).toEqual({ scene: HEAT_SCENES.slab, material: MAT.steel });
    expect(preset('hot-spot')).toEqual({ scene: HEAT_SCENES.pulse, material: MAT.copper });
    expect(preset('series')).toEqual({ scene: HEAT_SCENES.series });
    expect(preset('parallel')).toEqual({ scene: HEAT_SCENES.parallel });
    expect(preset('block-in-air')).toEqual({
      scene: HEAT_SCENES.block,
      boundary: HEAT_BOUNDARY.convection,
      hconv: 25,
    });
    const codes = heatGrid.manifest.snapshot!.arrays!.find((a) => a.key === 'codes')!;
    const listed = HEAT_MATERIALS.map((m, i) => `${i} ${m.id}`).join(', ');
    expect(codes.description).toContain(`Materials: ${listed}.`);
    expect(codes.description).toContain(
      `(${CELL.free} free, ${CELL.hot} heater, ${CELL.cold} cooler)`,
    );
  });

  it('inputs start from the params they mirror', () => {
    const inputs = defaultInputs<HeatGridInputs>(heatGrid.manifest);
    const p = defaultParams(heatGrid.params);
    for (const k of ['Thot', 'Tcold', 'T0', 'hconv'] as const) expect(inputs[k]).toBe(p[k]);
  });

  it('an input wins over its param, and survives painting', () => {
    const { p, rng, s } = setup({ scene: HEAT_SCENES.slab, boundary: HEAT_BOUNDARY.convection });
    const ref = setup({
      scene: HEAT_SCENES.slab,
      boundary: HEAT_BOUNDARY.convection,
      Thot: 350,
      hconv: 400,
    });
    heatGrid.applyInputs!(s, { Thot: 350, Tcold: p.Tcold, T0: p.T0, hconv: 400 }, p);
    expect(s.T[0]).toBe(350);
    expect(s.gEdge).toEqual(ref.s.gEdge);
    // Painting rebuilds the grid from the params, but keeps the coefficient in effect.
    heatGrid.actions!.paint!(s, p, rng, [20, 10, 2, PAINT.hot, 0]);
    expect(s.T[10 * s.nx + 20]).toBe(350);
    expect(s.gEdge).toEqual(ref.s.gEdge);
  });

  it('the ambient input does not change the starting temperature', () => {
    const { p, s } = setup({ scene: HEAT_SCENES.blank, boundary: HEAT_BOUNDARY.held });
    heatGrid.applyInputs!(s, { Thot: p.Thot, Tcold: p.Tcold, T0: 350, hconv: p.hconv }, p);
    expect(s.Tamb).toBe(350);
    expect(observeHeatGrid(s).Tmean).toBe(p.T0);
  });

  it('diagnostics: nothing for a preset inside the envelope', () => {
    for (const preset of heatGrid.manifest.presets!) {
      const { p, rng, s } = setup(preset.params);
      for (let i = 0; i < 50; i++) heatGrid.step(s, p, heatGrid.timestep(p), rng);
      expect(heatGrid.diagnostics!(s, p)).toEqual([]);
    }
  });

  it('diagnostics: temperatures outside the envelope, from params and from inputs', () => {
    const { p, s } = setup({ T0: 500 });
    expect(heatGrid.diagnostics!(s, p).map((d) => [d.code, d.key])).toEqual([
      ['out-of-envelope', 'T0'],
      ['out-of-envelope', 'T0'],
    ]);
    const q = setup();
    heatGrid.applyInputs!(q.s, { Thot: 1000, Tcold: q.p.Tcold, T0: q.p.T0, hconv: 25 }, q.p);
    const d = heatGrid.diagnostics!(q.s, q.p);
    expect(d.map((x) => [x.code, x.key])).toEqual([['out-of-envelope', 'Thot']]);
    expect(d[0]!.message).toMatch(/^input Thot = 1000 is outside the verified envelope/);
  });

  it('diagnostics: heavy substepping, after painting copper into wood', () => {
    const { p, rng, s } = setup({ scene: HEAT_SCENES.blank, material: MAT.wood! });
    heatGrid.actions!.paint!(s, p, rng, [20, 12, 4, PAINT.material, MAT.copper!]);
    heatGrid.step(s, p, heatGrid.timestep(p), rng);
    expect(s.substeps).toBeGreaterThan(HEAVY_SUBSTEPS);
    const d = heatGrid.diagnostics!(s, p);
    expect(d.map((x) => [x.code, x.severity])).toEqual([['heavy-substepping', 'info']]);
  });

  it('diagnostics: a ledger past its bound', () => {
    const { p, rng, s } = setup();
    heatGrid.step(s, p, heatGrid.timestep(p), rng);
    s.U0 -= 1; // as if 1 J/m had appeared from nowhere
    const d = heatGrid.diagnostics!(s, p);
    expect(d.map((x) => [x.code, x.key])).toEqual([['ledger-drift', 'balance']]);
  });
});
