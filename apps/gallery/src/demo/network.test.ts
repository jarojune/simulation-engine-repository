import { createRng, decodeSnapshot, defaultParams, prepareModel } from '@simengr/kernel';
import { describe, expect, it } from 'vitest';
import { ENGINES } from './engines.ts';
import {
  curves,
  fit,
  HEIGHT,
  labelSides,
  MARGIN,
  networkNames,
  networkOf,
  WIDTH,
} from './network.ts';

const engine = ENGINES['pipe-network']!;
const net = networkOf(engine.manifest)!;

describe('a network to draw', () => {
  it('finds the nodes, the links and their values, with the results’ labels and units', () => {
    expect([net.nodes, net.links, net.kind]).toEqual(['nodes', 'pipes', 2]);
    expect(net.nodeFields).toEqual([
      { key: 'heads', index: 3, label: 'Head', unit: 'm' },
      { key: 'pressures', index: 4, label: 'Pressure head', unit: 'm' },
    ]);
    expect(net.flow).toEqual({ key: 'flows', index: 2, label: 'Flow', unit: 'm³/s' });
  });

  it('names every node and link of every example as its model does', () => {
    for (const { id, model } of engine.manifest.modelInput!.examples) {
      const m = model as unknown as {
        junctions: { id: string }[];
        reservoirs: { id: string }[];
        pipes: { id: string }[];
      };
      const prepared = prepareModel(engine.manifest, model);
      const state: unknown = engine.init(defaultParams(engine.params), createRng(1), prepared);
      const { arrays } = decodeSnapshot(engine.manifest.snapshot!, engine.snapshot!(state));
      const links = arrays[net.links]!;
      const ends = m.pipes.map(
        (_, k) => [links[k * net.linkSize]!, links[k * net.linkSize + 1]!] as const,
      );
      const nodes = [...m.junctions, ...m.reservoirs];
      expect(networkNames(model, ends, nodes.length), id).toEqual({
        nodes: nodes.map((n) => n.id),
        lists: [...m.junctions.map(() => 'junctions'), ...m.reservoirs.map(() => 'reservoirs')],
        links: m.pipes.map((p) => p.id),
        linkList: 'pipes',
      });
    }
  });

  it('numbers what the model does not name', () => {
    expect(networkNames(undefined, [[0, 1]], 2)).toEqual({
      nodes: ['node 1', 'node 2'],
      lists: ['', ''],
      links: ['link 1'],
      linkList: 'links',
    });
  });

  it('fits the nodes to the drawing at one scale, y upwards', () => {
    const at = fit([0, 10, 10], [0, 0, 2]);
    expect(at[0]!.x).toBeCloseTo(MARGIN.x, 9);
    expect(at[1]!.x).toBeCloseTo(WIDTH - MARGIN.x, 9);
    expect(at[2]!.y).toBeLessThan(at[1]!.y);
    expect((at[1]!.y - at[2]!.y) / (at[1]!.x - at[0]!.x)).toBeCloseTo(0.2, 9);
    // One node, or several in one place: the middle.
    expect(fit([3], [4])).toEqual([{ x: WIDTH / 2, y: HEIGHT / 2 }]);
  });

  it('puts a node’s label clear of its links, below when there is a choice', () => {
    // A corner with links right and down; the node to its right; the one below it.
    const at = fit([0, 1, 0], [1, 1, 0]);
    const sides = labelSides(at, [
      [0, 1],
      [0, 2],
    ]);
    expect(sides).toEqual([
      { x: 0, y: -1 },
      { x: 1, y: 0 },
      { x: 0, y: 1 },
    ]);
  });

  it('keeps parallel links apart, whichever way each is drawn, and a single link straight', () => {
    const at = fit([0, 1], [0, 0]);
    const [one] = curves(at, [[0, 1]]);
    expect(one!.middle).toEqual({ x: WIDTH / 2, y: HEIGHT / 2 });
    const middles = curves(at, [
      [0, 1],
      [1, 0],
      [0, 1],
    ]).map((c) => Math.round(c.middle.y));
    expect(new Set(middles).size).toBe(3);
    expect(middles).toContain(HEIGHT / 2);
  });
});
