import { createRng, defaultParams } from '@simengr/kernel';
import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import { type OscillatorParams, __engineExport__ as engine } from './__ENGINE_ID__.js';

/**
 * __ENGINE_TITLE__'s claims (ADR 0017): each test carries one `@claim:__ENGINE_ID__/<id>` tag,
 * and `claim()` records its measured error against its tolerance in verification.json. The
 * template's three are the classes a deterministic engine needs most: an exact solution, a
 * convergence order and a conservation law. Replace them with the new engine's own, and
 * derive each tolerance from the error analysis, not from what a run happened to show.
 */

function params(over: Partial<OscillatorParams>): OscillatorParams {
  return { ...defaultParams(engine.params), ...over } as OscillatorParams;
}

/**
 * The exact solution of m x″ = −k x − c x′ for ζ < 1: x(t) = Re(Z e^{λt}), with
 * λ = ω₀ (−ζ + i √(1 − ζ²)) and Z fixed by x(0) = x₀ and x′(0) = v₀. Returns x and |Z| e^{Re λ t},
 * the mode's amplitude at t.
 */
function exact(p: OscillatorParams, t: number): { x: number; amplitude: number } {
  const w0 = (2 * Math.PI) / p.period;
  const wd = w0 * Math.sqrt(1 - p.dampingRatio ** 2);
  const decay = Math.exp(-p.dampingRatio * w0 * t);
  const A = p.x0;
  const B = (p.v0 + p.dampingRatio * w0 * p.x0) / wd;
  return {
    x: decay * (A * Math.cos(wd * t) + B * Math.sin(wd * t)),
    amplitude: Math.hypot(A, B) * decay,
  };
}

/** Run `n` steps of dt, calling `each` after every step. */
function run(p: OscillatorParams, n: number, dt: number, each?: (t: number, x: number) => void) {
  const rng = createRng(testSeed(1));
  const s = engine.init(p, rng);
  for (let i = 0; i < n; i++) {
    engine.step(s, p, dt, rng);
    each?.(s.t, s.x);
  }
  return s;
}

describe('__ENGINE_TITLE__: claims', () => {
  it.for([0, 0.05, 0.5])(
    'follows the exact solution, within the midpoint rule’s phase error, at ζ = %s @claim:__ENGINE_ID__/exact-solution',
    (zeta, ctx) => {
      const p = params({ dampingRatio: zeta, x0: 0.3, v0: 2, stepsPerPeriod: 1000 });
      const periods = 10;
      const n = periods * p.stepsPerPeriod;
      const dt = engine.timestep(p);
      // Error analysis: per step the midpoint rule multiplies the mode by
      // (1 + λh/2)/(1 − λh/2) = exp(λh + (λh)³/12 + O(h⁵)), so after time t the mode's relative
      // error is |λ|³ h² t / 12 = ω₀ t (ω₀ h)² / 12 to leading order, whatever ζ. The next term
      // is (ω₀h)² / 10 times smaller; the bound allows 1 % for it and for rounding.
      const w0 = (2 * Math.PI) / p.period;
      const bound = (1.01 * (w0 * n * dt) * (w0 * dt) ** 2) / 12;
      let worst = 0;
      run(p, n, dt, (t, x) => {
        const e = exact(p, t);
        worst = Math.max(worst, Math.abs(x - e.x) / e.amplitude);
      });
      claim(ctx, { measured: worst, tolerance: bound, note: 'relative to the mode’s amplitude' });
    },
  );

  it('converges at second order: the error at a fixed time falls as Δt² @claim:__ENGINE_ID__/second-order', (ctx) => {
    const p = params({ dampingRatio: 0.05, x0: 0.3, v0: 2 });
    const tEnd = 2 * p.period;
    const errors = [100, 200, 400].map((perPeriod) => {
      const n = 2 * perPeriod;
      const s = run(p, n, tEnd / n);
      return Math.abs(s.x - exact(p, tEnd).x);
    });
    const orders = [Math.log2(errors[0]! / errors[1]!), Math.log2(errors[1]! / errors[2]!)];
    // Error analysis: the next term of the error is about (ω₀h)² / 10 of the leading one, 4 × 10⁻⁴
    // at 100 steps a period, which moves the observed order by well under 0.01.
    // Well above rounding even at the finest step.
    expect(errors[2]!).toBeGreaterThan(1e-9);
    claim(ctx, { measured: orders[0]! - 2, tolerance: 0.01, note: 'order from 100 to 200 steps' });
    claim(ctx, { measured: orders[1]! - 2, tolerance: 0.01, note: 'order from 200 to 400 steps' });
  });

  it('closes its energy ledger to rounding: E − E₀ = −dissipated, damped or not @claim:__ENGINE_ID__/energy-ledger', (ctx) => {
    // Error analysis: in exact arithmetic the update changes E by exactly −c v̄² Δt, the amount
    // tallied. Rounding the update's coefficients, which are fixed for a run, biases each step
    // by a few units of rounding u = 2⁻⁵³ of the energy, in the same direction every step, so
    // the residual grows linearly: at most 4 u per step (2.4 u measured over 2,400 runs).
    const STEPS = 20_000;
    const tolerance = STEPS * 4 * 2 ** -53;
    const draw = createRng(testSeed(2));
    let worst = 0;
    for (let r = 0; r < 50; r++) {
      const p = params({
        m: 0.1 * 100 ** draw.next(),
        period: 0.1 * 100 ** draw.next(),
        dampingRatio: r % 5 === 0 ? 0 : 0.9 * draw.next(),
        x0: draw.uniform(0.01, 1),
        v0: draw.uniform(0, 10),
        stepsPerPeriod: Math.round(20 * 500 ** draw.next()),
      });
      const s = run(p, STEPS, engine.timestep(p));
      const o = engine.observe(s, p);
      worst = Math.max(worst, Math.abs(o.balance) / o.E0);
    }
    claim(ctx, { measured: worst, tolerance, note: 'relative to the energy at the start' });
  });
});
