import {
  clampParams,
  createRng,
  decodeSnapshot,
  defaultParams,
  exampleModel,
  prepareModel,
} from '@simengr/kernel';
import { describe, expect, it } from 'vitest';
import {
  type Campbell,
  campbellOf,
  diagram,
  exit,
  namesIn,
  place,
  PLOT,
  read,
  spread,
  ticks,
} from './campbell.ts';
import { ENGINES } from './engines.ts';

const engine = ENGINES['torsional-modes']!;
const campbell: Campbell = campbellOf(engine.manifest)!;

/** A preset evaluated: its decoded snapshot, and the results in double precision. */
function evaluated(id: string, over: Record<string, number> = {}) {
  const preset = engine.manifest.presets!.find((p) => p.id === id)!;
  const params = clampParams(engine.params, {
    ...defaultParams(engine.params),
    ...preset.params,
    ...over,
  });
  const model = prepareModel(engine.manifest, exampleModel(engine.manifest, preset.model!)!.model);
  const state: unknown = engine.init(params, createRng(1), model);
  return {
    snap: decodeSnapshot(engine.manifest.snapshot!, engine.snapshot!(state)),
    results: engine.results!(state) as unknown as Record<string, Float64Array>,
    obs: engine.observe(state, params) as Record<string, number>,
    model,
  };
}
const presets = engine.manifest.presets!.map((p) => p.id);

describe('a Campbell diagram to draw', () => {
  it('is found by the snapshot’s fields, with or without the mode shapes', () => {
    expect(campbell.shapes).not.toBeNull();
    expect(campbell.arrays).toContain('modeShapes');
    const { snapshot } = engine.manifest;
    const without = (drop: string) => ({
      ...engine.manifest,
      snapshot: { ...snapshot!, arrays: snapshot!.arrays!.filter((a) => a.key !== drop) },
    });
    expect(campbellOf(without('orders'))).toBeNull();
    expect(campbellOf(without('inertias'))).toMatchObject({
      shapes: null,
      arrays: ['modes', 'orders'],
    });
  });

  it.for(presets)(
    '%s: has the engine’s critical speeds, and counts as it does those in range',
    (id) => {
      const { snap, results, obs } = evaluated(id);
      const d = diagram(campbell, snap);
      const engineOwn = [...results.criticalSpeeds!];
      expect(d.criticals).toHaveLength(engineOwn.length);
      d.criticals.forEach((c, i) => expect(c.speed / engineOwn[i]!).toBeCloseTo(1, 6));
      expect(d.criticals.filter((c) => c.inRange)).toHaveLength(obs.criticalsInRange!);
    },
  );

  it.for(presets)(
    '%s: shows the range, the running speed, the first mode and what it meets',
    (id) => {
      const { snap } = evaluated(id);
      const d = diagram(campbell, snap);
      expect(d.top.speed).toBeGreaterThan(Math.max(d.speed, d.range![1]));
      expect(d.top.frequency).toBeGreaterThan(d.frequencies[0]!);
      for (const c of d.criticals) {
        if (c.speed > d.top.speed) continue;
        const p = place(d, c.speed, c.frequency);
        expect(p.y).toBeGreaterThan(PLOT.top);
        expect(p.y).toBeLessThan(PLOT.bottom);
        // The dot is on both of its lines: the order's runs straight from the origin to its exit.
        const e = exit(d, d.slopes[c.order]!);
        const o = place(d, 0, 0);
        expect((p.y - o.y) * (e.x - o.x)).toBeCloseTo((e.y - o.y) * (p.x - o.x), 1);
      }
    },
  );

  it('still has axes at no speed and with no range', () => {
    const { snap } = evaluated('pump-clear', { speed: 0, rangeLow: 0, rangeHigh: 0 });
    const d = diagram(campbell, snap);
    expect(d.top.speed).toBeGreaterThan(0);
    expect(d.top.frequency).toBeGreaterThan(d.frequencies[0]!);
  });

  it('takes names from the model, and numbers what it does not name', () => {
    const { model, snap } = evaluated('ship-propeller');
    const inertias = read(snap, campbell.shapes!.position).length;
    expect(namesIn(model, 'inertias', inertias, 'inertia')).toEqual([
      'engine',
      'pinion',
      'idler',
      'wheel',
      'propeller',
    ]);
    expect(namesIn(undefined, 'orders', 2, 'order')).toEqual(['order 1', 'order 2']);
  });

  it('puts round numbers on the axes', () => {
    expect(ticks(237)).toEqual([0, 50, 100, 150, 200]);
    expect(ticks(0.9)).toHaveLength(5);
    for (const most of [1, 3, 7, 12, 99, 1e4, 6250]) {
      expect(ticks(most).length).toBeGreaterThan(2);
      expect(ticks(most).length).toBeLessThanOrEqual(7);
    }
    expect(ticks(0)).toEqual([0]);
  });

  it('moves labels apart without changing their order', () => {
    expect(spread([10, 12, 50], 15, 0, 100)).toEqual([10, 25, 50]);
    expect(spread([95, 98], 15, 0, 100)).toEqual([85, 100]);
    expect(spread([], 15, 0, 100)).toEqual([]);
  });
});
