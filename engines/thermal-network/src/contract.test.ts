import { readFileSync, readdirSync } from 'node:fs';
import { createRng, defaultParams } from '@simengr/kernel';
import {
  type GoldenFile,
  type RunCase,
  checkModelCard,
  claimIdsIn,
  conformance,
  defaultCases,
} from '@simengr/verify/conformance';
import { describe, expect, it } from 'vitest';
import { LAYOUTS, type ThermalNetworkParams, thermalNetwork as net } from './thermal-network.js';

const golden = JSON.parse(
  readFileSync(new URL('../golden/thermal-network.json', import.meta.url), 'utf8'),
) as GoldenFile;
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

/** The presets, plus runs that move the thermometer, change params in place and restart. */
const cases: RunCase[] = [
  ...defaultCases(net),
  {
    name: 'thermometer, moved twice',
    params: { layout: LAYOUTS.thermometer, CC: 50 },
    steps: 600,
    every: 50,
    events: [
      { at: 200, action: 'moveThermometer' },
      { at: 400, action: 'moveThermometer' },
    ],
  },
  {
    name: 'chain, changed in place (contact G, then layout)',
    params: { layout: LAYOUTS.chain },
    steps: 600,
    every: 50,
    events: [
      { at: 200, params: { G: 40 } },
      { at: 400, params: { layout: LAYOUTS.triangle } },
    ],
  },
  {
    name: 'pair, restarted by a new start temperature (fresh init)',
    params: { layout: LAYOUTS.pair },
    steps: 400,
    every: 50,
    events: [{ at: 200, params: { TA: 400 } }],
  },
];

describe('Thermal Network: golden traces', () => {
  it('were recorded from thermo-explore before the move', () => {
    expect(golden.source).toBe('jarojune/thermo-explore@d6d551c104f470b5ade3abf26f71a1175aaa7c39');
    expect(golden.traces).toHaveLength(21);
  });
});

conformance(net, {
  module: { url: new URL('./thermal-network.ts', import.meta.url).href, export: 'thermalNetwork' },
  cases,
  golden,
});

describe('Thermal Network: contract v2', () => {
  it('the model card is in step with the manifest and the claims', () => {
    const card = readFileSync(new URL('../MODEL.md', import.meta.url), 'utf8');
    const dir = new URL('./', import.meta.url);
    const tests = readdirSync(dir)
      .filter((f) => f.endsWith('.test.ts'))
      .map((f) => readFileSync(new URL(f, dir), 'utf8'));
    const claims = claimIdsIn('thermal-network', tests);
    expect(claims.length).toBeGreaterThan(5);
    expect(checkModelCard(net, card, claims)).toEqual([]);
  });

  it('the manifest names the package version', () => {
    expect(net.manifest.version).toBe(pkg.version);
  });

  it('presets use the engine’s layout numbers', () => {
    const preset = (id: string) => net.manifest.presets!.find((x) => x.id === id)!.params;
    expect(preset('pair')).toEqual({ layout: LAYOUTS.pair });
    expect(preset('chain')).toEqual({ layout: LAYOUTS.chain });
    expect(preset('triangle')).toEqual({ layout: LAYOUTS.triangle });
    expect(preset('thermometer')).toEqual({ layout: LAYOUTS.thermometer, CC: 50 });
    const layout = net.manifest.observables.find((o) => o.key === 'layout')!;
    const listed = Object.entries(LAYOUTS)
      .map(([name, v]) => `${v} ${name}`)
      .join(', ');
    expect(layout.description).toBe(`${listed}.`);
  });

  it('declares no inputs in phase 2, because the timestep depends on G (P2-D3)', () => {
    expect(net.manifest.inputs).toBeUndefined();
    expect(net.applyInputs).toBeUndefined();
    const p = defaultParams(net.params);
    expect(net.timestep({ ...p, G: 2 * p.G })).not.toBe(net.timestep(p));
  });

  it('diagnostics: nothing on a normal run, a warning when the energy ledger opens', () => {
    for (const preset of net.manifest.presets!) {
      const p = { ...defaultParams(net.params), ...preset.params } as ThermalNetworkParams;
      const rng = createRng(1);
      const s = net.init(p, rng);
      for (let i = 0; i < 1000; i++) net.step(s, p, net.timestep(p), rng);
      expect(net.diagnostics!(s, p)).toEqual([]);
    }
    const p = defaultParams(net.params);
    const s = net.init(p, createRng(1));
    s.T[0] = s.T[0]! + 1e-6; // 4 mJ from nowhere
    const d = net.diagnostics!(s, p);
    expect(d.map((x) => [x.code, x.key])).toEqual([['ledger-drift', 'dU']]);
  });
});
