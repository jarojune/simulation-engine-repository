import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type SnapshotLayout,
  SnapshotLayoutError,
  checkSnapshotLayout,
  decodeSnapshot,
  snapshotLength,
} from './snapshot-layout.js';

// The three snapshot formats thermo-explore's engines write, declared as layouts. The buffers
// below are built the way the engines' `snapshot` functions build them.

const heatGridLayout: SnapshotLayout = {
  type: 'float32',
  header: ['nx', 'ny', 'h', 't', 'Thot', 'Tcold', 'Tamb', 'substeps'].map((key) => ({ key })),
  arrays: [
    { key: 'T', count: ['nx', 'ny'] },
    { key: 'codes', count: ['nx', 'ny'], description: 'material + 16 × cell kind' },
  ],
};

const networkLayout: SnapshotLayout = {
  type: 'float32',
  header: [{ key: 'layout' }, { key: 'thermoAt' }],
  arrays: [
    { key: 'T', count: 3 },
    { key: 'C', count: 3 },
    { key: 'flow', count: 3 },
    { key: 'T0', count: 3 },
  ],
};

// Particle Lab's own decoder calls both the hit count and the hit records `hits`. Header and
// array keys share one namespace, so a host can flatten them, and the count is `hitCount` here.
const particleLayout: SnapshotLayout = {
  type: 'float32',
  header: ['L', 'n', 'T', 'walls', 'd', 'm', 'hitCount', 'Tw', 'g', 'attraction'].map((key) => ({
    key,
  })),
  arrays: [
    { key: 'particles', count: ['n'], fields: ['x', 'y', 'vx', 'vy'] },
    { key: 'hits', count: ['hitCount'], fields: ['x', 'y', 'J'] },
  ],
};

describe('decodeSnapshot', () => {
  it('reads a Heat Grid snapshot: header, then T and codes of nx·ny cells', () => {
    const nx = 4;
    const ny = 3;
    const n = nx * ny;
    const buf = new Float32Array(8 + 2 * n);
    buf.set([nx, ny, 0.005, 1.5, 373.15, 273.15, 293.15, 2]);
    for (let c = 0; c < n; c++) {
      buf[8 + c] = 300 + c;
      buf[8 + n + c] = c % 9;
    }
    const d = decodeSnapshot(heatGridLayout, buf);
    expect(d.header).toEqual({
      nx: 4,
      ny: 3,
      h: Math.fround(0.005),
      t: 1.5,
      Thot: Math.fround(373.15),
      Tcold: Math.fround(273.15),
      Tamb: Math.fround(293.15),
      substeps: 2,
    });
    expect([...d.arrays.T!]).toEqual(Array.from({ length: n }, (_, c) => 300 + c));
    expect([...d.arrays.codes!]).toEqual(Array.from({ length: n }, (_, c) => c % 9));
  });

  it('reads a Thermal Network snapshot: fixed-length arrays', () => {
    const buf = Float32Array.of(2, 1, 400, 300, 350, 10, 20, 30, 1.5, -0.5, 0, 410, 290, 350);
    const d = decodeSnapshot(networkLayout, buf);
    expect(d.header).toEqual({ layout: 2, thermoAt: 1 });
    expect([...d.arrays.T!]).toEqual([400, 300, 350]);
    expect([...d.arrays.C!]).toEqual([10, 20, 30]);
    expect([...d.arrays.flow!]).toEqual([1.5, -0.5, 0]);
    expect([...d.arrays.T0!]).toEqual([410, 290, 350]);
  });

  it('reads a Particle Lab snapshot: records with a stride, counted by header fields', () => {
    const n = 3;
    const hits = 2;
    const buf = new Float32Array(10 + 4 * n + 3 * hits);
    buf.set([20, n, 1.2, 0, 1, 1, hits, 1, 0, 1]);
    for (let i = 0; i < 4 * n; i++) buf[10 + i] = i;
    for (let i = 0; i < 3 * hits; i++) buf[10 + 4 * n + i] = 100 + i;
    const d = decodeSnapshot(particleLayout, buf);
    expect(d.header.n).toBe(3);
    expect(d.arrays.particles!.length).toBe(12);
    expect(d.arrays.particles![5]).toBe(5); // second particle's y
    expect([...d.arrays.hits!]).toEqual([100, 101, 102, 103, 104, 105]);
  });

  it('returns views into the buffer, not copies', () => {
    const buf = Float32Array.of(2, 1, 400, 300, 350, 10, 20, 30, 1.5, -0.5, 0, 410, 290, 350);
    const d = decodeSnapshot(networkLayout, buf);
    expect(d.arrays.T!.buffer).toBe(buf.buffer);
    buf[2] = 999;
    expect(d.arrays.T![0]).toBe(999);
  });

  it('rejects a buffer shorter than the header', () => {
    expect(() => decodeSnapshot(heatGridLayout, new Float32Array(5))).toThrow(SnapshotLayoutError);
  });

  it('rejects a buffer longer or shorter than its header says', () => {
    const buf = Float32Array.of(2, 1, 400, 300, 350, 10, 20, 30, 1.5, -0.5, 0, 410, 290, 350, 0);
    expect(() => decodeSnapshot(networkLayout, buf)).toThrow(/15 elements.*say 14/);
    expect(() => decodeSnapshot(networkLayout, buf.subarray(0, 13))).toThrow(/13 elements/);
  });

  it('rejects a count field that is not a non-negative integer', () => {
    const buf = new Float32Array(8 + 2 * 6);
    buf.set([2.5, 2]);
    expect(() => decodeSnapshot(heatGridLayout, buf)).toThrow(/"nx" is 2.5/);
    buf.set([-2, -3]);
    expect(() => decodeSnapshot(heatGridLayout, buf)).toThrow(/"nx" is -2/);
  });

  it('rejects a malformed layout before reading anything', () => {
    const bad: SnapshotLayout = {
      type: 'float32',
      header: [{ key: 'n' }],
      arrays: [{ key: 'x', count: ['m'] }],
    };
    expect(() => decodeSnapshot(bad, Float32Array.of(0))).toThrow(/malformed layout/);
  });

  it('round-trips any well-formed layout (property)', () => {
    const arb = fc
      .record({
        headerExtra: fc.integer({ min: 0, max: 4 }),
        arrays: fc.array(
          fc.record({
            counted: fc.boolean(),
            n: fc.integer({ min: 0, max: 6 }),
            stride: fc.integer({ min: 1, max: 4 }),
          }),
          { maxLength: 4 },
        ),
        seed: fc.integer(),
      })
      .map(({ headerExtra, arrays, seed }) => {
        // Header: one count field per counted array, then some extra fields.
        const header = arrays.flatMap((a, i) => (a.counted ? [{ key: `n${i}` }] : []));
        for (let i = 0; i < headerExtra; i++) header.push({ key: `h${i}` });
        const layout: SnapshotLayout = {
          type: 'float32',
          header,
          arrays: arrays.map((a, i) => ({
            key: `a${i}`,
            count: a.counted ? [`n${i}`] : a.n,
            fields: Array.from({ length: a.stride }, (_, j) => `f${j}`),
          })),
        };
        const values: Record<string, number[]> = {};
        const head = header.map((f) => {
          const i = Number(f.key.slice(1));
          return f.key.startsWith('n') ? arrays[i]!.n : seed + i;
        });
        const parts: number[] = [...head];
        arrays.forEach((a, i) => {
          const v = Array.from({ length: a.n * a.stride }, (_, j) => (seed % 1000) + i * 100 + j);
          values[`a${i}`] = v;
          parts.push(...v);
        });
        return { layout, buf: Float32Array.from(parts), values };
      });
    fc.assert(
      fc.property(arb, ({ layout, buf, values }) => {
        expect(checkSnapshotLayout(layout)).toEqual([]);
        const d = decodeSnapshot(layout, buf);
        expect(snapshotLength(layout, d.header)).toBe(buf.length);
        for (const [k, v] of Object.entries(values))
          expect([...d.arrays[k]!]).toEqual(v.map((x) => Math.fround(x)));
      }),
    );
  });
});

describe('checkSnapshotLayout', () => {
  it('accepts the three thermo-explore layouts', () => {
    expect(checkSnapshotLayout(heatGridLayout)).toEqual([]);
    expect(checkSnapshotLayout(networkLayout)).toEqual([]);
    expect(checkSnapshotLayout(particleLayout)).toEqual([]);
  });

  it('names each problem', () => {
    const problems = checkSnapshotLayout({
      type: 'float32',
      header: [{ key: 'n' }, { key: 'n' }],
      arrays: [
        { key: 'a', count: ['m'] },
        { key: 'b', count: 1.5 },
        { key: 'c', count: [] },
        { key: 'd', count: 2, fields: [] },
        { key: 'a', count: 1 },
      ],
    });
    expect(problems).toEqual([
      'duplicate key "n"',
      'duplicate key "a"',
      'array "a": count names "m", which is not a header field',
      'array "b": count 1.5 is not a non-negative integer',
      'array "c": count names no header field',
      'array "d": fields is empty',
    ]);
  });

  it('reads consecutive arrays whose counts may be zero (Quanta Exchange: solids, then the urn)', () => {
    // Header mode, NA, NB; then the quanta on each of A's oscillators, then on each of B's.
    // In urn mode NA holds the balls and NB is 0, so the second array is empty.
    const layout: SnapshotLayout = {
      type: 'float32',
      header: [{ key: 'mode' }, { key: 'NA' }, { key: 'NB' }],
      arrays: [
        { key: 'nA', count: ['NA'] },
        { key: 'nB', count: ['NB'] },
      ],
    };
    const solids = decodeSnapshot(layout, Float32Array.of(0, 2, 3, 5, 0, 1, 1, 3));
    expect(Array.from(solids.arrays.nA!)).toEqual([5, 0]);
    expect(Array.from(solids.arrays.nB!)).toEqual([1, 1, 3]);
    const urn = decodeSnapshot(layout, Float32Array.of(1, 4, 0, 0, 1, 1, 0));
    expect(Array.from(urn.arrays.nA!)).toEqual([0, 1, 1, 0]);
    expect(urn.arrays.nB!.length).toBe(0);
  });
});
