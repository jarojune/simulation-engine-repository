import { describe, expect, it } from 'vitest';
import { ENGINE_PACKAGES } from '../engines.ts';
import { ENGINES } from './engines.ts';
import { actionLabel, demoSpec, MAX_CHARTS, presetModel, short } from './spec.ts';

describe('live demo spec', () => {
  it('serves every engine that has a page, and no other', () => {
    const paged = ENGINE_PACKAGES.map((p) => p.packageName.replace('@simengr/', '')).sort();
    expect(Object.keys(ENGINES).sort()).toEqual(paged);
    for (const [id, engine] of Object.entries(ENGINES)) expect(engine.id).toBe(id);
  });

  it.for(Object.keys(ENGINES))('%s: controls, readouts and charts from the manifest', (id) => {
    const engine = ENGINES[id]!;
    const spec = demoSpec(engine);
    const m = engine.manifest;
    // Every param has a control, unless an input sets it live; every input has one.
    const mirrored = new Set((m.inputs ?? []).map((i) => i.param));
    expect(spec.params.map((c) => c.key).sort()).toEqual(
      Object.keys(engine.params)
        .filter((k) => !mirrored.has(k))
        .sort(),
    );
    expect(spec.inputs.map((c) => c.key)).toEqual((m.inputs ?? []).map((i) => i.key));
    // A control's range, shown in its display unit, converts back to the spec's own.
    for (const c of spec.params) {
      const p = engine.params[c.key]!;
      if (c.options) continue;
      expect(c.fromDisplay(c.toDisplay(p.default))).toBeCloseTo(p.default, 9);
      expect(c.min).toBeLessThanOrEqual(c.toDisplay(p.default) * (1 + 1e-12) + 1e-300);
    }
    expect(spec.readouts.map((r) => r.key)).toEqual(
      m.observables.filter((o) => o.key !== 't').map((o) => o.key),
    );
    if (!spec.steady) expect(spec.charts.length).toBeGreaterThan(0);
    expect(spec.charts.length).toBeLessThanOrEqual(MAX_CHARTS);
    expect(spec.presets.length).toBeGreaterThanOrEqual(2);
  });

  it('a steady engine: no strip charts, the same controls and readouts (ADR 0031)', () => {
    const pipes = ENGINES['pipe-network']!;
    const inTime = demoSpec(pipes);
    const steady = demoSpec({ ...pipes, manifest: { ...pipes.manifest, steady: true } });
    expect([inTime.steady, steady.steady]).toEqual([false, true]);
    expect(steady.charts).toEqual([]);
    expect(steady.readouts).toEqual(inTime.readouts);
    expect(steady.inputs.map((c) => c.key)).toEqual(inTime.inputs.map((c) => c.key));
  });

  it('pictures the snapshot arrays that are grids, and only those', () => {
    const grids = Object.fromEntries(
      Object.entries(ENGINES).map(([id, e]) => [id, demoSpec(e).grids.map((g) => g.key)]),
    );
    expect(grids).toEqual({
      'heat-grid': ['T', 'codes'],
      'thermal-network': [],
      'quanta-exchange': [],
      'monte-carlo': ['spins'],
      'particle-lab': [],
      'piston-lab': [],
      'vibration-lab': [],
      'pipe-network': [],
      driveline: [],
      beam: [],
      'torsional-modes': [],
    });
  });

  it('draws the networks snapshots hold, and only those', () => {
    const networks = Object.entries(ENGINES)
      .filter(([, e]) => demoSpec(e).network)
      .map(([id]) => id);
    expect(networks).toEqual(['pipe-network']);
  });

  it('draws the spans snapshots hold, and only those, and charts their motion first', () => {
    const spans = Object.entries(ENGINES)
      .filter(([, e]) => demoSpec(e).span)
      .map(([id]) => id);
    expect(spans).toEqual(['beam']);
    expect(demoSpec(ENGINES.beam!).charts.map((c) => c.key)).toEqual([
      'deflection',
      'staticDeflection',
      'velocity',
      'E',
    ]);
  });

  it('draws the Campbell diagrams snapshots hold, and only those', () => {
    const diagrams = Object.entries(ENGINES)
      .filter(([, e]) => demoSpec(e).campbell)
      .map(([id]) => id);
    expect(diagrams).toEqual(['torsional-modes']);
  });

  it('gives a preset the model it names, the first example without one, or none', () => {
    const pipes = ENGINES['pipe-network']!;
    const { examples } = pipes.manifest.modelInput!;
    expect(presetModel(pipes, undefined)).toBe(examples[0]!.model);
    for (const p of pipes.manifest.presets!)
      expect(presetModel(pipes, p)).toBe(examples.find((e) => e.id === p.model)!.model);
    const heat = ENGINES['heat-grid']!;
    expect(presetModel(heat, heat.manifest.presets![0])).toBeUndefined();
  });

  it('offers buttons for the actions that take no arguments', () => {
    // Heat Grid's paint takes a brush's cell, so it is no button; equalize takes nothing.
    expect(demoSpec(ENGINES['heat-grid']!).actions.map((a) => a.name)).toEqual(['equalize']);
    expect(demoSpec(ENGINES['piston-lab']!).actions.map((a) => a.name)).toContain(
      'removePartition',
    );
    expect(actionLabel('removePartition')).toBe('Remove partition');
  });

  it('shows params in their display unit and inputs that set one in the same', () => {
    const piston = demoSpec(ENGINES['piston-lab']!);
    const H = piston.inputs.find((c) => c.key === 'H')!;
    expect(H.unit).toBe('nm');
    expect(H.toDisplay(2.043e-8)).toBeCloseTo(20.43, 9);
    expect(H.fromDisplay(20.43)).toBeCloseTo(2.043e-8, 20);
    const mc = demoSpec(ENGINES['monte-carlo']!);
    expect(mc.params.find((c) => c.key === 'L')!.unit).toBe('');
    expect(mc.stepName).toBe('sweep');
  });

  it('writes live values short', () => {
    expect(short(373.1543)).toBe('373.2');
    expect(short(-0.000123456)).toBe('−1.235 × 10⁻⁴');
    expect(short(undefined)).toBe('—');
    expect(short(Number.NaN)).toBe('—');
    expect(short(0)).toBe('0');
  });
});
