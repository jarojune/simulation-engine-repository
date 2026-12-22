// The conformance check for steady engines (ADR 0031), against the deflection fixture and
// broken copies of it.

import { describe, expect, it } from 'vitest';
import { checkSteady } from './checks.js';
import { type DeflectionState, deflection, deflectionManifest } from './fixtures/deflection.js';
import { line } from './fixtures/line.js';
import type { AnyEngineV2 } from './run.js';
import { conformance } from './suite.js';

const random = { seed: 7, runs: 5, steps: 20 };

const broken = (step: (typeof deflection)['step']) => ({ ...deflection, step }) as AnyEngineV2;

conformance(deflection as AnyEngineV2, {
  module: { url: new URL('./fixtures/deflection.ts', import.meta.url).href, export: 'deflection' },
  runs: 5,
  steps: 20,
});

describe('steady engines', () => {
  it('passes one that a step only evaluates', () =>
    expect(checkSteady(deflection as AnyEngineV2, random)).toEqual([]));

  it('fails one that moves a little on every step', () => {
    const engine = broken((s, p, dt, rng) => {
      deflection.step(s, p, dt, rng);
      s.tip *= 1 + 1e-15 * s.t;
    });
    expect(checkSteady(engine, random)[0]).toMatch(
      /^steady: repeating a step changes the result: observable "tip" is .* against .* \(first at seed 7, params \{/,
    );
  });

  it('fails one that relaxes towards its answer', () => {
    const engine = broken((s, p, dt) => {
      s.tip += 0.5 * ((s.F * p.L ** 3) / (3 * p.EI) - s.tip);
      s.t += dt;
    });
    expect(checkSteady(engine, random)[0]).toMatch(/observable "tip"/);
  });

  it('fails one whose answer depends on the length of the step', () => {
    const engine = broken((s, p, dt) => {
      s.tip = (dt * s.F * p.L ** 3) / (3 * p.EI);
      s.t += dt;
    });
    expect(checkSteady(engine, random)[0]).toMatch(/observable "tip"/);
  });

  it('fails one that changes only its snapshot, but lets the header’s t change', () => {
    const engine = {
      ...deflection,
      manifest: {
        ...deflectionManifest,
        snapshot: { type: 'float32', header: [{ key: 'tip' }, { key: 'age' }], arrays: [] },
      },
    } as AnyEngineV2;
    expect(checkSteady(engine, random)[0]).toMatch(/snapshot element 1/);
  });

  it('fails one that draws random numbers, even unused', () => {
    const engine = broken((s, p, dt, rng) => {
      rng.next();
      deflection.step(s as DeflectionState, p, dt, rng);
    });
    expect(checkSteady(engine, random)[0]).toMatch(
      /^steady: a step draws from the random generator/,
    );
  });

  it('checks nothing for an engine that runs in time', () => {
    expect(checkSteady(line as AnyEngineV2, random)).toEqual([]);
  });
});
