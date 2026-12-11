import { claim } from '@simengr/verify/conformance';
import { describe, expect, it } from 'vitest';
import { createRng } from '@simengr/kernel';
import { defaultParams } from '@simengr/kernel';
import {
  CELL,
  HEAT_BOUNDARY,
  HEAT_MATERIALS,
  HEAT_SCENES,
  MAT,
  PAINT,
  type HeatGridParams,
  type HeatGridState,
  decodeHeatGridSnapshot,
  diffusivity,
  entropyProductionMap,
  heatGrid,
  observeHeatGrid,
  paintHeatGrid,
  rebaseline,
  stepHeatGrid,
} from './heat-grid.js';
import { conductionResistance } from '@simengr/equations';
import {
  entropyProductionRate,
  newtonCooling,
  parallelResistance,
  seriesWall,
  slabResistance,
} from '@simengr/equations/models/heat-transfer';

const rel = (a: number, b: number) => Math.abs(a - b) / Math.abs(b);

function setup(over: Partial<HeatGridParams>) {
  const p = { ...defaultParams(heatGrid.params), ...over } as HeatGridParams;
  const s = heatGrid.init(p, createRng(1));
  return { p, s, dt: heatGrid.timestep(p) };
}

/** Run until the heat into the hot cells matches the heat out of the cold ones. */
function runToSteady(s: HeatGridState, dt: number, maxSteps = 400_000): void {
  for (let n = 0; n < maxSteps; n += 500) {
    for (let k = 0; k < 500; k++) stepHeatGrid(s, dt);
    if (Math.abs(s.flowHot - s.flowCold) < 1e-10 * Math.abs(s.flowHot)) return;
  }
  throw new Error('no steady state');
}

describe('Heat Grid: conservation and stability', () => {
  it('conserves energy exactly on an insulated plate with mixed materials @claim:heat-grid/energy-conservation @concept:conduction', (ctx) => {
    const { p, s, dt } = setup({ scene: HEAT_SCENES.blank, material: MAT.wood!, nx: 32 });
    const rng = createRng(3);
    for (let c = 0; c < s.T.length; c++) s.T[c] = 250 + 200 * rng.next();
    paintHeatGrid(s, p, [10, 8, 4, PAINT.material, MAT.copper!]);
    paintHeatGrid(s, p, [22, 12, 3, PAINT.material, MAT.foam!]);
    const lo = Math.min(...s.T);
    const hi = Math.max(...s.T);
    const U0 = s.T.reduce((u, T, c) => u + s.C[c]! * T, 0);
    // Copper in wood needs a much shorter stable step: the engine subcycles.
    for (let n = 0; n < 200; n++) stepHeatGrid(s, dt);
    expect(s.substeps).toBeGreaterThan(100);
    const U1 = s.T.reduce((u, T, c) => u + s.C[c]! * T, 0);
    expect(rel(U1, U0)).toBeLessThan(1e-13);
    claim(ctx, { measured: rel(U1, U0), tolerance: 1e-13 });
    // Maximum principle: no new extremes.
    expect(Math.min(...s.T)).toBeGreaterThanOrEqual(lo - 1e-9);
    expect(Math.max(...s.T)).toBeLessThanOrEqual(hi + 1e-9);
    expect(Math.abs(observeHeatGrid(s).balance)).toBeLessThan(1e-9 * U0);
  });

  it('balances heat from heaters, coolers and edges @claim:heat-grid/energy-balance @concept:conduction', (ctx) => {
    const { s, dt } = setup({
      scene: HEAT_SCENES.series,
      nx: 32,
      boundary: HEAT_BOUNDARY.convection,
      hconv: 50,
    });
    for (let n = 0; n < 3000; n++) stepHeatGrid(s, dt);
    const o = observeHeatGrid(s);
    expect(o.Qhot).toBeGreaterThan(0);
    expect(o.Qbnd).not.toBe(0);
    const U = s.T.reduce((u, T, c) => (s.kind[c] === CELL.free ? u + s.C[c]! * T : u), 0);
    expect(Math.abs(o.balance)).toBeLessThan(1e-11 * U);
    claim(ctx, { measured: Math.abs(o.balance) / U, tolerance: 1e-11 });
  });
});

describe('Heat Grid: accuracy', () => {
  it('converges at second order (a cosine mode on an insulated plate) @claim:heat-grid/second-order @concept:conduction', (ctx) => {
    const errors: number[] = [];
    for (const nx of [16, 32, 64]) {
      const { s, dt } = setup({ scene: HEAT_SCENES.blank, material: MAT.steel!, nx, size: 0.2 });
      const alpha = diffusivity(HEAT_MATERIALS[MAT.steel!]!);
      const Lx = 0.2;
      for (let j = 0; j < s.ny; j++)
        for (let i = 0; i < nx; i++)
          s.T[j * nx + i] = 300 + 10 * Math.cos((Math.PI * (i + 0.5) * s.h) / Lx);
      rebaseline(s);
      const tEnd = (0.1 * Lx * Lx) / alpha;
      const steps = Math.round(tEnd / dt);
      for (let n = 0; n < steps; n++) stepHeatGrid(s, dt);
      // Amplitude of the mode, projected out of row 0.
      let a = 0;
      let norm = 0;
      for (let i = 0; i < nx; i++) {
        const c = Math.cos((Math.PI * (i + 0.5)) / nx);
        a += (s.T[i]! - 300) * c;
        norm += c * c;
      }
      const exact = 10 * Math.exp((-(Math.PI ** 2) * alpha * s.t) / (Lx * Lx));
      errors.push(Math.abs(a / norm - exact));
    }
    const order1 = Math.log2(errors[0]! / errors[1]!);
    const order2 = Math.log2(errors[1]! / errors[2]!);
    expect(order1).toBeGreaterThan(1.9);
    expect(order1).toBeLessThan(2.1);
    expect(order2).toBeGreaterThan(1.9);
    expect(order2).toBeLessThan(2.1);
    expect(errors[2]!).toBeLessThan(2e-3);
    claim(ctx, { measured: order1 - 2, tolerance: 0.1, note: 'order from 16 to 32 cells' });
    claim(ctx, { measured: order2 - 2, tolerance: 0.1, note: 'order from 32 to 64 cells' });
  });

  it('a Gaussian hot spot spreads with variance σ₀² + 2αt and keeps its heat @claim:heat-grid/gaussian-spread @concept:conduction', (ctx) => {
    const { s, dt } = setup({ scene: HEAT_SCENES.blank, material: MAT.copper!, nx: 96 });
    const alpha = diffusivity(HEAT_MATERIALS[MAT.copper!]!);
    const h = s.h;
    const s0 = 3 * h;
    const ci = 48;
    const cj = 30;
    for (let j = 0; j < s.ny; j++)
      for (let i = 0; i < s.nx; i++) {
        const r2 = ((i - ci) ** 2 + (j - cj) ** 2) * h * h;
        s.T[j * s.nx + i] = 293.15 + 50 * Math.exp(-r2 / (2 * s0 * s0));
      }
    rebaseline(s);
    const v0 = observeHeatGrid(s).spread2;
    expect(rel(v0, s0 * s0)).toBeLessThan(1e-3);
    const target = 16 * h * h; // 2αt
    const steps = Math.round(target / (2 * alpha) / dt);
    for (let n = 0; n < steps; n++) stepHeatGrid(s, dt);
    const o = observeHeatGrid(s);
    // The second moment of the discrete heat equation grows exactly as 2αt (far from edges).
    expect(rel(o.spread2 - v0, 2 * alpha * s.t)).toBeLessThan(1e-6);
    claim(ctx, { measured: rel(o.spread2 - v0, 2 * alpha * s.t), tolerance: 1e-6 });
    // Peak height falls as σ₀²/(σ₀² + 2αt) (2D).
    const peak = s.T[cj * s.nx + ci]! - 293.15;
    expect(rel(peak, (50 * s0 * s0) / (s0 * s0 + 2 * alpha * s.t))).toBeLessThan(0.02);
  });

  it('a slab between a heater and a cooler settles into a straight line @claim:heat-grid/slab-steady-state @concept:conduction', (ctx) => {
    const { s, dt, p } = setup({ scene: HEAT_SCENES.slab, material: MAT.steel!, nx: 32 });
    runToSteady(s, dt);
    const { nx, ny, h } = s;
    for (const j of [0, 7, ny - 1])
      for (let i = 0; i < nx; i++) {
        const expected = p.Thot + ((p.Tcold - p.Thot) * i) / (nx - 1);
        expect(s.T[j * nx + i]).toBeCloseTo(expected, 6);
      }
    // Q̇ = ΔT/R with R = L/(kA): L between the heater and cooler centres, A = height × 1 m.
    const R = conductionResistance.solveFor('R', {
      L: (nx - 1) * h,
      k: HEAT_MATERIALS[MAT.steel!]!.k,
      A: ny * h,
    });
    expect(rel(s.flowHot, (p.Thot - p.Tcold) / R)).toBeLessThan(1e-8);
    claim(ctx, { measured: rel(s.flowHot, (p.Thot - p.Tcold) / R), tolerance: 1e-8 });
  });

  it('brick and foam in series: resistances add @claim:heat-grid/series-resistance @concept:conduction', (ctx) => {
    const { s, dt, p } = setup({ scene: HEAT_SCENES.series, nx: 32 });
    runToSteady(s, dt);
    const { h, ny } = s;
    const wall = seriesWall(
      [
        { L: 15.5 * h, k: HEAT_MATERIALS[MAT.brick!]!.k },
        { L: 15.5 * h, k: HEAT_MATERIALS[MAT.foam!]!.k },
      ],
      p.Thot,
      p.Tcold,
      ny * h,
    );
    expect(rel(s.flowHot, wall.Qdot)).toBeLessThan(1e-8);
    claim(ctx, { measured: rel(s.flowHot, wall.Qdot), tolerance: 1e-8 });
    // The interface sits close to the hot side: the foam takes almost all the drop.
    expect(wall.temps[1]! - p.Tcold).toBeGreaterThan(0.95 * (p.Thot - p.Tcold));
  });

  it('aluminium and steel side by side: conductances add @claim:heat-grid/parallel-resistance @concept:conduction', (ctx) => {
    const { s, dt, p } = setup({ scene: HEAT_SCENES.parallel, nx: 32 });
    runToSteady(s, dt, 1_500_000);
    const { h, nx, ny } = s;
    const L = (nx - 1) * h;
    const R = parallelResistance([
      slabResistance(L, HEAT_MATERIALS[MAT.aluminium!]!.k, (ny / 2) * h),
      slabResistance(L, HEAT_MATERIALS[MAT.steel!]!.k, (ny / 2) * h),
    ]);
    expect(rel(s.flowHot, (p.Thot - p.Tcold) / R)).toBeLessThan(1e-8);
    claim(ctx, { measured: rel(s.flowHot, (p.Thot - p.Tcold) / R), tolerance: 1e-8 });
  });

  it('a copper plate cooled at its edges follows Newton’s law (tiny Biot number) @claim:heat-grid/lumped-cooling @concept:convection-and-lumped-cooling', (ctx) => {
    const hconv = 25;
    const { s, dt, p } = setup({
      scene: HEAT_SCENES.blank,
      material: MAT.copper!,
      nx: 16,
      boundary: HEAT_BOUNDARY.convection,
      hconv,
    });
    s.T.fill(373.15);
    rebaseline(s);
    const W = p.size;
    const H = s.ny * s.h;
    const cu = HEAT_MATERIALS[MAT.copper!]!;
    // Per metre of depth: C = ρc·W·H, surface 2(W + H); the half-cell conduction is negligible.
    const tau = (cu.rho * cu.c * W * H) / (hconv * 2 * (W + H));
    const Bi = (hconv * ((W * H) / (2 * (W + H)))) / cu.k;
    expect(Bi).toBeLessThan(0.01);
    const steps = Math.round((0.7 * tau) / dt);
    for (let n = 0; n < steps; n++) stepHeatGrid(s, dt);
    const o = observeHeatGrid(s);
    const lumped = newtonCooling(s.t, 373.15, p.T0, tau);
    expect(Math.abs(o.Tmean - lumped)).toBeLessThan(0.005 * (373.15 - p.T0));
    claim(ctx, { measured: Math.abs(o.Tmean - lumped) / (373.15 - p.T0), tolerance: 0.005 });
    // Nearly uniform inside.
    expect(o.Tmax - o.Tmin).toBeLessThan(0.01 * (o.Tmean - p.T0));
  });

  it('edges held at T₀ pull the whole plate to T₀ @claim:heat-grid/held-edges @concept:conduction', (ctx) => {
    const { s, dt, p } = setup({
      scene: HEAT_SCENES.pulse,
      material: MAT.aluminium!,
      nx: 16,
      boundary: HEAT_BOUNDARY.held,
    });
    for (let n = 0; n < 20_000; n++) stepHeatGrid(s, dt);
    const o = observeHeatGrid(s);
    expect(o.Tmax - p.T0).toBeLessThan(1e-6);
    claim(ctx, { measured: o.Tmax - p.T0, tolerance: 1e-6, note: 'K' });
    const U = s.T.reduce((u, T, c) => u + s.C[c]! * T, 0);
    expect(Math.abs(o.balance)).toBeLessThan(1e-11 * U);
  });
});

describe('Heat Grid: engine plumbing', () => {
  it('paint, reconfigure and snapshot @concept:conduction', () => {
    const { p, s } = setup({ scene: HEAT_SCENES.blank, nx: 16 });
    heatGrid.actions!.paint!(s, p, createRng(1), [3, 4, 1, PAINT.hot, 0]);
    heatGrid.actions!.paint!(s, p, createRng(1), [12, 4, 0, PAINT.cold, 0]);
    expect(s.kind[4 * 16 + 3]).toBe(CELL.hot);
    expect(s.kind[4 * 16 + 4]).toBe(CELL.hot);
    expect(s.kind[4 * 16 + 12]).toBe(CELL.cold);
    expect(s.T[4 * 16 + 3]).toBe(p.Thot);
    // Changing the hot temperature updates painted heaters in place.
    const next = { ...p, Thot: 500 };
    expect(heatGrid.reconfigure!(s, p, next, createRng(1))).toBe(true);
    expect(s.T[4 * 16 + 3]).toBe(500);
    expect(heatGrid.reconfigure!(s, next, { ...next, nx: 32 }, createRng(1))).toBe(false);
    heatGrid.actions!.paint!(s, next, createRng(1), [8, 8, 0, PAINT.temperature, 400]);
    expect(s.T[8 * 16 + 8]).toBe(400);
    heatGrid.actions!.equalize!(s, next, createRng(1));
    expect(s.T[8 * 16 + 8]).toBe(next.T0);
    const snap = decodeHeatGridSnapshot(heatGrid.snapshot!(s));
    expect(snap.nx).toBe(16);
    expect(snap.ny).toBe(10);
    expect(snap.T).toHaveLength(160);
    expect(snap.codes[4 * 16 + 3]).toBe(p.material + 16 * CELL.hot);
  });
});

describe('Heat Grid: entropy production @concept:entropy-production', () => {
  it('a steady slab makes entropy at exactly Q̇(1/T_c − 1/T_h) and exports all of it @claim:heat-grid/steady-entropy-production', (ctx) => {
    const { s, dt, p } = setup({ scene: HEAT_SCENES.slab, material: MAT.steel!, nx: 32 });
    runToSteady(s, dt);
    const o = observeHeatGrid(s);
    const expected = entropyProductionRate(s.flowHot, p.Thot, p.Tcold);
    // the faces telescope: Σ F(1/T_{i+1} − 1/T_i) = F(1/T_c − 1/T_h) along each row
    expect(rel(o.Sgen, expected)).toBeLessThan(1e-8);
    expect(rel(o.Sexport, o.Sgen)).toBeLessThan(1e-8);
    claim(ctx, { measured: rel(o.Sgen, expected), tolerance: 1e-8 });
    claim(ctx, { measured: rel(o.Sexport, o.Sgen), tolerance: 1e-8, note: 'export' });
    expect(o.Sgen).toBeGreaterThan(0);
  });

  it('an isolated plate relaxing to uniform temperature only gains entropy @claim:heat-grid/second-law', () => {
    const { s, dt } = setup({ scene: HEAT_SCENES.pulse, nx: 32 });
    let last = 0;
    for (let n = 0; n < 4000; n++) {
      stepHeatGrid(s, dt);
      expect(s.Sgen).toBeGreaterThanOrEqual(0);
      expect(s.Sexport).toBe(0);
      if (n % 400 === 0) {
        expect(s.SgenTotal).toBeGreaterThanOrEqual(last);
        last = s.SgenTotal;
      }
    }
    expect(observeHeatGrid(s).SgenTotal).toBeGreaterThan(0);
  });

  it('the entropy ledger closes as the step shrinks (first order in the step) @claim:heat-grid/entropy-ledger-order', (ctx) => {
    // Forward Euler moves T linearly, but ln T is concave: each step raises Σ C ln T by less
    // than the entropy produced, by about C(ΔT/T)²/2. The shortfall per unit time ∝ dt.
    const residual = (fraction: number) => {
      const { s } = setup({ scene: HEAT_SCENES.pulse, nx: 32 });
      const sub = fraction * s.dtStable;
      const until = 400 * 0.1 * s.dtStable;
      while (s.t < until - 1e-12) stepHeatGrid(s, Math.min(sub, until - s.t));
      const o = observeHeatGrid(s);
      return o.entropyBalance / o.SgenTotal;
    };
    const coarse = residual(0.4);
    const fine = residual(0.1);
    expect(coarse).toBeLessThan(0);
    expect(coarse / fine).toBeGreaterThan(3);
    expect(coarse / fine).toBeLessThan(5);
    expect(Math.abs(fine)).toBeLessThan(0.05);
    claim(ctx, { measured: coarse / fine - 4, tolerance: 1, note: 'residual ratio for a 4× step' });
    claim(ctx, { measured: fine, tolerance: 0.05, note: 'residual at 0.1 of the stable step' });
  });

  it('with cooled edges the ledger closes: ΔS = S_gen − S_export @claim:heat-grid/entropy-balance', (ctx) => {
    const { s, dt } = setup({
      scene: HEAT_SCENES.block,
      nx: 32,
      boundary: HEAT_BOUNDARY.convection,
      hconv: 25,
    });
    for (let n = 0; n < 6000; n++) stepHeatGrid(s, dt);
    const o = observeHeatGrid(s);
    expect(o.SexpTotal).toBeGreaterThan(0);
    expect(Math.abs(o.entropyBalance)).toBeLessThan(0.01 * o.SgenTotal);
    claim(ctx, { measured: o.entropyBalance / o.SgenTotal, tolerance: 0.01 });
  });

  it('the local map adds up to the total on an insulated plate @claim:heat-grid/entropy-map', (ctx) => {
    const { s, dt } = setup({ scene: HEAT_SCENES.series, nx: 32 });
    for (let n = 0; n < 3000; n++) stepHeatGrid(s, dt);
    const snap = decodeHeatGridSnapshot(heatGrid.snapshot!(s));
    const map = entropyProductionMap(snap);
    const total = map.reduce((a, b) => a + b, 0) * snap.h * snap.h;
    // the snapshot rounds temperatures to single precision
    expect(rel(total, s.Sgen)).toBeLessThan(1e-3);
    claim(ctx, { measured: rel(total, s.Sgen), tolerance: 1e-3 });
    expect(Math.min(...map)).toBeGreaterThanOrEqual(0);
  });
});
