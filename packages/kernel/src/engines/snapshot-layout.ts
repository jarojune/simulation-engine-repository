/**
 * Snapshot layouts declared as data (P2-D7, ADR 0012). A layout says how an engine's
 * `snapshot` buffer is laid out: fixed header fields, then arrays whose lengths are fixed or
 * come from header fields. One decoder reads any declared layout, so hosts need no
 * hand-written decoder per engine, and a host in another language can read the buffer from
 * the manifest alone.
 *
 * Example, Heat Grid: header nx, ny, h, t, Thot, Tcold, Tamb, substeps; then T and codes,
 * each with nx·ny elements:
 *
 *   { type: 'float32',
 *     header: [{ key: 'nx' }, { key: 'ny' }, …],
 *     arrays: [{ key: 'T', count: ['nx', 'ny'] }, { key: 'codes', count: ['nx', 'ny'] }] }
 */

import type { Measures } from './measures.js';

/** One header element. */
export type SnapshotField = {
  readonly key: string;
  readonly description?: string;
} & (Measures | { readonly quantity?: undefined; readonly dimension?: undefined });

/**
 * A block of records after the header. It holds `count` records of `fields.length` elements
 * each (one element when `fields` is omitted), stored record by record.
 */
export interface SnapshotArray {
  readonly key: string;
  /**
   * Number of records: a fixed number, or the product of these header fields (which must
   * hold non-negative integers).
   */
  readonly count: number | readonly string[];
  /** Names of the elements of one record, e.g. ['x', 'y', 'vx', 'vy']. */
  readonly fields?: readonly string[];
  readonly description?: string;
}

export interface SnapshotLayout {
  /** Element type of the buffer. v1 snapshots are `Float32Array`. */
  readonly type: 'float32';
  readonly header: readonly SnapshotField[];
  /** In buffer order, after the header. */
  readonly arrays?: readonly SnapshotArray[];
}

/** A decoded snapshot. Arrays are views into the buffer, not copies. */
export interface DecodedSnapshot {
  readonly header: Readonly<Record<string, number>>;
  readonly arrays: Readonly<Record<string, Float32Array>>;
}

/** Thrown when a buffer does not match its layout, or a layout is malformed. */
export class SnapshotLayoutError extends Error {
  override name = 'SnapshotLayoutError';
}

/**
 * Problems with a layout itself: duplicate keys, counts that name unknown header fields,
 * counts that are not non-negative integers, empty `fields`. Empty when it is well formed.
 */
export function checkSnapshotLayout(layout: SnapshotLayout): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  const headerKeys = new Set(layout.header.map((f) => f.key));
  for (const { key } of [...layout.header, ...(layout.arrays ?? [])]) {
    if (seen.has(key)) problems.push(`duplicate key "${key}"`);
    seen.add(key);
  }
  for (const a of layout.arrays ?? []) {
    if (typeof a.count === 'number') {
      if (!Number.isInteger(a.count) || a.count < 0)
        problems.push(`array "${a.key}": count ${a.count} is not a non-negative integer`);
    } else {
      if (a.count.length === 0) problems.push(`array "${a.key}": count names no header field`);
      for (const k of a.count)
        if (!headerKeys.has(k))
          problems.push(`array "${a.key}": count names "${k}", which is not a header field`);
    }
    if (a.fields && a.fields.length === 0) problems.push(`array "${a.key}": fields is empty`);
  }
  return problems;
}

function recordCount(a: SnapshotArray, header: Readonly<Record<string, number>>): number {
  if (typeof a.count === 'number') return a.count;
  let n = 1;
  for (const k of a.count) {
    const v = header[k];
    if (v === undefined || !Number.isInteger(v) || v < 0)
      throw new SnapshotLayoutError(
        `array "${a.key}": header field "${k}" is ${v}, not a non-negative integer`,
      );
    n *= v;
  }
  return n;
}

/** Buffer length a snapshot with this header must have. */
export function snapshotLength(
  layout: SnapshotLayout,
  header: Readonly<Record<string, number>>,
): number {
  let len = layout.header.length;
  for (const a of layout.arrays ?? []) len += recordCount(a, header) * (a.fields?.length ?? 1);
  return len;
}

/**
 * Read a snapshot buffer against its layout. Throws `SnapshotLayoutError` if the layout is
 * malformed, or the buffer is not exactly as long as the layout says.
 */
export function decodeSnapshot(layout: SnapshotLayout, buf: Float32Array): DecodedSnapshot {
  const problems = checkSnapshotLayout(layout);
  if (problems.length) throw new SnapshotLayoutError(`malformed layout: ${problems.join('; ')}`);
  if (buf.length < layout.header.length)
    throw new SnapshotLayoutError(
      `buffer has ${buf.length} elements, fewer than the ${layout.header.length} header fields`,
    );
  const header: Record<string, number> = {};
  layout.header.forEach((f, i) => (header[f.key] = buf[i]!));
  const expected = snapshotLength(layout, header);
  if (buf.length !== expected)
    throw new SnapshotLayoutError(
      `buffer has ${buf.length} elements; the layout and its header say ${expected}`,
    );
  const arrays: Record<string, Float32Array> = {};
  let o = layout.header.length;
  for (const a of layout.arrays ?? []) {
    const len = recordCount(a, header) * (a.fields?.length ?? 1);
    arrays[a.key] = buf.subarray(o, o + len);
    o += len;
  }
  return { header, arrays };
}
