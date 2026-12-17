import { HEAT_SCENES, decodeHeatGridSnapshot, heatGrid } from '@simengr/heat-grid';
import { checkManifest, createRng, decodeSnapshot } from '@simengr/kernel';
import type { Engine } from '@simengr/kernel';
import { describe, expect, it } from 'vitest';
import { EngineDriver, createDriver } from './driver.js';
import { walkers, walkersManifest } from './fixtures/walkers.js';
import { createWorkerEndpoint, type FromWorker } from './protocol.js';

// thermo-explore's EngineDriver tests. They ran on Particle Lab, which arrives in step 4, so
// they run on the walkers fixture, an engine with the same kinds of members.
describe('EngineDriver', () => {
  it('passes action arguments through (Heat Grid paint brush)', () => {
    const d = new EngineDriver(heatGrid, { scene: 5, nx: 16 }, 1);
    d.dispatch('paint', [4, 5, 0, 1, 0]); // a heater at cell (4, 5)
    const snap = decodeHeatGridSnapshot(d.tick(1, true).snapshot!);
    expect(snap.codes[5 * 16 + 4]! >= 16).toBe(true);
    expect(snap.T[5 * 16 + 4]).toBeCloseTo(373.15, 3);
  });

  it('saves and restores a run: it continues bit for bit, generator included (P4-D3)', () => {
    // An odd number of walkers leaves a normal deviate held between steps.
    const a = new EngineDriver(walkers, { N: 61 }, 9);
    a.setInputs({ bias: 0.3 });
    a.tick(37);
    const saved = a.save();
    expect(saved).toMatchObject({ engine: 'walkers', version: '0.0.0', seed: 9 });
    expect(saved.rng).toHaveLength(5);
    expect(saved.inputs).toEqual({ D: 1, bias: 0.3 });

    const b = new EngineDriver(walkers, { N: 61, L: 20 }, 1);
    const epoch = b.tick(0).epoch;
    b.restore(saved);
    expect(b.params).toEqual(a.params);
    expect(b.inputs).toEqual(a.inputs);
    expect(b.seed).toBe(9);
    const fb = b.tick(0);
    expect(fb.epoch).toBe(epoch + 1);
    expect(fb.measured).toEqual({}); // a fresh measurement interval
    for (let i = 0; i < 3; i++) {
      const x = a.tick(25);
      const y = b.tick(25);
      expect(y.obs).toEqual(x.obs);
      expect(y.snapshot).toEqual(x.snapshot);
    }
    // The saved data is a copy: changing it changes neither run.
    saved.state.fill(0);
    expect(b.tick(1).obs).toEqual(a.tick(1).obs);
  });

  it('saves and restores Heat Grid with its inputs and a painted heater', () => {
    const a = new EngineDriver(heatGrid, { scene: HEAT_SCENES.slab, nx: 24 }, 1);
    a.dispatch('paint', [6, 6, 1, 1, 0]);
    a.setInputs({ Thot: 400, hconv: 50 });
    a.tick(40);
    const b = new EngineDriver(heatGrid, { scene: HEAT_SCENES.slab, nx: 24 }, 1);
    b.restore(a.save());
    const x = a.tick(40);
    const y = b.tick(40);
    expect(y.obs).toEqual(x.obs);
    expect(y.snapshot).toEqual(x.snapshot);
  });

  it('refuses a saved run of another engine or version, and engines that cannot save', () => {
    const saved = new EngineDriver(walkers, { N: 10 }, 1).save();
    const d = new EngineDriver(heatGrid, { nx: 16 }, 1);
    expect(() => d.restore(saved)).toThrow('Saved run is of engine "walkers", not "heat-grid"');
    const w = new EngineDriver(walkers, { N: 10 }, 1);
    expect(() => w.restore({ ...saved, version: '9.9.9' })).toThrow(/walkers 9.9.9; this is 0.0.0/);
    expect(() => w.restore({ ...saved, params: { N: 11 } })).toThrow(
      /N = 10, but the params give 11/,
    );
    const { save: _s, restore: _r, ...plain } = walkers;
    const p = new EngineDriver(plain as typeof walkers, { N: 10 }, 1);
    expect(() => p.save()).toThrow('Engine "walkers" cannot save its state');
    expect(() => p.restore(saved)).toThrow('Engine "walkers" cannot restore a saved state');
  });

  it('rejects unknown engines', () => {
    // Engines are objects now (P3-D6); a worker rejects an id it does not serve.
    const sent: FromWorker[] = [];
    const handle = createWorkerEndpoint({ walkers }, (m) => sent.push(m));
    handle({ type: 'init', engine: 'nope', params: {}, seed: 1 });
    expect(sent).toEqual([
      {
        type: 'error',
        message: 'This worker does not serve the engine "nope"; it serves walkers',
        fatal: true,
      },
    ]);
  });

  it('is deterministic for a seed and differs across seeds', () => {
    const a = new EngineDriver(walkers, { N: 60 }, 5);
    const b = new EngineDriver(walkers, { N: 60 }, 5);
    const c = new EngineDriver(walkers, { N: 60 }, 6);
    for (let i = 0; i < 5; i++) [a, b, c].forEach((d) => d.tick(20));
    expect(a.tick(1).obs).toEqual(b.tick(1).obs);
    expect(a.tick(1).obs.x2).not.toEqual(c.tick(1).obs.x2);
  });

  it('frame grouping does not change the trajectory', () => {
    const a = new EngineDriver(walkers, { N: 60 }, 3);
    const b = new EngineDriver(walkers, { N: 60 }, 3);
    a.tick(100);
    for (let i = 0; i < 10; i++) b.tick(10);
    expect(a.tick(0).obs).toEqual(b.tick(0).obs);
  });

  it('reports interval measurements from the second frame on', () => {
    const d = new EngineDriver(walkers, { N: 80, L: 1 }, 1);
    const f0 = d.tick(0);
    expect(f0.measured).toEqual({});
    const f1 = d.tick(1500);
    expect(f1.measured.rate).toBeGreaterThan(0);
    const f2 = d.tick(500);
    expect(f2.measured.rate).toBe((f2.obs.hits! - f1.obs.hits!) / (f2.obs.t! - f1.obs.t!));
  });

  it('clamps parameters and keeps state for reconfigurable changes', () => {
    const d = new EngineDriver(walkers, { N: 80, D: 1e9 }, 1);
    expect(d.params.D).toBe(walkers.params.D.max);
    const e0 = d.tick(10).epoch;
    expect(d.setParams({ D: 2 })).toBe(false);
    const f = d.tick(0);
    expect(f.epoch).toBe(e0);
    expect(f.obs.D).toBe(2);
    expect(f.measured).toEqual({}); // a fresh measurement interval after a change
    expect(d.setParams({ N: 100 })).toBe(true);
    expect(d.tick(0).epoch).toBe(e0 + 1);
    expect(d.setParams({ N: 100 })).toBe(false); // no-op
  });

  it('reset restarts the run, optionally with a new seed', () => {
    const d = new EngineDriver(walkers, { N: 50 }, 9);
    const first = d.tick(30).obs;
    d.tick(30);
    d.reset();
    expect(d.tick(30).obs).toEqual(first);
    d.reset(10);
    expect(d.seed).toBe(10);
    expect(d.tick(30).obs.x2).not.toEqual(first.x2);
  });

  it('snapshots render data', () => {
    const d = new EngineDriver(walkers, { N: 40 }, 1);
    const f = d.tick(1);
    expect(f.snapshot).toBeInstanceOf(Float32Array);
    expect(decodeSnapshot(walkersManifest.snapshot!, f.snapshot!).arrays.x!.length).toBe(40);
    expect(d.tick(1, false).snapshot).toBeNull();
  });
});

describe('the walkers fixture', () => {
  it('has a consistent manifest', () => {
    expect(checkManifest(walkers)).toEqual([]);
  });
});

describe('createDriver', () => {
  it('takes params and a seed, with the defaults and seed 1 when left out', () => {
    expect(createDriver(walkers).seed).toBe(1);
    expect(createDriver(walkers).params).toEqual({ N: 60, L: 10, D: 1 });
    const d = createDriver(walkers, { params: { N: 20 }, seed: 7 });
    expect(d.tick(5).obs).toEqual(new EngineDriver(walkers, { N: 20 }, 7).tick(5).obs);
  });
});

describe('inputs', () => {
  it('are applied before every step once set, and never before', () => {
    const d = createDriver(walkers, { seed: 2 });
    expect(d.inputs).toBeNull();
    expect(d.tick(1).inputs).toBeNull();
    d.setInputs({ bias: 0.3 });
    expect(d.inputs).toEqual({ D: 1, bias: 0.3 }); // D starts from its mirrored param
    const f = d.tick(50);
    expect(f.inputs).toEqual({ D: 1, bias: 0.3 });

    // The same run by hand: applyInputs then step, every step.
    const p = { N: 60, L: 10, D: 1 };
    const rng = createRng(2);
    const s = walkers.init(p, rng);
    walkers.step(s, p, 0.01, rng);
    for (let i = 0; i < 50; i++) {
      walkers.applyInputs!(s, { D: 1, bias: 0.3 }, p);
      walkers.step(s, p, 0.01, rng);
    }
    expect(f.obs).toEqual(walkers.observe(s, p));
  });

  it('clamp, keep the values not given, and count as a change', () => {
    const d = createDriver(walkers);
    const v0 = d.tick(0).paramsVersion;
    d.setInputs({ bias: 5 });
    expect(d.inputs).toEqual({ D: 1, bias: 1 });
    d.setInputs({ D: 3 });
    expect(d.inputs).toEqual({ D: 3, bias: 1 });
    expect(d.tick(1).paramsVersion).toBe(v0 + 2);
    d.setInputs({ D: 3 }); // unchanged: no change
    expect(d.tick(1).paramsVersion).toBe(v0 + 2);
  });

  it('follow a mirrored param when it changes (P2-D3)', () => {
    const d = createDriver(walkers);
    d.setInputs({ D: 3, bias: 0.1 });
    d.setParams({ D: 0.5 });
    expect(d.inputs).toEqual({ D: 0.5, bias: 0.1 });
    d.setParams({ N: 30 }); // re-initialises; the inputs stay
    expect(d.inputs).toEqual({ D: 0.5, bias: 0.1 });
    expect(d.tick(1).obs.D).toBe(0.5);
  });

  it('are refused for an engine without inputs, or a key the engine does not declare', () => {
    expect(() => createDriver(walkers).setInputs({ T: 1 })).toThrow(
      'Engine "walkers" has no input "T"',
    );
    const v1: Engine<{ a: number }, { x: number }> = {
      id: 'v1',
      title: 'v1',
      params: { a: { key: 'a', min: 0, max: 1, default: 0 } },
      init: () => ({ x: 0 }),
      timestep: () => 1,
      step: (s) => void (s.x += 1),
      observe: (s) => ({ t: s.x }),
    };
    expect(() => createDriver(v1).setInputs({ a: 1 })).toThrow('Engine "v1" takes no inputs');
    expect(createDriver(v1).tick(3).diagnostics).toEqual([]);
  });
});

describe('diagnostics', () => {
  it('come with every frame of a v2 engine', () => {
    const d = createDriver(walkers);
    expect(d.tick(1).diagnostics).toEqual([]);
    d.setInputs({ bias: 0.9 }); // outside the envelope, -0.5 to 0.5
    expect(d.tick(1).diagnostics).toEqual([
      expect.objectContaining({ code: 'out-of-envelope', key: 'bias' }),
    ]);
  });
});

describe('action', () => {
  it('runs an action, as dispatch does', () => {
    const a = createDriver(walkers, { seed: 4 });
    const b = createDriver(walkers, { seed: 4 });
    a.action('kick', [2]);
    b.dispatch('kick', [2]);
    expect(a.tick(10).obs).toEqual(b.tick(10).obs);
    expect(() => a.action('nope')).toThrow('Engine "walkers" has no action "nope"');
  });
});

describe('advance', () => {
  it('takes the whole steps that fit, carrying the rest', () => {
    const d = createDriver(walkers);
    expect(d.timestep).toBe(0.01);
    expect(d.advance(0.035).steps).toBe(3);
    expect(d.advance(0.035).steps).toBe(4); // 0.005 carried
    expect(d.advance(0.03).steps).toBe(3); // no step lost to rounding
    let n = 0;
    for (let i = 0; i < 1000; i++) n += d.advance(0.0013).steps;
    expect(n).toBe(130);
    expect(d.advance(0).steps).toBe(0);
    expect(d.advance(-1).steps).toBe(0);
  });

  it('gives the same run as ticks of the same steps', () => {
    const a = createDriver(walkers, { seed: 8 });
    const b = createDriver(walkers, { seed: 8 });
    a.advance(0.5);
    b.tick(50);
    expect(a.tick(0).obs).toEqual(b.tick(0).obs);
  });

  it('carries nothing across a change of timestep or a re-initialisation', () => {
    const d = createDriver(heatGrid, { params: { scene: HEAT_SCENES.blank, nx: 16 } });
    const dt = d.timestep;
    d.advance(dt * 0.9);
    expect(d.setParams({ nx: 32 })).toBe(true);
    expect(d.advance(d.timestep * 0.5).steps).toBe(0);
  });
});

describe('runUntil', () => {
  it('steps until the predicate holds, checking every `every` steps', () => {
    const d = createDriver(walkers, { params: { L: 1 } });
    const r = d.runUntil((f) => f.obs.hits! >= 100, { maxSteps: 10_000, every: 7 });
    expect(r.reached).toBe(true);
    expect(r.steps % 7).toBe(0);
    expect(r.frame.obs.hits).toBeGreaterThanOrEqual(100);
    expect(r.frame.snapshot).toBeNull();
    // It stopped at the first check that held.
    const e = createDriver(walkers, { params: { L: 1 } });
    e.tick(r.steps - 7);
    expect(e.tick(0).obs.hits).toBeLessThan(100);
  });

  it('checks before stepping, and gives up at the budget', () => {
    const d = createDriver(walkers);
    expect(d.runUntil(() => true, { maxSteps: 10 })).toMatchObject({ reached: true, steps: 0 });
    const r = d.runUntil(() => false, { maxSteps: 25, every: 10 });
    expect(r).toMatchObject({ reached: false, steps: 25 });
    expect(r.frame.obs.t).toBeCloseTo(0.25, 12);
  });

  it('finds Heat Grid’s steady state', () => {
    const d = createDriver(heatGrid, { params: { scene: HEAT_SCENES.slab, nx: 16 } });
    const r = d.runUntil(
      (f) =>
        f.steps > 0 && Math.abs(f.obs.flowHot! - f.obs.flowCold!) < 1e-6 * Math.abs(f.obs.flowHot!),
      { maxSteps: 400_000, every: 500 },
    );
    expect(r.reached).toBe(true);
    expect(r.steps).toBeGreaterThan(0);
  });
});
