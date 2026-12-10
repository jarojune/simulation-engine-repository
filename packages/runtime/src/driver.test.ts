import { describe, expect, it } from 'vitest';
import {
  decodeHeatGridSnapshot,
  decodeParticleSnapshot,
  particleLab,
  pressureFromImpulse,
} from '@thermo/core';
import { EngineDriver, getEngine } from './driver';

describe('EngineDriver', () => {
  it('passes action arguments through (Heat Grid paint brush)', () => {
    const d = new EngineDriver('heat-grid', { scene: 5, nx: 16 }, 1);
    d.dispatch('paint', [4, 5, 0, 1, 0]); // a heater at cell (4, 5)
    const snap = decodeHeatGridSnapshot(d.tick(1, true).snapshot!);
    expect(snap.codes[5 * 16 + 4]! >= 16).toBe(true);
    expect(snap.T[5 * 16 + 4]).toBeCloseTo(373.15, 3);
  });

  it('rejects unknown engines', () => {
    expect(() => getEngine('nope')).toThrow(/Unknown engine/);
  });

  it('is deterministic for a seed and differs across seeds', () => {
    const a = new EngineDriver('particle-lab', { N: 60 }, 5);
    const b = new EngineDriver('particle-lab', { N: 60 }, 5);
    const c = new EngineDriver('particle-lab', { N: 60 }, 6);
    for (let i = 0; i < 5; i++) [a, b, c].forEach((d) => d.tick(20));
    expect(a.tick(1).obs).toEqual(b.tick(1).obs);
    expect(a.tick(1).obs.E).not.toEqual(c.tick(1).obs.E);
  });

  it('frame grouping does not change the trajectory', () => {
    const a = new EngineDriver('particle-lab', { N: 60 }, 3);
    const b = new EngineDriver('particle-lab', { N: 60 }, 3);
    a.tick(100);
    for (let i = 0; i < 10; i++) b.tick(10);
    expect(a.tick(0).obs).toEqual(b.tick(0).obs);
  });

  it('reports interval measurements from the second frame on', () => {
    // Smallest box, so walls are hit within a few hundred steps.
    const d = new EngineDriver('particle-lab', { N: 80, L: 0 }, 1);
    const f0 = d.tick(0);
    expect(f0.measured).toEqual({});
    const f1 = d.tick(1500);
    expect(f1.measured.P2).toBeGreaterThan(0);
    const f2 = d.tick(500);
    const dt = f2.obs.t! - f1.obs.t!;
    const smooth = pressureFromImpulse(
      f2.obs.impulseSmooth! - f1.obs.impulseSmooth!,
      dt,
      f2.obs.perimeter!,
    );
    const wall = pressureFromImpulse(f2.obs.impulse! - f1.obs.impulse!, dt, f2.obs.perimeter!);
    expect(f2.measured.P2).toBeCloseTo(smooth, 12);
    expect(f2.measured.P2wall).toBeCloseTo(wall, 12);
  });

  it('clamps parameters and keeps state for reconfigurable changes', () => {
    const d = new EngineDriver('particle-lab', { N: 80, T: 1e9 }, 1);
    expect(d.params.T).toBe(particleLab.params.T.max);
    const e0 = d.tick(10).epoch;
    expect(d.setParams({ T: 200 })).toBe(false);
    const f = d.tick(0);
    expect(f.epoch).toBe(e0);
    expect(f.obs.T).toBeCloseTo(200, 6);
    expect(f.measured).toEqual({}); // a fresh measurement interval after a change
    expect(d.setParams({ N: 100 })).toBe(true);
    expect(d.tick(0).epoch).toBe(e0 + 1);
    expect(d.setParams({ N: 100 })).toBe(false); // no-op
  });

  it('reset restarts the run, optionally with a new seed', () => {
    const d = new EngineDriver('particle-lab', { N: 50 }, 9);
    const first = d.tick(30).obs;
    d.tick(30);
    d.reset();
    expect(d.tick(30).obs).toEqual(first);
    d.reset(10);
    expect(d.seed).toBe(10);
    expect(d.tick(30).obs.E).not.toEqual(first.E);
  });

  it('snapshots render data', () => {
    const d = new EngineDriver('particle-lab', { N: 40 }, 1);
    const f = d.tick(1);
    expect(f.snapshot).toBeInstanceOf(Float32Array);
    expect(decodeParticleSnapshot(f.snapshot!).particles.length).toBe(4 * 40);
    expect(d.tick(1, false).snapshot).toBeNull();
  });
});
