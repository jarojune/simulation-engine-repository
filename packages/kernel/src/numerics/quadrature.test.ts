import { describe, expect, it } from 'vitest';
import { adaptiveSimpson, gaussLegendre, trapezoid } from './quadrature.js';

describe('quadrature', () => {
  it('∫₀^π sin x dx = 2', () => {
    expect(adaptiveSimpson(Math.sin, 0, Math.PI, 1e-12)).toBeCloseTo(2, 11);
    expect(gaussLegendre(Math.sin, 0, Math.PI, 4)).toBeCloseTo(2, 13);
  });

  it('Gaussian integral: ∫ e^{−x²} dx = √π', () => {
    expect(gaussLegendre((x) => Math.exp(-x * x), -10, 10, 40)).toBeCloseTo(Math.sqrt(Math.PI), 13);
  });

  it('Planck integral: ∫₀^∞ x³/(eˣ − 1) dx = π⁴/15 (the origin of σT⁴)', () => {
    const f = (x: number) => (x === 0 ? 0 : (x * x * x) / Math.expm1(x));
    expect(adaptiveSimpson(f, 0, 60, 1e-12)).toBeCloseTo(Math.PI ** 4 / 15, 9);
  });

  it('trapezoid rule on samples', () => {
    const xs = Array.from({ length: 1001 }, (_, i) => i / 1000);
    expect(
      trapezoid(
        xs,
        xs.map((x) => 2 * x),
      ),
    ).toBeCloseTo(1, 12);
  });
});
