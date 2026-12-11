import { claim } from '@simengr/verify/conformance';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { createRng } from '@simengr/kernel';
import { defaultParams } from '@simengr/kernel';
import {
  LAYOUTS,
  type ThermalNetworkParams,
  decodeNetworkSnapshot,
  thermalNetwork as net,
} from './thermal-network.js';
import { equilibrationEntropy, evolveNetwork } from '@simengr/equations/models/thermal-contact';
import { equilibriumTemperature, thermalRelaxationTime } from '@simengr/equations';

function params(over: Partial<ThermalNetworkParams> = {}): ThermalNetworkParams {
  return { ...defaultParams(net.params), ...over } as ThermalNetworkParams;
}

/**
 * A coarser step than the engine's display pace (which is tuned for animation): still at most
 * 1/20 of the fastest body's time constant, where RK4 is accurate to about 1e-9 per step.
 */
function fastDt(p: ThermalNetworkParams): number {
  return Math.min(net.timestep(p) * 80, Math.min(p.CA, p.CB, p.CC) / (2 * p.G) / 20);
}

/** Run for a simulated time, in steps of the engine's own timestep. */
function run(
  p: ThermalNetworkParams,
  time: number,
  onStep?: (o: ReturnType<typeof net.observe>) => void,
) {
  const rng = createRng(1);
  const s = net.init(p, rng);
  const dt = fastDt(p);
  const n = Math.ceil(time / dt);
  for (let i = 0; i < n; i++) {
    net.step(s, p, dt, rng);
    if (onStep) onStep(net.observe(s, p));
  }
  return { s, obs: net.observe(s, p) };
}

describe('Thermal Network engine @concept:zeroth-law', () => {
  it('two bodies settle at the registry equation’s final temperature @claim:thermal-network/final-temperature @eq:equilibrium-temperature', (ctx) => {
    const p = params({ TA: 373.15, TB: 293.15, CA: 450, CB: 4184, G: 20 });
    const tau = (p.CA * p.CB) / (p.CA + p.CB) / p.G;
    const { obs } = run(p, 30 * tau);
    const Tf = equilibriumTemperature.solveFor('Tf', { C1: p.CA, T1: p.TA, C2: p.CB, T2: p.TB });
    expect(obs.TA).toBeCloseTo(Tf, 6);
    expect(obs.TB).toBeCloseTo(Tf, 6);
    expect(obs.Tf).toBeCloseTo(Tf, 9);
    // toBeCloseTo(x, 6) allows a difference below 5e-7.
    claim(ctx, {
      measured: Math.max(Math.abs(obs.TA - Tf), Math.abs(obs.TB - Tf)),
      tolerance: 5e-7,
    });
  });

  it('the temperature difference decays with the registry time constant @claim:thermal-network/relaxation-time @eq:thermal-relaxation-time', (ctx) => {
    const p = params({ TA: 400, TB: 300, CA: 1000, CB: 3000, G: 8 });
    const tau = thermalRelaxationTime.solveFor('tau', { C1: p.CA, C2: p.CB, G: p.G });
    const { obs } = run(p, tau);
    expect((obs.TA - obs.TB) / 100).toBeCloseTo(Math.exp(-obs.t / tau), 6);
    claim(ctx, { measured: (obs.TA - obs.TB) / 100 - Math.exp(-obs.t / tau), tolerance: 5e-7 });
  });

  it('agrees with an independent adaptive integration of the same network @claim:thermal-network/independent-integration', (ctx) => {
    const p = params({
      layout: LAYOUTS.chain,
      TA: 500,
      TB: 300,
      TC: 200,
      CA: 2000,
      CB: 500,
      CC: 3000,
      G: 5,
    });
    const t = 200;
    const { obs } = run(p, t);
    // Stop the reference at the engine's actual time (a whole number of steps).
    const ref = evolveNetwork(
      [
        { C: p.CA, T: p.TA },
        { C: p.CB, T: p.TB },
        { C: p.CC, T: p.TC },
      ],
      [
        { a: 0, b: 1, G: p.G },
        { a: 1, b: 2, G: p.G },
      ],
      obs.t,
    );
    expect(obs.TA).toBeCloseTo(ref[0]!, 7);
    expect(obs.TB).toBeCloseTo(ref[1]!, 7);
    expect(obs.TC).toBeCloseTo(ref[2]!, 7);
    const worst = Math.max(...[obs.TA, obs.TB, obs.TC].map((T, i) => Math.abs(T - ref[i]!)));
    claim(ctx, { measured: worst, tolerance: 5e-8, note: 'K' });
  });

  it('conserves energy, and the heat through the contacts accounts for every body’s change @claim:thermal-network/energy-conservation', (ctx) => {
    let worst = 0;
    fc.assert(
      fc.property(
        fc.constantFrom(LAYOUTS.pair, LAYOUTS.chain, LAYOUTS.triangle),
        fc.double({ min: 150, max: 900, noNaN: true }),
        fc.double({ min: 150, max: 900, noNaN: true }),
        fc.double({ min: 150, max: 900, noNaN: true }),
        fc.double({ min: 1, max: 5, noNaN: true }),
        fc.double({ min: 1, max: 5, noNaN: true }),
        (layout, TA, TB, TC, a, b) => {
          const p = params({ layout, TA, TB, TC, CA: 10 ** a, CB: 10 ** b, CC: 1000 });
          const { obs } = run(p, (2 * Math.sqrt(p.CA * p.CB)) / p.G);
          const scale = p.CA * TA + p.CB * TB + p.CC * TC;
          expect(Math.abs(obs.dU) / scale).toBeLessThan(1e-12);
          worst = Math.max(worst, Math.abs(obs.dU) / scale);
          // A loses what flows out through A–B and A–C; B gains A–B and loses B–C.
          expect(p.CA * (obs.TA - TA)).toBeCloseTo(-obs.QAB - obs.QAC, 6);
          expect(p.CB * (obs.TB - TB)).toBeCloseTo(obs.QAB - obs.QBC, 6);
        },
      ),
      { seed: 20261209, numRuns: 30, endOnFailure: true },
    );
    claim(ctx, { measured: worst, tolerance: 1e-12, seeds: [20261209] });
  });

  it('every connected arrangement ends at one common temperature @claim:thermal-network/common-temperature', (ctx) => {
    for (const layout of [LAYOUTS.chain, LAYOUTS.triangle]) {
      const p = params({ layout, TA: 600, TB: 250, TC: 400, CA: 1000, CB: 1000, CC: 1000, G: 50 });
      const { obs } = run(p, 40 * (1000 / 50));
      const Tf = (600 + 250 + 400) / 3;
      for (const T of [obs.TA, obs.TB, obs.TC]) expect(T).toBeCloseTo(Tf, 4);
      for (const T of [obs.TA, obs.TB, obs.TC]) claim(ctx, { measured: T - Tf, tolerance: 5e-5 });
    }
  });

  it('a thermometer reads the same for two bodies at the same temperature, and disturbs neither much @claim:thermal-network/thermometer', () => {
    const p = params({
      layout: LAYOUTS.thermometer,
      TA: 350,
      TB: 350,
      TC: 290,
      CA: 4184,
      CB: 4184,
      CC: 20,
      G: 2,
    });
    const rng = createRng(1);
    const s = net.init(p, rng);
    const dt = fastDt(p);
    const settle = 20 * (p.CC / p.G);
    for (let i = 0; i < settle / dt; i++) net.step(s, p, dt, rng);
    const onA = net.observe(s, p);
    expect(onA.flowAB).toBe(0); // A and B do not touch
    expect(onA.TC).toBeCloseTo(onA.TA, 3);
    net.actions!.moveThermometer!(s, p, rng);
    for (let i = 0; i < settle / dt; i++) net.step(s, p, dt, rng);
    const onB = net.observe(s, p);
    expect(onB.TC).toBeCloseTo(onB.TB, 3);
    // The two readings agree to within what taking the first reading cost A: the thermometer
    // took C_C ΔT_C ≈ 20 J × 60 K from A, i.e. about 0.29 K of A's temperature.
    const cost = (p.CC * (p.TA - p.TC)) / (p.CA + p.CC);
    expect(Math.abs(onB.TC - onA.TC)).toBeLessThan(cost * 1.01);
    expect(350 - onB.TA).toBeCloseTo(cost, 3);
    // B was already (almost) at the thermometer's reading: it gives up a hundredth of that.
    expect(350 - onB.TB).toBeLessThan(cost / 100);
  });
});

describe('Thermal Network: the second law @concept:entropy-and-irreversibility', () => {
  it('total entropy never decreases, and heat only ever flows from hot to cold @claim:thermal-network/second-law', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(LAYOUTS.pair, LAYOUTS.chain, LAYOUTS.triangle),
        fc.double({ min: 150, max: 900, noNaN: true }),
        fc.double({ min: 150, max: 900, noNaN: true }),
        fc.double({ min: 150, max: 900, noNaN: true }),
        (layout, TA, TB, TC) => {
          const p = params({ layout, TA, TB, TC, CA: 1000, CB: 3000, CC: 500, G: 20 });
          let last = 0;
          run(p, 2 * (1000 / 20), (o) => {
            expect(o.dS).toBeGreaterThanOrEqual(last - 1e-12);
            expect(o.Sdot).toBeGreaterThanOrEqual(-1e-15);
            last = o.dS;
            // Each contact's flow runs down its temperature difference.
            if (o.flowAB !== 0) expect(Math.sign(o.flowAB)).toBe(Math.sign(o.TA - o.TB));
          });
        },
      ),
      { seed: 20261209, numRuns: 20, endOnFailure: true },
    );
  });

  it('the entropy produced on the way to equilibrium matches the closed form @claim:thermal-network/equilibration-entropy', (ctx) => {
    const p = params({ TA: 400, TB: 250, CA: 1500, CB: 900, G: 30 });
    const { obs } = run(p, 40 * ((1500 * 900) / 2400 / 30));
    const expected = equilibrationEntropy([
      { C: p.CA, T: p.TA },
      { C: p.CB, T: p.TB },
    ]).total;
    expect(obs.dS).toBeGreaterThan(0);
    expect(obs.dS).toBeCloseTo(expected, 6);
    claim(ctx, { measured: obs.dS - expected, tolerance: 5e-7, note: 'J/K' });
    // Equal at the end: nothing more to produce.
    expect(obs.Sdot).toBeLessThan(1e-9);
  });
});

describe('Thermal Network engine plumbing', () => {
  it('changing the arrangement keeps the temperatures; changing a start temperature restarts', () => {
    const p = params({ layout: LAYOUTS.pair });
    const rng = createRng(1);
    const s = net.init(p, rng);
    for (let i = 0; i < 1000; i++) net.step(s, p, net.timestep(p), rng);
    const T = s.T[0];
    expect(net.reconfigure!(s, p, { ...p, layout: LAYOUTS.chain }, rng)).toBe(true);
    expect(s.T[0]).toBe(T);
    expect(net.observe(s, p).flowBC).not.toBe(0);
    expect(net.reconfigure!(s, p, { ...p, TA: 500 }, rng)).toBe(false);
  });

  it('snapshots decode', () => {
    const p = params({ layout: LAYOUTS.triangle });
    const s = net.init(p, createRng(1));
    const snap = decodeNetworkSnapshot(net.snapshot!(s));
    expect(snap.layout).toBe(LAYOUTS.triangle);
    expect(snap.T[0]).toBeCloseTo(p.TA, 3);
    expect(snap.C[1]).toBeCloseTo(p.CB, 0);
    expect(snap.flow[0]).toBeCloseTo(p.G * (p.TA - p.TB), 3);
  });
});
