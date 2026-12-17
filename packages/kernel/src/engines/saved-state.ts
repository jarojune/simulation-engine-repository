/**
 * Helpers for an engine's `save` and `restore` (contract v2, P4-D3). Each engine decides what
 * its state is and writes it as one `Float64Array`: a layout number first, then numbers and
 * arrays in an order only the engine knows. These helpers do the bookkeeping, so an engine's
 * `save` and `restore` read as two lists of the same fields.
 *
 * Every number an engine keeps fits a double exactly: counts, flags, 32-bit integers, and the
 * doubles themselves, NaN and infinities included.
 */

/** A part of a saved state: one number, or every element of an array. */
export type StatePart = number | boolean | ArrayLike<number>;

/**
 * The state as numbers: `layout` (the engine's own version of its layout, a positive integer),
 * then each part in order, an array as its elements. A boolean is 1 or 0. The engine writes
 * every array's length before it (or a number it follows from), so `restore` can size it.
 */
export function packState(layout: number, parts: readonly StatePart[]): Float64Array {
  let n = 1;
  for (const p of parts) n += typeof p === 'object' ? p.length : 1;
  const out = new Float64Array(n);
  out[0] = layout;
  let o = 1;
  for (const p of parts) {
    if (typeof p === 'number') out[o++] = p;
    else if (typeof p === 'boolean') out[o++] = p ? 1 : 0;
    else for (let i = 0; i < p.length; i++) out[o++] = p[i]!;
  }
  return out;
}

/** Any typed array an engine keeps its state in. */
type NumberArray =
  | Float64Array
  | Float32Array
  | Int32Array
  | Int16Array
  | Int8Array
  | Uint32Array
  | Uint16Array
  | Uint8Array;

/**
 * Reads what `packState` wrote, part by part, in the same order. Every read checks that the
 * data has the part, and `end` that nothing is left over, so a layout that does not match
 * throws rather than restoring a wrong state. Arrays are copied: the restored state never
 * shares memory with the data.
 */
export class StateReader {
  private at = 1;

  /**
   * @param data What `save` returned.
   * @param layout The layout number the engine writes now.
   * @param engine The engine's id, for error messages.
   */
  constructor(
    private readonly data: ArrayLike<number>,
    layout: number,
    private readonly engine: string,
  ) {
    if (data.length < 1 || data[0] !== layout)
      throw new Error(
        `${engine}: saved state has layout ${data.length ? data[0] : 'none'}, but this version reads layout ${layout}`,
      );
  }

  private fail(what: string): never {
    throw new Error(`${this.engine}: saved state ends before ${what} (at element ${this.at})`);
  }

  /** The next number. */
  number(): number {
    if (this.at >= this.data.length) this.fail('a number');
    return this.data[this.at++]!;
  }

  /** The next number, which must be a whole number in [min, max]. */
  integer(min = -Infinity, max = Infinity): number {
    const v = this.number();
    if (!Number.isInteger(v) || v < min || v > max)
      throw new Error(
        `${this.engine}: saved state has ${v} at element ${this.at - 1}, where a whole number in [${min}, ${max}] belongs`,
      );
    return v;
  }

  /** The next number, as a boolean (1 or 0). */
  boolean(): boolean {
    return this.integer(0, 1) === 1;
  }

  /** Fill `target` from the next `target.length` numbers, and return it. */
  into<T extends NumberArray>(target: T): T {
    const n = target.length;
    if (this.at + n > this.data.length) this.fail(`an array of ${n}`);
    for (let i = 0; i < n; i++) target[i] = this.data[this.at + i]!;
    this.at += n;
    return target;
  }

  /** The next `n` numbers, as a new Float64Array. */
  float64(n: number): Float64Array {
    return this.into(new Float64Array(n));
  }

  /** Throw unless every number has been read. */
  end(): void {
    if (this.at !== this.data.length)
      throw new Error(
        `${this.engine}: saved state has ${this.data.length - this.at} numbers left over: it does not match this version's layout`,
      );
  }
}

/**
 * Throw unless a size read from saved state matches the size the params give: a state saved
 * under other params cannot be restored under these.
 */
export function expectSize(engine: string, what: string, saved: number, fromParams: number): void {
  if (saved !== fromParams)
    throw new Error(
      `${engine}: saved state has ${what} = ${saved}, but the params give ${fromParams}: restore it with the params it was saved with`,
    );
}
