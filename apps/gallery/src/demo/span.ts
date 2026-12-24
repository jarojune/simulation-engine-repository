/**
 * A span to draw, worked out from a snapshot alone: a straight member, such as a beam, whose
 * nodes move across its length. Nothing here is specific to an engine, and nothing touches the
 * DOM, so the tests check it in Node (span-picture.ts draws it).
 *
 * A snapshot holds a span when one of its arrays has the fields `position` and `deflection`. If
 * it also has `mode1`, `mode2` and so on, and an array `frequencies` holds a number for each, in
 * rad/s, the drawing can show those mode shapes instead of the motion. A field takes its label
 * and unit from the engine's result of the same name in the plural.
 */

import type { EngineManifest } from '@simengr/kernel';
import { unitOf } from '../format.ts';

/** One number per node: its place in the record, and how to name it. */
export interface SpanField {
  readonly key: string;
  readonly index: number;
  readonly label: string;
  readonly unit: string;
}

export interface Span {
  /** The snapshot array of the nodes, and its record length. */
  readonly array: string;
  readonly size: number;
  readonly position: SpanField;
  readonly deflection: SpanField;
  /** Where the nodes would rest, or null if the snapshot does not say. */
  readonly rest: SpanField | null;
  /** The fields that describe the motion: every field but the position and the modes. */
  readonly motion: readonly SpanField[];
  /** The record places of the mode shapes, lowest first; empty without them. */
  readonly modes: readonly number[];
}

/** The span in an engine's snapshot, or null if it has none. */
export function spanOf(manifest: EngineManifest): Span | null {
  const arrays = manifest.snapshot?.arrays ?? [];
  const nodes = arrays.find(
    (a) => a.fields?.includes('position') && a.fields.includes('deflection'),
  );
  if (!nodes) return null;
  const fields = nodes.fields!.map((key, index): SpanField => {
    const plural = [`${key}s`, key.replace(/y$/, 'ies')];
    const result = manifest.results?.find((r) => plural.includes(r.key));
    return { key, index, label: result?.label ?? key, unit: result ? unitOf(result) : '' };
  });
  const isMode = (f: SpanField) => /^mode[1-9]\d*$/.test(f.key);
  const field = (key: string) => fields.find((f) => f.key === key) ?? null;
  return {
    array: nodes.key,
    size: fields.length,
    position: field('position')!,
    deflection: field('deflection')!,
    rest: field('staticDeflection'),
    motion: fields.filter((f) => f.key !== 'position' && !isMode(f)),
    modes: arrays.some((a) => a.key === 'frequencies')
      ? fields.filter(isMode).map((f) => f.index)
      : [],
  };
}

/** One field's value at every node. */
export function column(data: Float32Array, size: number, index: number): number[] {
  return Array.from({ length: Math.floor(data.length / size) }, (_, i) => data[i * size + index]!);
}

export type End = 'free' | 'pinned' | 'fixed';

/**
 * How each end is held, read from the first mode shape. An end that moves is free. At a held end
 * the second node moves about four times as far as the first if the end cannot turn (the shape
 * starts as x²), and about twice as far if it can (it starts as x). Between them, at 8 nodes or
 * more, the ratio is above 3 and below 2.
 */
export function endsOf(mode1: readonly number[]): readonly [End, End] {
  const end = (a: number, b: number, c: number): End => {
    if (Math.abs(a) > 1e-6) return 'free';
    return Math.abs(c) > 2.5 * Math.abs(b) ? 'fixed' : 'pinned';
  };
  const n = mode1.length;
  return [end(mode1[0]!, mode1[1]!, mode1[2]!), end(mode1[n - 1]!, mode1[n - 2]!, mode1[n - 3]!)];
}

/** The drawing's size in its own units, the straight member's line, and the most it may bend. */
export const WIDTH = 640;
export const HEIGHT = 300;
export const LEFT = 48;
export const RIGHT = WIDTH - 48;
export const AXIS = HEIGHT / 2;
export const BEND = 80;

export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * How many times their size deflections are drawn so that `most` fits: the largest of 1, 2 or 5
 * times a power of ten. A straight member is drawn at 1.
 */
export function magnification(most: number, length: number): number {
  if (!(most > 0) || !(length > 0)) return 1;
  const fits = (BEND * length) / ((RIGHT - LEFT) * most);
  const power = 10 ** Math.floor(Math.log10(fits));
  // A hair under: 4.999…96 is 5 when only rounding keeps it from being so.
  const lead = (fits / power) * (1 + 1e-9);
  return (lead >= 10 ? 10 : lead >= 5 ? 5 : lead >= 2 ? 2 : 1) * power;
}

/** The nodes in the drawing, `perMetre` units to a metre of deflection; positive is down. */
export function place(
  positions: readonly number[],
  deflections: readonly number[],
  perMetre: number,
): Point[] {
  const from = positions[0]!;
  const length = positions[positions.length - 1]! - from;
  return positions.map((x, i) => ({
    x: LEFT + ((x - from) / length) * (RIGHT - LEFT),
    y: AXIS + deflections[i]! * perMetre,
  }));
}

/** An SVG path through the points: a smooth curve (Catmull–Rom), for evenly spaced points. */
export function smooth(p: readonly Point[]): string {
  const n2 = (v: number) => String(Number(v.toFixed(2)));
  const at = (i: number) => p[Math.min(p.length - 1, Math.max(0, i))]!;
  let d = `M${n2(p[0]!.x)} ${n2(p[0]!.y)}`;
  for (let i = 0; i + 1 < p.length; i++) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${n2(b.x + (c.x - a.x) / 6)} ${n2(b.y + (c.y - a.y) / 6)}`;
    d += ` ${n2(c.x - (e.x - b.x) / 6)} ${n2(c.y - (e.y - b.y) / 6)} ${n2(c.x)} ${n2(c.y)}`;
  }
  return d;
}

/** The height of the line through the points at `x`, straight between them. */
export function heightAt(p: readonly Point[], x: number): number {
  const i = Math.min(p.length - 2, Math.max(0, p.findIndex((q) => q.x >= x) - 1));
  const [a, b] = [p[i]!, p[i + 1]!];
  return a.y + ((x - a.x) / (b.x - a.x)) * (b.y - a.y);
}
