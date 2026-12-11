import { describe, expect, it } from 'vitest';
import { integrateRK4, integrateRK45 } from './ode.js';

describe('RK4', () => {
  it('has fourth-order convergence on y′ = y', () => {
    const err = (n: number) =>
      Math.abs(integrateRK4((_t, y) => [y[0]!], [1], 0, 1, n)[0]! - Math.E);
    const order = Math.log2(err(20) / err(40));
    expect(order).toBeGreaterThan(3.8);
    expect(order).toBeLessThan(4.2);
  });
});

describe('Dormand–Prince RK45', () => {
  it('integrates exponential decay to tolerance', () => {
    const { y } = integrateRK45((_t, y) => [-2 * y[0]!], [1], 0, 3, { rtol: 1e-10, atol: 1e-12 });
    expect(y[0]).toBeCloseTo(Math.exp(-6), 10);
  });

  it('keeps a harmonic oscillator on its energy shell over many periods', () => {
    const { y } = integrateRK45((_t, [x, v]) => [v!, -x!], [1, 0], 0, 20 * Math.PI, {
      rtol: 1e-10,
      atol: 1e-12,
    });
    expect(y[0]).toBeCloseTo(1, 7);
    expect(y[1]).toBeCloseTo(0, 7);
  });

  it('integrates backwards in time', () => {
    const { y } = integrateRK45((_t, y) => [y[0]!], [Math.E], 1, 0);
    expect(y[0]).toBeCloseTo(1, 7);
  });
});
