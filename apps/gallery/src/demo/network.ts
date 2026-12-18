/**
 * A network to draw, worked out from a snapshot and the run's model alone: which snapshot
 * arrays hold its nodes and links, what each is called, and where everything goes. Nothing here
 * is specific to an engine, and nothing touches the DOM, so the tests check it in Node
 * (network-picture.ts draws it).
 *
 * A snapshot holds a network when one of its arrays has the fields `x` and `y` (the nodes) and
 * another `from` and `to` (the links, as positions among the nodes), each with at least one
 * more field to show. A node field called `kind` sorts the nodes: 0 is drawn as a circle,
 * anything else as a square. A field named like one of the engine's `results` takes its label
 * and unit.
 */

import type { EngineManifest, SnapshotArray } from '@simengr/kernel';
import { unitOf } from '../format.ts';

/** One number per node or link: its place in the record, and how to name it. */
export interface NetworkField {
  readonly key: string;
  readonly index: number;
  readonly label: string;
  readonly unit: string;
}

export interface Network {
  /** The snapshot array of the nodes, its record length, and the fields that place them. */
  readonly nodes: string;
  readonly nodeSize: number;
  readonly x: number;
  readonly y: number;
  /** The field that sorts the nodes, or −1. */
  readonly kind: number;
  readonly nodeFields: readonly NetworkField[];
  readonly links: string;
  readonly linkSize: number;
  readonly from: number;
  readonly to: number;
  /** The links' signed value: positive from `from` to `to`. */
  readonly flow: NetworkField;
}

/** The network in an engine's snapshot, or null if it has none. */
export function networkOf(manifest: EngineManifest): Network | null {
  const arrays = manifest.snapshot?.arrays ?? [];
  const having = (a: string, b: string): SnapshotArray | undefined =>
    arrays.find((s) => s.fields?.includes(a) && s.fields.includes(b));
  const nodes = having('x', 'y');
  const links = having('from', 'to');
  if (!nodes || !links) return null;
  const shown = (a: SnapshotArray, placing: readonly string[]): NetworkField[] =>
    a
      .fields!.map((key, index) => {
        const result = manifest.results?.find((r) => r.key === key);
        return { key, index, label: result?.label ?? key, unit: result ? unitOf(result) : '' };
      })
      .filter((f) => !placing.includes(f.key));
  const nodeFields = shown(nodes, ['x', 'y', 'kind']);
  const [flow] = shown(links, ['from', 'to']);
  if (!nodeFields.length || !flow) return null;
  return {
    nodes: nodes.key,
    nodeSize: nodes.fields!.length,
    x: nodes.fields!.indexOf('x'),
    y: nodes.fields!.indexOf('y'),
    kind: nodes.fields!.indexOf('kind'),
    nodeFields,
    links: links.key,
    linkSize: links.fields!.length,
    from: links.fields!.indexOf('from'),
    to: links.fields!.indexOf('to'),
    flow,
  };
}

/** What the model calls each node and link, and which of its lists each node is in. */
export interface NetworkNames {
  readonly nodes: readonly string[];
  /** The model's list that holds the node: 'junctions', 'reservoirs'. Empty when not found. */
  readonly lists: readonly string[];
  readonly links: readonly string[];
  /** The model's name for its links: 'pipes'. */
  readonly linkList: string;
}

type Item = Readonly<Record<string, unknown>>;

/**
 * Names from the model: its list of `{ id, from, to }` items as long as the links names them in
 * order, and their `from` and `to` name the nodes at their ends. Anything the model does not
 * name is numbered, from 1.
 */
export function networkNames(
  model: unknown,
  ends: readonly (readonly [number, number])[],
  nodeCount: number,
): NetworkNames {
  const nodes = Array.from({ length: nodeCount }, (_, k) => `node ${k + 1}`);
  const links = ends.map((_, k) => `link ${k + 1}`);
  const lists = nodes.map(() => '');
  const all = Object.entries((model ?? {}) as Item).filter((e): e is [string, Item[]] =>
    Array.isArray(e[1]),
  );
  const named = (i: Item) => [i.id, i.from, i.to].every((v) => typeof v === 'string');
  const found = all.find(([, items]) => items.length === ends.length && items.every(named));
  if (!found) return { nodes, links, lists, linkList: 'links' };
  const [linkList, items] = found;
  items.forEach((item, k) => {
    links[k] = item.id as string;
    const [from, to] = ends[k]!;
    nodes[from] = item.from as string;
    nodes[to] = item.to as string;
  });
  const listOf = new Map<unknown, string>();
  for (const [list, members] of all)
    if (list !== linkList) for (const m of members) listOf.set(m.id, list);
  return { nodes, links, linkList, lists: nodes.map((id) => listOf.get(id) ?? '') };
}

/** The drawing's size, in its own units, and the room kept round the network for labels. */
export const WIDTH = 640;
export const HEIGHT = 360;
export const MARGIN = { x: 84, y: 48 };
/** How far apart parallel links bow out. */
const BOW = 52;

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A link as a quadratic curve from a to b through its middle, and its direction there. */
export interface Curve {
  readonly a: Point;
  readonly control: Point;
  readonly b: Point;
  readonly middle: Point;
  /** Direction from a to b, degrees clockwise from the x axis (the drawing's y runs down). */
  readonly angle: number;
}

/** Fit points to the drawing at one scale for both axes, y upwards, centred. */
export function fit(xs: readonly number[], ys: readonly number[]): Point[] {
  const range = (v: readonly number[]): [number, number] => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const u of v) {
      if (u < lo) lo = u;
      if (u > hi) hi = u;
    }
    return [lo, hi];
  };
  const [x0, x1] = range(xs);
  const [y0, y1] = range(ys);
  const scale = Math.min(
    x1 > x0 ? (WIDTH - 2 * MARGIN.x) / (x1 - x0) : Infinity,
    y1 > y0 ? (HEIGHT - 2 * MARGIN.y) / (y1 - y0) : Infinity,
  );
  const s = Number.isFinite(scale) ? scale : 0;
  return xs.map((x, k) => ({
    x: WIDTH / 2 + s * (x - (x0 + x1) / 2),
    y: HEIGHT / 2 - s * (ys[k]! - (y0 + y1) / 2),
  }));
}

/** Each link's curve: straight, or bowed apart from the others that join the same two nodes. */
export function curves(
  at: readonly Point[],
  ends: readonly (readonly [number, number])[],
): Curve[] {
  const key = ([a, b]: readonly [number, number]) => (a < b ? `${a},${b}` : `${b},${a}`);
  const total = new Map<string, number>();
  for (const e of ends) total.set(key(e), (total.get(key(e)) ?? 0) + 1);
  const drawn = new Map<string, number>();
  return ends.map((e) => {
    const a = at[e[0]]!;
    const b = at[e[1]]!;
    const k = drawn.get(key(e)) ?? 0;
    drawn.set(key(e), k + 1);
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    // The side is measured from the lower-numbered node, so that a link drawn the other way
    // round does not bow onto its neighbour.
    const side = e[0] < e[1] ? 1 : -1;
    const bow = side * (k - (total.get(key(e))! - 1) / 2) * BOW;
    const n = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return {
      a,
      b,
      middle: { x: mid.x + bow * n.x, y: mid.y + bow * n.y },
      control: { x: mid.x + 2 * bow * n.x, y: mid.y + 2 * bow * n.y },
      angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
    };
  });
}

/**
 * Where each node's label goes, as a unit direction from the node: below, above, right or left,
 * whichever is turned furthest from the node's links, and the first of those that tie.
 */
export function labelSides(
  at: readonly Point[],
  ends: readonly (readonly [number, number])[],
): Point[] {
  const sides: readonly Point[] = [
    { x: 0, y: 1 },
    { x: 0, y: -1 },
    { x: 1, y: 0 },
    { x: -1, y: 0 },
  ];
  const links = at.map((): Point[] => []);
  for (const [a, b] of ends) {
    const dx = at[b]!.x - at[a]!.x;
    const dy = at[b]!.y - at[a]!.y;
    const length = Math.hypot(dx, dy) || 1;
    links[a]!.push({ x: dx / length, y: dy / length });
    links[b]!.push({ x: -dx / length, y: -dy / length });
  }
  // The cosine of the angle to the nearest link: least is furthest, with ties to rounding.
  const nearest = (side: Point, k: number) =>
    Math.max(-1, ...links[k]!.map((l) => l.x * side.x + l.y * side.y));
  return at.map((_, k) =>
    sides.reduce((best, side) => (nearest(side, k) < nearest(best, k) - 1e-9 ? side : best)),
  );
}

/**
 * Flows this far below the largest are drawn as none: thin and dashed, with no arrow. A
 * balanced pipe carries only rounding, and its direction means nothing.
 */
export const STILL = 1e-6;
