/**
 * Claims added in phase 2 for a claim class that applies to Thermal Network but had no test
 * (docs/phase-2-plan.md, step 4). They carry no @concept tag, so thermo-explore's Verified
 * panels do not count them.
 */

import { createRng, defaultParams } from '@simengr/kernel';
import { claim } from '@simengr/verify/conformance';
import { describe, expect, it } from 'vitest';
import { LAYOUTS, type ThermalNetworkParams, thermalNetwork as net } from './thermal-network.js';

describe('Thermal Network: convergence', () => {
  it('RK4: the error at a fixed time falls as the fourth power of the step @claim:thermal-network/fourth-order', (ctx) => {
    // Two bodies: T_A relaxes to T_f = (C_A T_A0 + C_B T_B0)/(C_A + C_B) with time constant
    // τ = C_A C_B / ((C_A + C_B) G), exactly.
    const p = {
      ...defaultParams(net.params),
      layout: LAYOUTS.pair,
      TA: 400,
      TB: 300,
      CA: 1000,
      CB: 3000,
      G: 8,
    } as ThermalNetworkParams;
    const tau = (p.CA * p.CB) / ((p.CA + p.CB) * p.G);
    const Tf = (p.CA * p.TA + p.CB * p.TB) / (p.CA + p.CB);
    const tEnd = 2 * tau;
    const errors = [20, 40, 80].map((n) => {
      const rng = createRng(1);
      const s = net.init(p, rng);
      for (let i = 0; i < n; i++) net.step(s, p, tEnd / n, rng);
      const exact = Tf + (p.TA - Tf) * Math.exp(-tEnd / tau);
      return Math.abs(net.observe(s, p).TA - exact);
    });
    const orders = [Math.log2(errors[0]! / errors[1]!), Math.log2(errors[1]! / errors[2]!)];
    for (const order of orders) {
      expect(order).toBeGreaterThan(3.9);
      expect(order).toBeLessThan(4.1);
    }
    // Well above rounding even at the finest step.
    expect(errors[2]!).toBeGreaterThan(1e-9);
    claim(ctx, { measured: orders[0]! - 4, tolerance: 0.1, note: 'order from τ/10 to τ/20' });
    claim(ctx, { measured: orders[1]! - 4, tolerance: 0.1, note: 'order from τ/20 to τ/40' });
  });
});
