import { describe, expect, it } from 'vitest';
import {
  DIMENSION_PUZZLES,
  FormulaError,
  checkFormula,
  dimensionOf,
  quantitySymbols,
} from './formula.js';
import { DIM, dim, dimEquals } from './dimension.js';

describe('formula dimension checker @concept:quantities-and-units', () => {
  const s = quantitySymbols({ v: 'v', T: 'T', m: 'm', t: 't', L: 'L' });

  it('works out dimensions of products, quotients, powers and roots', () => {
    expect(dimEquals(dimensionOf('L / t', s), DIM.speed)).toBe(true);
    expect(dimEquals(dimensionOf('m * v^2 / 2', s), DIM.energy)).toBe(true);
    expect(dimEquals(dimensionOf('sqrt(k_B * T / m)', s), DIM.speed)).toBe(true);
    expect(dimEquals(dimensionOf('L^(1/2) * L^0.5', s), DIM.length)).toBe(true);
    expect(dimEquals(dimensionOf('2 * pi', s), dim())).toBe(true);
    expect(dimEquals(dimensionOf('m·v', s), dim({ kg: 1, m: 1, s: -1 }))).toBe(true);
  });

  it('rejects adding unlike quantities and transcendental functions of dimensioned values', () => {
    expect(() => dimensionOf('L + t', s)).toThrow(FormulaError);
    expect(() => dimensionOf('exp(t)', s)).toThrow(/pure number/);
    expect(() => dimensionOf('ln(L / t)', s)).toThrow(/pure number/);
    expect(() => dimensionOf('L^t', s)).toThrow(/pure number/);
    expect(dimEquals(dimensionOf('exp(-L / (v * t))', s), dim())).toBe(true);
  });

  it('reports syntax problems and unknown symbols as readable errors', () => {
    expect(() => dimensionOf('L * ', s)).toThrow(/ends too soon/);
    expect(() => dimensionOf('(L', s)).toThrow(/Expected/);
    expect(() => dimensionOf('q', s)).toThrow(/Unknown symbol "q"/);
    expect(checkFormula('v', s).valid).toBe(false);
  });

  it('checks both sides of a formula', () => {
    expect(checkFormula('v = L / t', s)).toMatchObject({ valid: true });
    const bad = checkFormula('v = L * t', s);
    expect(bad.valid).toBe(false);
    expect(bad.message).toMatch(/left side is in m·s⁻¹/);
  });

  it.each(DIMENSION_PUZZLES.map((p) => [p.formula, p] as const))(
    'puzzle "%s" has the verdict the checker gives',
    (_, p) => {
      expect(checkFormula(p.formula, quantitySymbols(p.symbols)).valid).toBe(p.valid);
    },
  );

  it('the puzzle set has both valid and invalid formulas', () => {
    expect(DIMENSION_PUZZLES.some((p) => p.valid)).toBe(true);
    expect(DIMENSION_PUZZLES.some((p) => !p.valid)).toBe(true);
  });
});
