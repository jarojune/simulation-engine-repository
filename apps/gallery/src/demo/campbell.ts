/**
 * A Campbell diagram to draw, worked out from a snapshot alone: how the natural frequencies of
 * something that turns compare, at every running speed, with the frequencies of the torques that
 * come round with its turning. Nothing here is specific to an engine, and nothing touches the DOM,
 * so the tests check it in Node (campbell-picture.ts draws it).
 *
 * A snapshot holds a Campbell diagram when it has an array `modes` with the field `frequencies`, an
 * array `orders` with the field `slope` (an order's frequency over the running speed), and `speed`
 * in its header, all in rad/s. `rangeLow`, `rangeHigh` and `margin` in the header mark the speeds it
 * is meant to run at. If it also has `inertias` with a `position`, `springs` with `from`, `to` and
 * `springTorques`, and `modeShapes`, a mode's shape can be drawn along the line.
 */

import type { EngineManifest } from '@simengr/kernel';

/** What a decoded snapshot gives. */
export interface Snap {
  readonly header: Readonly<Record<string, number>>;
  readonly arrays: Readonly<Record<string, Float32Array>>;
}

/** Where the diagram's numbers are in the snapshot. */
export interface Campbell {
  readonly frequency: Column;
  readonly slope: Column;
  readonly shapes: {
    readonly position: Column;
    readonly from: Column;
    readonly to: Column;
    readonly torque: Column;
    /** The array of shapes: one mode after another, an angle for each inertia. */
    readonly angles: string;
  } | null;
  /** The snapshot arrays drawn here, which are then no grids. */
  readonly arrays: readonly string[];
}

/** One field of an array of records. */
export interface Column {
  readonly array: string;
  readonly size: number;
  readonly index: number;
}

/** The Campbell diagram in an engine's snapshot, or null if it has none. */
export function campbellOf(manifest: EngineManifest): Campbell | null {
  const { header = [], arrays = [] } = manifest.snapshot ?? {};
  const find = (array: string, field: string): Column | null => {
    const fields = arrays.find((a) => a.key === array)?.fields ?? [];
    const index = fields.indexOf(field);
    return index < 0 ? null : { array, size: fields.length, index };
  };
  const frequency = find('modes', 'frequencies');
  const slope = find('orders', 'slope');
  if (!frequency || !slope || !header.some((h) => h.key === 'speed')) return null;
  const position = find('inertias', 'position');
  const [from, to, torque] = ['from', 'to', 'springTorques'].map((f) => find('springs', f));
  const angles = arrays.find((a) => a.key === 'modeShapes');
  const shapes =
    position && from && to && torque && angles
      ? { position, from, to, torque, angles: angles.key }
      : null;
  return {
    frequency,
    slope,
    shapes,
    arrays: ['modes', 'orders', ...(shapes ? ['inertias', 'springs', 'modeShapes'] : [])],
  };
}

/** One field's value in every record. */
export function read(snap: Snap, c: Column): number[] {
  const data = snap.arrays[c.array] ?? new Float32Array();
  return Array.from({ length: Math.floor(data.length / c.size) }, (_, i) =>
    Number(data[i * c.size + c.index]),
  );
}

/** The ids in one list of a model, or a numbered name for each where it gives none. */
export function namesIn(model: unknown, list: string, count: number, one: string): string[] {
  const items = (model as Record<string, unknown> | undefined)?.[list];
  return Array.from({ length: count }, (_, i) => {
    const id = Array.isArray(items) ? (items[i] as { id?: unknown } | undefined)?.id : undefined;
    return typeof id === 'string' ? id : `${one} ${i + 1}`;
  });
}

/** The drawing's size and its plot's edges, in its own units. */
export const WIDTH = 640;
export const HEIGHT = 400;
export const PLOT = { left: 60, right: WIDTH - 92, top: 46, bottom: HEIGHT - 44 } as const;

/** Where an order meets a mode. */
export interface Critical {
  readonly order: number;
  readonly mode: number;
  readonly speed: number;
  readonly frequency: number;
  /** In the operating range, or within the margin of it: the speeds to keep clear of. */
  readonly inRange: boolean;
}

export interface Diagram {
  readonly speed: number;
  readonly range: readonly [number, number] | null;
  readonly frequencies: readonly number[];
  readonly slopes: readonly number[];
  /** Every order with every mode, order by order. */
  readonly criticals: readonly Critical[];
  /** The ends of the axes, rad/s. */
  readonly top: { readonly speed: number; readonly frequency: number };
}

/**
 * The diagram's lines and axes. The speeds reach a quarter past the operating range and the running
 * speed. The frequencies reach past the highest mode that an order meets by then, and always past
 * the lowest mode.
 */
export function diagram(c: Campbell, snap: Snap): Diagram {
  const { speed = 0, rangeLow, rangeHigh, margin = 0 } = snap.header;
  const frequencies = read(snap, c.frequency);
  const slopes = read(snap, c.slope);
  const range: Diagram['range'] =
    rangeLow === undefined || rangeHigh === undefined ? null : [rangeLow, rangeHigh];
  const near = (at: number) =>
    range !== null && at * (1 - margin) <= range[1] && at * (1 + margin) >= range[0];
  const criticals = slopes.flatMap((slope, order) =>
    frequencies.map((frequency, mode): Critical => {
      const at = frequency / slope;
      return { order, mode, speed: at, frequency, inRange: near(at) };
    }),
  );
  const fastest = 1.25 * (Math.max(speed, range?.[1] ?? 0) || (criticals[0]?.speed ?? 1));
  const met = criticals.filter((x) => x.speed <= fastest).map((x) => x.frequency);
  return {
    speed,
    range,
    frequencies,
    slopes,
    criticals,
    top: { speed: fastest, frequency: 1.15 * Math.max(frequencies[0] ?? 1, ...met) },
  };
}

/** A point of the plot from a speed and a frequency. */
export function place(d: Diagram, speed: number, frequency: number): { x: number; y: number } {
  const { left, right, top, bottom } = PLOT;
  return {
    x: left + (speed / d.top.speed) * (right - left),
    y: bottom - (frequency / d.top.frequency) * (bottom - top),
  };
}

/** Where an order's line leaves the plot: through its top, or at its right edge. */
export function exit(
  d: Diagram,
  slope: number,
): { readonly x: number; readonly y: number; readonly side: 'top' | 'right' } {
  const high = slope * d.top.speed;
  return high >= d.top.frequency
    ? { ...place(d, d.top.frequency / slope, d.top.frequency), side: 'top' }
    : { ...place(d, d.top.speed, high), side: 'right' };
}

/** Round numbers from 0 up to `most`, at most `count` steps of 1, 2 or 5 times a power of ten. */
export function ticks(most: number, count = 6): number[] {
  if (!(most > 0) || !Number.isFinite(most)) return [0];
  const power = 10 ** Math.floor(Math.log10(most / count));
  const step = [1, 2, 5, 10].map((n) => n * power).find((s) => most / s <= count)!;
  return Array.from({ length: Math.floor(most / step) + 1 }, (_, i) => i * step);
}

/** Moves values apart, in order, until each is `gap` from the next, within `lo` and `hi`. */
export function spread(values: readonly number[], gap: number, lo: number, hi: number): number[] {
  const order = values.map((_, i) => i).sort((a, b) => values[a]! - values[b]!);
  const out = [...values];
  let last = lo - gap;
  for (const i of order) last = out[i] = Math.max(values[i]!, last + gap);
  let next = hi + gap;
  for (const i of order.reverse()) next = out[i] = Math.min(out[i]!, next - gap);
  return out;
}
