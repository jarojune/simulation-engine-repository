import { describe, expect, it } from 'vitest';
import { ARGON, SI, createUnitSystem, reducedUnits } from './unit-system.js';
import { DIM } from './dimension.js';
import { CONSTANTS } from '../constants/constants.js';

describe('unit systems', () => {
  const lj = reducedUnits(ARGON);

  it('SI is the identity', () => {
    expect(SI.toSI(3.5, DIM.pressure)).toBe(3.5);
  });

  it('in reduced units k_B = 1 exactly (the unit of temperature is ε/k_B)', () => {
    expect(lj.fromSI(CONSTANTS.k_B.value, CONSTANTS.k_B.dimension)).toBeCloseTo(1, 14);
  });

  it('the argon time unit τ = σ√(m/ε) is about 2.15 ps', () => {
    expect(lj.toSI(1, DIM.time)).toBeGreaterThan(2.1e-12);
    expect(lj.toSI(1, DIM.time)).toBeLessThan(2.2e-12);
  });

  it('round-trips any dimension', () => {
    for (const d of Object.values(DIM))
      expect(lj.toSI(lj.fromSI(1.234, d), d)).toBeCloseTo(1.234, 12);
  });

  it('derived units follow from base units: ε/σ² for 2D pressure', () => {
    const eps = ARGON.epsilonOverK * CONSTANTS.k_B.value;
    expect(lj.toSI(1, DIM.pressure2d) / (eps / ARGON.sigma ** 2)).toBeCloseTo(1, 12);
    expect(createUnitSystem('x', { length: 2 }).toSI(1, DIM.area)).toBe(4);
  });
});
