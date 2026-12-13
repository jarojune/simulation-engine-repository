import { readFileSync, readdirSync } from 'node:fs';
import { createRng, decodeSnapshot, defaultInputs, defaultParams } from '@simengr/kernel';
import {
  type GoldenFile,
  type RunCase,
  checkModelCard,
  claimIdsIn,
  conformance,
} from '@simengr/verify/conformance';
import { describe, expect, it } from 'vitest';
import {
  CONTACT,
  QUANTA_MODES,
  type QuantaExchangeInputs,
  type QuantaExchangeParams,
  decodeQuantaSnapshot,
  quantaExchange as qx,
} from './quanta-exchange.js';

const golden = JSON.parse(
  readFileSync(new URL('../golden/quanta-exchange.json', import.meta.url), 'utf8'),
) as GoldenFile;
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

/**
 * The presets, run long enough for the quanta to spread (a step is one hop attempt), plus runs
 * that drive the inputs, gather and re-initialise.
 */
const cases: RunCase[] = [
  ...qx.manifest.presets!.map((p) => ({
    name: `preset ${p.id}`,
    params: p.params,
    steps: 20_000,
    every: 2_000,
  })),
  {
    name: 'separated, driven by inputs, gathered',
    params: { contact: CONTACT.isolated, startA: 0.75 },
    steps: 20_000,
    every: 2_000,
    events: [
      { at: 4_000, inputs: { contact: CONTACT.touching } },
      { at: 8_000, inputs: { eps: 2e-20 } },
      { at: 12_000, action: 'gather' },
      { at: 16_000, params: { contact: CONTACT.isolated } },
    ],
  },
  {
    name: 'urn gathered mid-run',
    params: { mode: QUANTA_MODES.urn, balls: 30 },
    steps: 10_000,
    every: 1_000,
    events: [{ at: 5_000, action: 'gather' }],
  },
  {
    name: 'quanta changed mid-run (fresh init), then the urn',
    params: {},
    steps: 12_000,
    every: 2_000,
    events: [
      { at: 4_000, params: { q: 200 } },
      { at: 8_000, params: { mode: QUANTA_MODES.urn } },
    ],
  },
];

describe('Quanta Exchange: golden traces', () => {
  it('were recorded from thermo-explore before the move', () => {
    expect(golden.source).toBe('jarojune/thermo-explore@4dedd6c1c75c4b9faed997da6634cddcd248bac8');
    expect(golden.traces).toHaveLength(27);
  });
});

conformance(qx, {
  module: { url: new URL('./quanta-exchange.ts', import.meta.url).href, export: 'quantaExchange' },
  cases,
  golden,
  steps: 2_000,
  timeout: 300_000,
});

function setup(over: Partial<QuantaExchangeParams> = {}) {
  const p = { ...defaultParams(qx.params), ...over } as QuantaExchangeParams;
  const rng = createRng(1);
  return { p, rng, s: qx.init(p, rng) };
}

describe('Quanta Exchange: contract v2', () => {
  it('the model card is in step with the manifest and the claims', () => {
    const card = readFileSync(new URL('../MODEL.md', import.meta.url), 'utf8');
    const dir = new URL('./', import.meta.url);
    const tests = readdirSync(dir)
      .filter((f) => f.endsWith('.test.ts'))
      .map((f) => readFileSync(new URL(f, dir), 'utf8'));
    const claims = claimIdsIn('quanta-exchange', tests);
    expect(claims.length).toBeGreaterThan(5);
    expect(checkModelCard(qx, card, claims)).toEqual([]);
  });

  it('the manifest names the package version', () => {
    expect(qx.manifest.version).toBe(pkg.version);
  });

  it('presets use the engine’s mode numbers', () => {
    const modes = qx.manifest.presets!.map((p) => [p.id, p.params.mode]);
    expect(modes).toEqual([
      ['two-solids', QUANTA_MODES.solids],
      ['few-quanta', QUANTA_MODES.solids],
      ['unequal-solids', QUANTA_MODES.solids],
      ['reservoir', QUANTA_MODES.solids],
      ['ehrenfest-urn', QUANTA_MODES.urn],
    ]);
  });

  it('inputs start from the params they mirror, with the same ranges', () => {
    const inputs = defaultInputs<QuantaExchangeInputs>(qx.manifest);
    const p = defaultParams(qx.params);
    for (const k of ['contact', 'eps'] as const) {
      expect(inputs[k]).toBe(p[k]);
      const spec = qx.manifest.inputs!.find((i) => i.key === k)!;
      expect([spec.min, spec.max]).toEqual([qx.params[k].min, qx.params[k].max]);
    }
  });

  it('the layout decodes both modes as the engine’s own decoder does', () => {
    for (const over of [
      { NA: 7, NB: 12, q: 30 },
      { mode: QUANTA_MODES.urn, balls: 9 },
    ]) {
      const { p, rng, s } = setup(over);
      qx.step(s, p, 500, rng);
      const buf = qx.snapshot!(s);
      const mine = decodeQuantaSnapshot(buf);
      const d = decodeSnapshot(qx.manifest.snapshot!, buf);
      expect(Array.from(d.arrays.nA!)).toEqual(Array.from(mine.n.subarray(0, mine.NA)));
      expect(Array.from(d.arrays.nB!)).toEqual(Array.from(mine.n.subarray(mine.NA)));
      expect(d.header.qA).toBe(mine.qA);
    }
    const urn = setup({ mode: QUANTA_MODES.urn, balls: 9 });
    expect(decodeSnapshot(qx.manifest.snapshot!, qx.snapshot!(urn.s)).arrays.nB!.length).toBe(0);
  });

  it('a contact input between 0 and 1 rounds to the nearer, as a param does', () => {
    const { p, s } = setup();
    qx.applyInputs!(s, { contact: 0.3, eps: s.eps }, p);
    expect(s.contact).toBe(CONTACT.isolated);
    qx.applyInputs!(s, { contact: 0.7, eps: s.eps }, p);
    expect(s.contact).toBe(CONTACT.touching);
  });
});
