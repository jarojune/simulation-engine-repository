import { describe, expect, it } from 'vitest';
import { CONSTANTS, R, b_Wien, hbar, sigma_SB } from './constants.js';
import { dimEquals, dimMul } from '../units/dimension.js';

// CODATA 2022 recommended values (all exact here, because they follow from the SI defining constants).
describe('derived constants agree with CODATA 2022', () => {
  it('R = 8.314 462 618… J/(mol·K)', () => expect(R.value).toBeCloseTo(8.314462618, 9));
  it('σ = 5.670 374 419… × 10⁻⁸ W/(m²·K⁴)', () =>
    expect(sigma_SB.value / 5.670374419e-8).toBeCloseTo(1, 9));
  it('b = 2.897 771 955… × 10⁻³ m·K', () =>
    expect(b_Wien.value / 2.897771955e-3).toBeCloseTo(1, 9));
  it('ħ = 1.054 571 817 646… × 10⁻³⁴ J·s', () =>
    expect(hbar.value / 1.054571817646e-34).toBeCloseTo(1, 11));
});

describe('constant dimensions', () => {
  it('R has the dimension of k_B × N_A', () => {
    expect(dimEquals(R.dimension, dimMul(CONSTANTS.k_B.dimension, CONSTANTS.N_A.dimension))).toBe(
      true,
    );
  });

  it('every constant documents its source', () => {
    for (const c of Object.values(CONSTANTS)) expect(c.source.length).toBeGreaterThan(0);
  });
});
