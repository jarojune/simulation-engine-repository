import { heatGrid } from '@simengr/heat-grid';
import { describe, expect, it } from 'vitest';
import { EngineDriver } from './driver.js';
import { Averages } from './estimator.js';
import { walkers } from './fixtures/walkers.js';
import {
  sweep,
  sweepColumns,
  sweepPoints,
  sweepRow,
  sweepToCSV,
  sweepToJSON,
  type SweepSpec,
} from './sweep.js';

const spec: SweepSpec = {
  grid: { D: [0.5, 2], N: [20, 40] },
  params: { L: 5 },
  seeds: [3, 4],
  warmup: { steps: 50 },
  until: { steps: 400 },
  sampleEvery: 10,
};

describe('sweep', () => {
  it('runs every grid point with every seed, the first grid key slowest', () => {
    const table = sweep(walkers, spec);
    expect(table.format).toBe('simengr-sweep/1');
    expect(table.engine).toBe('walkers');
    expect(table.version).toBe('0.0.0');
    expect(table.swept).toEqual(['D', 'N']);
    expect(table.rows.map((r) => [r.params.D, r.params.N, r.seed])).toEqual([
      [0.5, 20, 3],
      [0.5, 20, 4],
      [0.5, 40, 3],
      [0.5, 40, 4],
      [2, 20, 3],
      [2, 20, 4],
      [2, 40, 3],
      [2, 40, 4],
    ]);
    for (const r of table.rows) {
      expect(r.params.L).toBe(5);
      expect(r.steps).toBe(400);
      expect(r.reached).toBe(true);
    }
  });

  it('averages after the warm-up exactly as a driver and Averages do', () => {
    const [point] = sweepPoints(walkers, spec);
    const row = sweepRow(walkers, spec, point!);
    const d = new EngineDriver(walkers, point!.params, point!.seed);
    d.tick(50, false);
    const a = new Averages(walkers);
    a.push(d.tick(0, false));
    let last = d.tick(0, false);
    for (let i = 0; i < 40; i++) a.push((last = d.tick(10, false)));
    expect(row.values).toEqual(a.values());
    expect(row.final).toEqual(last.obs);
    // Standard errors for the observables declared se: true, and only for them.
    expect(Object.keys(row.values).sort()).toEqual(
      ['D', 'rate', 'rate.se', 'x2', 'xMean', 'xMean.se'].sort(),
    );
    expect(row.values['xMean.se']).toBeGreaterThan(0);
  });

  it('gives each row the same numbers whatever the other rows or their order', () => {
    const table = sweep(walkers, spec);
    const points = sweepPoints(walkers, spec).reverse();
    const alone = points.map((p) => sweepRow(walkers, spec, p)).reverse();
    expect(alone).toEqual(table.rows);
    expect(sweep(walkers, spec)).toEqual(table);
    expect(sweep(walkers, { ...spec, seeds: [4] }).rows[0]).toEqual(table.rows[1]);
  });

  it('runs for a span of simulated time', () => {
    // walkers step 0.01 s: 0.3 s is 30 steps, not 29.
    const t = sweep(walkers, { seeds: [1], until: { time: 0.3 }, warmup: { time: 0.1 } });
    expect(t.rows[0]!.steps).toBe(30);
    expect(t.rows[0]!.final.t).toBeCloseTo(0.4, 12);
    expect(t.swept).toEqual([]);
  });

  it('stops on a predicate, or says it did not', () => {
    const until = { predicate: (f: { obs: { t?: number } }) => f.obs.t! >= 0.5, maxSteps: 1000 };
    const hit = sweep(walkers, { seeds: [1], until, sampleEvery: 7 }).rows[0]!;
    expect(hit.reached).toBe(true);
    expect(hit.steps).toBe(56); // the first multiple of 7 at or past 50 steps
    const miss = sweep(walkers, { seeds: [1], until: { ...until, maxSteps: 20 } }).rows[0]!;
    expect(miss.reached).toBe(false);
    expect(miss.steps).toBe(20);
  });

  it('reports only the observables asked for, in order', () => {
    const row = sweep(walkers, { ...spec, observables: ['rate', 'hits', 'xMean'] }).rows[0]!;
    expect(Object.keys(row.values)).toEqual(['rate', 'rate.se', 'xMean', 'xMean.se']);
    // hits is cumulative: never averaged, but reported at the end. rate is an interval
    // measurement, so it has no final value.
    expect(Object.keys(row.final)).toEqual(['hits', 'xMean']);
    expect(() => sweep(walkers, { ...spec, observables: ['nope'] })).toThrow(
      'Engine "walkers" reports no observable "nope"',
    );
  });

  it('clamps grid values to the schema and rejects what it cannot run', () => {
    expect(sweepPoints(walkers, { grid: { D: [100] }, seeds: [1], until: { steps: 1 } })).toEqual([
      { params: { N: 60, L: 10, D: 10 }, seed: 1 },
    ]);
    const bad = (s: Partial<SweepSpec>) => () =>
      sweepPoints(walkers, { seeds: [1], until: { steps: 1 }, ...s });
    expect(bad({ seeds: [] })).toThrow('at least one seed');
    expect(bad({ grid: { nope: [1] } })).toThrow('Engine "walkers" has no param "nope"');
    expect(bad({ params: { nope: 1 } })).toThrow('Engine "walkers" has no param "nope"');
    expect(bad({ grid: { D: [] } })).toThrow('The grid gives no values for "D"');
  });

  it('runs a deterministic engine: Heat Grid at two sizes', () => {
    const t = sweep(heatGrid, {
      grid: { nx: [16, 24] },
      seeds: [1],
      until: { steps: 20 },
      observables: ['Tmean', 'Qhot'],
    });
    expect(t.rows).toHaveLength(2);
    expect(t.rows[0]!.values.Tmean).toBeGreaterThan(0);
    expect(t.rows[0]!.values).not.toHaveProperty('Tmean.se');
    expect(t.rows[0]!.final).toHaveProperty('Qhot');
    expect(t.rows[0]!.values).not.toHaveProperty('Qhot');
  });
});

describe('sweep export', () => {
  const table = sweep(walkers, { ...spec, observables: ['xMean', 'hits'] });

  it('writes CSV with one column per param, run field, average and final value', () => {
    const csv = sweepToCSV(table);
    const lines = csv.split('\n');
    expect(lines.at(-1)).toBe('');
    expect(lines[0]).toBe('N,L,D,seed,steps,reached,xMean,xMean.se,final.xMean,final.hits');
    expect(sweepColumns(table)).toEqual(lines[0]!.split(','));
    expect(lines).toHaveLength(table.rows.length + 2);
    const r = table.rows[2]!;
    const cells = lines[3]!.split(',');
    expect(cells.slice(0, 6)).toEqual(['40', '5', '0.5', '3', '400', 'true']);
    // Every double reads back to the same bits.
    expect(Number(cells[6])).toBe(r.values.xMean);
    expect(Number(cells[7])).toBe(r.values['xMean.se']);
    expect(Number(cells[9])).toBe(r.final.hits);
  });

  it('writes NaN in CSV and null in JSON when there are too few samples for an error', () => {
    const short = sweep(walkers, { seeds: [1], until: { steps: 3 }, observables: ['xMean'] });
    expect(short.rows[0]!.values['xMean.se']).toBeNaN();
    expect(sweepToCSV(short).split('\n')[1]!.split(',')[7]).toBe('NaN');
    expect(JSON.parse(sweepToJSON(short)).rows[0].values['xMean.se']).toBeNull();
  });

  it('round-trips through JSON to the same numbers', () => {
    expect(JSON.parse(sweepToJSON(table))).toEqual(table);
    expect(sweepToJSON(table, 2)).toContain('\n  "format": "simengr-sweep/1"');
  });
});
