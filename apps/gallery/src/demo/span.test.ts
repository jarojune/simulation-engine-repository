import { createRng, decodeSnapshot, defaultParams } from '@simengr/kernel';
import { describe, expect, it } from 'vitest';
import { ENGINES } from './engines.ts';
import {
  AXIS,
  BEND,
  column,
  endsOf,
  heightAt,
  LEFT,
  magnification,
  place,
  RIGHT,
  smooth,
  spanOf,
} from './span.ts';

const engine = ENGINES.beam!;
const span = spanOf(engine.manifest)!;

/** A decoded snapshot of a beam at rest or released, on these params. */
function snapshot(params: Record<string, number>) {
  const state: unknown = engine.init({ ...defaultParams(engine.params), ...params }, createRng(1));
  return decodeSnapshot(engine.manifest.snapshot!, engine.snapshot!(state));
}

describe('a span to draw', () => {
  it('finds the nodes, their motion and the modes, with the results’ labels and units', () => {
    expect([span.array, span.size]).toEqual(['beam', 10]);
    expect(span.position).toEqual({ key: 'position', index: 0, label: 'Node position', unit: 'm' });
    expect(span.motion).toEqual([
      { key: 'deflection', index: 1, label: 'Deflection', unit: 'm' },
      { key: 'velocity', index: 2, label: 'Velocity', unit: 'm/s' },
      { key: 'staticDeflection', index: 3, label: 'Static deflection', unit: 'm' },
    ]);
    expect(span.rest).toBe(span.motion[2]);
    expect(span.modes).toEqual([4, 5, 6, 7, 8, 9]);
  });

  it('offers no modes without their frequencies', () => {
    const { manifest } = engine;
    const layout = manifest.snapshot!;
    const arrays = layout.arrays!.filter((a) => a.key !== 'frequencies');
    const bare = { ...manifest, snapshot: { ...layout, arrays } };
    expect(spanOf(bare)!.modes).toEqual([]);
  });

  it('reads the supports from the first mode, at every element count', () => {
    const held = [
      ['fixed', 'free'],
      ['pinned', 'pinned'],
      ['fixed', 'fixed'],
    ];
    for (let supports = 0; supports < 3; supports++)
      for (let elements = 8; elements <= 32; elements++) {
        const nodes = snapshot({ supports, elements }).arrays.beam!;
        const ends = endsOf(column(nodes, span.size, span.modes[0]!));
        expect(ends, `supports ${supports}, ${elements} elements`).toEqual(held[supports]);
      }
  });

  it('draws deflections as large as fit, in steps of 1, 2 and 5', () => {
    const fits = BEND / (RIGHT - LEFT);
    expect(magnification(0, 1)).toBe(1);
    expect(magnification(fits, 1)).toBe(1);
    expect(magnification(fits / 4.9, 1)).toBe(2);
    expect(magnification(fits / 5, 1)).toBe(5);
    expect(magnification(3 * fits, 1)).toBeCloseTo(0.2, 12);
    for (let m = 1e-9; m < 1e3; m *= 1.37)
      for (const L of [0.1, 1, 50]) {
        const drawn = (magnification(m, L) * m * (RIGHT - LEFT)) / L;
        expect(drawn).toBeLessThanOrEqual(BEND * (1 + 1e-8));
        expect(drawn).toBeGreaterThan(BEND / 2.5 / (1 + 1e-8));
      }
  });

  it('places the ends at the ends and positive deflections below the line', () => {
    const nodes = snapshot({ preload: 20, L: 4 }).arrays.beam!;
    const w = column(nodes, span.size, span.deflection.index);
    const p = place(column(nodes, span.size, 0), w, 100);
    expect(p[0]).toEqual({ x: LEFT, y: AXIS });
    expect(p[16]!.x).toBe(RIGHT);
    expect(p[16]!.y).toBeCloseTo(AXIS + 100 * w[16]!, 9);
    expect(w[16]).toBeGreaterThan(0);
    expect(heightAt(p, LEFT)).toBe(AXIS);
    expect(heightAt(p, RIGHT)).toBeCloseTo(p[16]!.y, 9);
    expect(heightAt(p, (p[4]!.x + p[5]!.x) / 2)).toBeCloseTo((p[4]!.y + p[5]!.y) / 2, 9);
  });

  it('joins the points with one curve through all of them', () => {
    const line = [0, 1, 2].map((k) => ({ x: 6 * k, y: 3 * k }));
    expect(smooth(line)).toBe('M0 0C1 0.5 4 2 6 3C8 4 11 5.5 12 6');
  });
});
