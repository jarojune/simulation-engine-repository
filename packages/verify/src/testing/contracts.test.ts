/**
 * Tests of the testers: deliberately broken equations must be caught by the contract checks.
 */

import { describe, expect, it } from 'vitest';
import { defineEquation } from '../equations/define';
import { checkDimensions, checkExamples, checkRoundTrip } from './contracts';
import { createRng } from '../numerics/rng';

const base = {
  name: 'test',
  unit: 1,
  validity: 'test only',
  symbols: { P: 'P', V: 'V', n: 'n', T: 'T' },
  constants: ['R'],
} as const;

describe('contract checks catch broken equations', () => {
  it('a dimensionally wrong formula (PV = nRT²) fails the covariance check', () => {
    const broken = defineEquation({
      ...base,
      id: 'broken-dims',
      latex: 'PV = nRT^2',
      solve: {
        P: ({ V, n, T }, { R }) => (n * R * T * T) / V,
        T: ({ P, V, n }, { R }) => Math.sqrt((P * V) / (n * R)),
      },
      examples: [{ given: { V: 1, n: 1, T: 1 }, expect: { P: 8.31446261815324 } }],
    });
    expect(checkDimensions(broken, createRng(1)).length).toBeGreaterThan(0);
    // ...even though it is internally consistent:
    expect(checkRoundTrip(broken, createRng(1))).toEqual([]);
  });

  it('inconsistent solvers fail the round-trip check', () => {
    const broken = defineEquation({
      ...base,
      id: 'broken-solvers',
      latex: 'PV = nRT',
      solve: {
        P: ({ V, n, T }, { R }) => (n * R * T) / V,
        V: ({ P, n, T }, { R }) => (n * R * T) / P,
        T: ({ P, V, n }, { R }) => (P * V) / (2 * n * R), // factor-of-two slip
      },
      examples: [{ given: { V: 1, n: 1, T: 1 }, expect: { P: 8.31446261815324 } }],
    });
    expect(checkRoundTrip(broken, createRng(2)).some((f) => f.message.startsWith('T:'))).toBe(true);
    // A factor of two is dimensionless, so the covariance check rightly lets it through.
    expect(checkDimensions(broken, createRng(2))).toEqual([]);
  });

  it('a wrong worked example fails the example check', () => {
    const broken = defineEquation({
      ...base,
      id: 'broken-example',
      latex: 'PV = nRT',
      solve: { P: ({ V, n, T }, { R }) => (n * R * T) / V },
      examples: [{ given: { V: 1, n: 1, T: 1 }, expect: { P: 8.3 } }],
    });
    expect(checkExamples(broken)).toHaveLength(1);
  });

  it('symbols without a closed form are solved numerically', () => {
    const eq = defineEquation({
      ...base,
      id: 'numeric-only',
      latex: 'PV = nRT',
      solve: { P: ({ V, n, T }, { R }) => (n * R * T) / V },
      examples: [
        { given: { P: 101325, n: 1, T: 273.15 }, expect: { V: 0.022413969545014137 }, rtol: 1e-10 },
      ],
    });
    expect(eq.hasClosedForm('V')).toBe(false);
    expect(checkExamples(eq)).toEqual([]);
    expect(checkRoundTrip(eq, createRng(3))).toEqual([]);
  });
});
