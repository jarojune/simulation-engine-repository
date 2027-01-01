import { existsSync, readFileSync, readdirSync } from 'node:fs';
import {
  createRng,
  decodeSnapshot,
  defaultInputs,
  defaultParams,
  prepareModel,
} from '@simengr/kernel';
import {
  type GoldenFile,
  checkModelCard,
  claimIdsIn,
  conformance,
} from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import { cases } from './cases.js';
import { EXAMPLES } from './examples.js';
import type { ShaftLine } from './line.js';
import { randomLines } from './models.js';
import { example, setSpeed, setup } from './test-support.js';
import { checkLine, torsionalModes } from './torsional-modes.js';

const goldenUrl = new URL('../golden/torsional-modes.json', import.meta.url);
/** Recorded by `pnpm golden:record torsional-modes` once the claims pass (P4-D12). */
const golden = existsSync(goldenUrl)
  ? (JSON.parse(readFileSync(goldenUrl, 'utf8')) as GoldenFile)
  : undefined;
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

describe('Torsional Modes: golden traces', () => {
  it.skipIf(!golden)('were recorded from this repository, over every case at seeds 1–3', () => {
    expect(golden!.engine).toBe('torsional-modes');
    expect(golden!.source).toMatch(/^jarojune\/simulation-engine-repository@[0-9a-f]{40}$/);
    const recorded = golden!.traces.map((t) => `${t.name} · seed ${t.seed}`);
    const expected = cases.flatMap((c) => [1, 2, 3].map((seed) => `${c.name} · seed ${seed}`));
    expect(recorded).toEqual(expected);
  });
});

conformance(torsionalModes, {
  module: { url: new URL('./torsional-modes.ts', import.meta.url).href, export: 'torsionalModes' },
  cases: [...cases],
  models: randomLines,
  ...(golden && { golden }),
});

const codes = (s: ReturnType<typeof setup>) =>
  torsionalModes.diagnostics!(s.s, s.p).map((d) => d.code);

describe('Torsional Modes: contract v2', () => {
  it('the model card is in step with the manifest and the claims', () => {
    const card = readFileSync(new URL('../MODEL.md', import.meta.url), 'utf8');
    const dir = new URL('./', import.meta.url);
    const tests = readdirSync(dir)
      .filter((f) => f.endsWith('.test.ts'))
      .map((f) => readFileSync(new URL(f, dir), 'utf8'));
    const claims = claimIdsIn('torsional-modes', tests);
    expect(claims.length).toBeGreaterThanOrEqual(3);
    expect(checkModelCard(torsionalModes, card, claims)).toEqual([]);
  });

  it('the manifest names the package version', () => {
    expect(torsionalModes.manifest.version).toBe(pkg.version);
  });

  it('the input starts from the param it mirrors', () => {
    expect(defaultInputs(torsionalModes.manifest).speed).toBe(
      defaultParams(torsionalModes.params).speed,
    );
  });

  it('random lines satisfy the schema and the checker', () => {
    const rng = createRng(testSeed(2));
    for (let i = 0; i < 100; i++) {
      const line = prepareModel(torsionalModes.manifest, randomLines(rng));
      expect(checkLine(line as unknown as ShaftLine)).toEqual([]);
    }
  });

  it('results and observables are in step with an input before any step is taken', () => {
    const { s, p } = setup(example('engine-generator'));
    setSpeed(s, 72);
    const fresh = setup(example('engine-generator'), { speed: 72 });
    expect(torsionalModes.observe(s, p)).toEqual(torsionalModes.observe(fresh.s, fresh.p));
    expect(torsionalModes.results!(s)).toEqual(torsionalModes.results!(fresh.s));
  });

  it('the snapshot carries the results, field by field', () => {
    for (const e of EXAMPLES) {
      const { s, p } = setup(e.model);
      const layout = torsionalModes.manifest.snapshot!;
      const { header, arrays } = decodeSnapshot(layout, torsionalModes.snapshot!(s));
      const r = torsionalModes.results!(s);
      const column = (array: string, field: string) => {
        const fields = layout.arrays!.find((a) => a.key === array)!.fields!;
        return arrays[array]!.filter((_, i) => i % fields.length === fields.indexOf(field));
      };
      const single = (x: ArrayLike<number>) => Float32Array.from(x);
      expect(header).toMatchObject({
        inertiaCount: e.model.inertias.length,
        modeCount: e.model.springs.length,
        orderCount: e.model.orders.length,
        speed: p.speed,
      });
      expect(column('inertias', 'speedRatios')).toEqual(single(r.speedRatios!));
      expect(arrays.modeShapes).toEqual(single(r.modeShapes!));
      expect(arrays.modes).toEqual(single(r.frequencies!));
      expect(column('springs', 'springTorques')).toEqual(single(r.springTorques!));
      expect(column('orders', 'orderFrequencies')).toEqual(single(r.orderFrequencies!));
      const ids = e.model.inertias.map((x) => x.id);
      expect(Array.from(column('springs', 'from'), (i) => ids[i])).toEqual(
        e.model.springs.map((x) => x.from),
      );
      expect([...column('inertias', 'position')].sort((a, b) => a - b)).toEqual(
        ids.map((_, i) => Math.fround(i / (ids.length - 1))),
      );
    }
  });
});

describe('Torsional Modes: what a line may be', () => {
  const line: ShaftLine = {
    inertias: ['a', 'b', 'c'].map((id) => ({ id, inertia: 1 })),
    springs: [
      { id: 's1', from: 'a', to: 'b', stiffness: 1e4 },
      { id: 's2', from: 'c', to: 'b', stiffness: 1e4 },
    ],
    gears: [],
    orders: [{ id: 'o', at: 'a', order: 1, torque: 1 }],
  };
  const d = { id: 'd', inertia: 1 };
  const spring = (id: string, from: string, to: string) => ({ id, from, to, stiffness: 1e4 });

  it.for<[string, Partial<ShaftLine>, [string, string][]]>([
    ['a straight line', {}, []],
    [
      'ids used twice',
      {
        inertias: [...line.inertias, { id: 'a', inertia: 2 }],
        gears: [{ id: 's1', from: 'a', to: 'b', ratio: 2 }],
        orders: [line.orders[0]!, line.orders[0]!],
      },
      [
        ['duplicate-id', '/inertias/3/id'],
        ['duplicate-id', '/gears/0/id'],
        ['duplicate-id', '/orders/1/id'],
      ],
    ],
    [
      'names that are no inertia',
      {
        springs: [spring('s1', 'a', 'x'), spring('s2', 'y', 'b')],
        orders: [{ ...line.orders[0]!, at: 'z' }],
      },
      [
        ['unknown-inertia', '/springs/0/to'],
        ['unknown-inertia', '/springs/1/from'],
        ['unknown-inertia', '/orders/0/at'],
      ],
    ],
    [
      'a spring from an inertia to itself',
      { springs: [line.springs[0]!, spring('s2', 'c', 'c')] },
      [['self-link', '/springs/1']],
    ],
    ['a loop', { springs: [...line.springs, spring('s3', 'c', 'a')] }, [['loop', '/springs/2']]],
    [
      'a branch',
      { inertias: [...line.inertias, d], springs: [...line.springs, spring('s3', 'b', 'd')] },
      [['branch', '/inertias/1']],
    ],
    [
      'an inertia on its own',
      { inertias: [...line.inertias, d] },
      [['disconnected', '/inertias/3']],
    ],
  ])('checks %s', ([, change, expected]) => {
    const model = { ...line, ...change };
    expect(checkLine(model).map((x) => [x.code, x.path])).toEqual(expected);
    if (expected.length) expect(() => setup(model)).toThrow('torsional-modes: ');
    else expect(() => setup(model)).not.toThrow();
  });

  it('the order of the lists, and which way round a spring or gear is given, change only signs and places', () => {
    const geared = example('geared-compressor');
    const turned: ShaftLine = {
      ...geared,
      inertias: [geared.inertias[0]!, ...geared.inertias.slice(1).reverse()],
      springs: geared.springs.map((x) => ({ ...x, from: x.to, to: x.from })).reverse(),
      gears: geared.gears.map((x) => ({ ...x, from: x.to, to: x.from, ratio: 1 / x.ratio })),
    };
    const a = setup(geared).s.out;
    const b = setup(turned).s.out;
    a.frequencies.forEach((w, k) => expect(b.frequencies[k]! / w).toBeCloseTo(1, 12));
    a.criticalSpeeds.forEach((c, e) => expect(b.criticalSpeeds[e]! / c).toBeCloseTo(1, 12));
    [...b.springTorques]
      .reverse()
      .forEach((torque, i) => expect(torque / a.springTorques[i]!).toBeCloseTo(1, 10));
  });
});

describe('Torsional Modes: diagnostics', () => {
  it('says nothing of a preset that is clear of its critical speeds', () => {
    const preset = torsionalModes.manifest.presets!.find((x) => x.id === 'pump-clear')!;
    expect(codes(setup(example(preset.model!), preset.params))).toEqual([]);
  });

  it('names the order and mode it is close to, within the margin and not outside it', () => {
    const c = setup(example('motor-pump')).s.out.criticalSpeeds[1]!; // the vanes' order
    const quiet = { rangeLow: 2000, rangeHigh: 3000, margin: 0.1 };
    for (const [speed, expected] of [
      [0.89 * c, []],
      [0.91 * c, ['near-critical-speed']],
      [c, ['near-critical-speed']],
      [1.09 * c, ['near-critical-speed']],
      [1.11 * c, []],
    ] as const)
      expect(codes(setup(example('motor-pump'), { ...quiet, speed })), `${speed}`).toEqual(
        expected,
      );
    const { s, p } = setup(example('motor-pump'), { ...quiet, speed: c });
    expect(torsionalModes.observe(s, p)).toMatchObject({ nearestCritical: c, separation: 0 });
    expect(torsionalModes.diagnostics!(s, p)[0]!.message).toContain('order "vanes-6x" and mode 1');
  });

  it('counts the critical speeds of a range, its margin included, whichever way round its ends are given', () => {
    const c = setup(example('motor-pump')).s.out.criticalSpeeds[1]!;
    const count = (rangeLow: number, rangeHigh: number, margin: number) => {
      const { s, p } = setup(example('motor-pump'), { rangeLow, rangeHigh, margin, speed: 1000 });
      return torsionalModes.observe(s, p).criticalsInRange;
    };
    expect(count(1.05 * c, 2 * c, 0)).toBe(0);
    expect(count(1.05 * c, 2 * c, 0.1)).toBe(1);
    expect(count(2 * c, 1.05 * c, 0.1)).toBe(1);
    expect(count(0.5 * c, 0.95 * c, 0)).toBe(0);
    expect(count(0.5 * c, 0.95 * c, 0.1)).toBe(1);
    expect(count(0, 5000, 0)).toBe(2);
  });

  it('warns when rounding reaches the first frequency, and reports an error when it swallows it', () => {
    const stiff = (stiffness: number): ShaftLine => ({
      inertias: [
        { id: 'a', inertia: 1 },
        { id: 'b', inertia: 0.001 },
        { id: 'c', inertia: 1000 },
        { id: 'd', inertia: 1000 },
      ],
      springs: [
        { id: 's1', from: 'a', to: 'b', stiffness },
        { id: 's2', from: 'b', to: 'c', stiffness: 1e4 },
        { id: 's3', from: 'c', to: 'd', stiffness: 1000 },
      ],
      gears: [],
      orders: [{ id: 'o', at: 'a', order: 1, torque: 1 }],
    });
    const at = (k: number) => setup(stiff(k), { rangeLow: 5000, rangeHigh: 5000, margin: 0 });
    expect(codes(at(1e4))).toEqual([]);
    expect(codes(at(1e7))).toEqual(['poorly-resolved-mode']);
    // Past the envelope: a stiffness no claim covers, and the first mode reported as 0.
    const lost = at(1e12);
    expect(codes(lost)).toEqual(['out-of-envelope', 'unresolved-mode']);
    const o = torsionalModes.observe(lost.s, lost.p);
    expect(o.firstFrequency).toBe(0);
    for (const x of Object.values(o)) expect(x).not.toBeNaN();
  });

  it('a ledger past its bound', () => {
    const { s, p } = setup(example('motor-pump'));
    s.powerIn *= 1 + 1e-9;
    expect(torsionalModes.diagnostics!(s, p).map((x) => [x.code, x.key])).toContainEqual([
      'ledger-drift',
      'powerBalance',
    ]);
  });
});
