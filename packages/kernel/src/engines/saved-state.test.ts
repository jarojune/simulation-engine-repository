import { describe, expect, it } from 'vitest';
import { StateReader, expectSize, packState } from './saved-state.js';

describe('packState and StateReader', () => {
  it('round-trip numbers, booleans and arrays exactly, NaN and infinities included', () => {
    const T = Float64Array.of(1.5, Number.NaN, -0, Infinity);
    const kind = Uint8Array.of(0, 2, 1);
    const data = packState(3, [T.length, 0.1 + 0.2, true, T, kind.length, kind]);
    expect(Array.from(data)).toEqual([
      3,
      4,
      0.1 + 0.2,
      1,
      1.5,
      Number.NaN,
      -0,
      Infinity,
      3,
      0,
      2,
      1,
    ]);

    const r = new StateReader(data, 3, 'test');
    const n = r.integer(0);
    expect(r.number()).toBe(0.30000000000000004);
    expect(r.boolean()).toBe(true);
    const T2 = r.float64(n);
    const kind2 = r.into(new Uint8Array(r.integer(0)));
    r.end();
    expect(Object.is(T2[2], -0)).toBe(true);
    expect(Array.from(T2)).toEqual(Array.from(T));
    expect(Array.from(kind2)).toEqual([0, 2, 1]);
    // Copies, not views.
    data[4] = 99;
    expect(T2[0]).toBe(1.5);
  });

  it('throws on another layout, a short state, leftovers and a bad integer', () => {
    const data = packState(1, [2, 7]);
    expect(() => new StateReader(data, 2, 'test')).toThrow(
      /layout 1, but this version reads layout 2/,
    );
    expect(() => new StateReader(new Float64Array(0), 1, 'test')).toThrow(/layout none/);
    const short = new StateReader(data, 1, 'test');
    short.number();
    expect(() => short.float64(5)).toThrow(/ends before an array of 5/);
    const left = new StateReader(data, 1, 'test');
    left.number();
    expect(() => left.end()).toThrow(/1 numbers left over/);
    expect(() => new StateReader(packState(1, [0.5]), 1, 'test').integer()).toThrow(/whole number/);
  });

  it('expectSize names a mismatch with the params', () => {
    expect(() => expectSize('test', 'N', 100, 150)).toThrow(/N = 100, but the params give 150/);
    expect(() => expectSize('test', 'N', 150, 150)).not.toThrow();
  });
});
