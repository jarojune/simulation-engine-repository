import { createRng, defaultParams } from '@simengr/kernel';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import {
  type BeamParams,
  type BeamState,
  DEFLECTION_LIMIT,
  SLOPE_LIMIT,
  SUPPORTS,
  beam as engine,
  fieldExtremes,
} from './beam.js';

/** The two warnings that the linear theory no longer fits: where they start, and what they see. */

const params = (over: Partial<BeamParams>) =>
  ({ ...defaultParams(engine.params), ...over }) as BeamParams;
const start = (p: BeamParams): BeamState => engine.init(p, createRng(testSeed(1)));
const codes = (s: BeamState, p: BeamParams) =>
  engine.diagnostics!(s, p)
    .map((d) => d.code)
    .filter((c) => c.startsWith('large'));

/** Put the nodes on w(x), with slopes w′(x): unknowns w and ℓw′. */
function bend(s: BeamState, w: (x: number) => number, slope: (x: number) => number): void {
  for (let i = 0; i <= s.n; i++) {
    s.u[2 * i] = w(i * s.l);
    s.u[2 * i + 1] = s.l * slope(i * s.l);
  }
}

describe('Beam: diagnostics for the small-deflection theory', () => {
  it.each([1, -1])('a sixth mode is too steep long before it is too deep, sign %i', (sign) => {
    const p = params({ supports: SUPPORTS.simplySupported, elements: 32 });
    const s = start(p);
    const [a, k] = [sign * 0.02, 6 * Math.PI];
    bend(
      s,
      (x) => a * Math.sin(k * x),
      (x) => a * k * Math.cos(k * x),
    );
    expect(fieldExtremes(s.u, s.l).slope).toBeCloseTo(0.377, 3);
    expect(codes(s, p)).toEqual(['large-slope']);
  });

  it.each([1, -1])('warns past each limit, not at it, sign %i', (sign) => {
    const p = params({ elements: 8 }); // ℓ = 1/8 m, so the arithmetic below is exact
    const s = start(p);
    const up = 1 + 2 ** -50;
    s.u[9] = sign * SLOPE_LIMIT * s.l; // the slope at one node; it falls away on both sides
    expect(codes(s, p)).toEqual([]);
    s.u[9]! *= up;
    expect(codes(s, p)).toEqual(['large-slope']);
    s.u.fill(0);
    s.u[8] = sign * DEFLECTION_LIMIT * p.L;
    expect(codes(s, p)).not.toContain('large-deflection');
    s.u[8]! *= up;
    expect(codes(s, p)).toContain('large-deflection');
  });

  it('finds the largest deflection and slope inside elements, as dense sampling does', () => {
    const rng = createRng(testSeed(2));
    for (let run = 0; run < 200; run++) {
      const l = rng.uniform(0.01, 2);
      const u = Float64Array.from({ length: 18 }, () => rng.uniform(-1, 1));
      let [w, turn] = [0, 0];
      const parts = 2000;
      for (let i = 0; i + 2 < u.length; i += 2)
        for (let j = 0; j <= parts; j++) {
          const z = j / parts;
          const [a, f, b, g] = u.subarray(i, i + 4) as unknown as [number, number, number, number];
          const h = z * z * (3 - 2 * z);
          w = Math.max(w, Math.abs(a * (1 - h) + b * h + z * (1 - z) * (f * (1 - z) - g * z)));
          turn = Math.max(
            turn,
            Math.abs(6 * z * (1 - z) * (b - a) + f * (1 - z) * (1 - 3 * z) + g * z * (3 * z - 2)),
          );
        }
      const found = fieldExtremes(u, l);
      // Sampling misses a peak by at most (1/2)(half a spacing)² times the second derivative (< 40).
      const miss = 20 * (0.5 / parts) ** 2;
      expect(found.deflection).toBeGreaterThanOrEqual(w - 1e-14);
      expect(found.deflection).toBeLessThanOrEqual(w + miss);
      expect(found.slope * l).toBeGreaterThanOrEqual(turn - 1e-14);
      expect(found.slope * l).toBeLessThanOrEqual(turn + miss);
    }
  });

  it('a straight beam at rest warns of nothing', () => {
    const p = params({});
    expect(fieldExtremes(new Float64Array(34), 0.1)).toEqual({ deflection: 0, slope: 0 });
    expect(codes(start(p), p)).toEqual([]);
  });

  // The largest static slope, in PL²/EI or qL³/EI, from the textbook deflections, and where the
  // slope limit is met: the deflection there, over L, for the same load.
  it.for([
    ['a cantilever, load at its tip', SUPPORTS.cantilever, 1, 'pointLoad', 1 / 2, 1 / 3],
    ['a cantilever, uniform load', SUPPORTS.cantilever, 1, 'uniformLoad', 1 / 6, 1 / 8],
    [
      'simple supports, load at midspan',
      SUPPORTS.simplySupported,
      0.5,
      'pointLoad',
      1 / 16,
      1 / 48,
    ],
    [
      'simple supports, uniform load',
      SUPPORTS.simplySupported,
      0.5,
      'uniformLoad',
      1 / 24,
      5 / 384,
    ],
    ['fixed ends, load at midspan', SUPPORTS.fixed, 0.5, 'pointLoad', 1 / 64, 1 / 192],
    // x(1 − x)(1 − 2x)/12 is largest at x = (1 − 1/√3)/2, between nodes: 1/(72√3).
    [
      'fixed ends, uniform load',
      SUPPORTS.fixed,
      0.5,
      'uniformLoad',
      1 / (72 * Math.sqrt(3)),
      1 / 384,
    ],
  ] as const)(
    'starts at the right load, either way: %s',
    ([, supports, loadPosition, key, steep, deep]) => {
      const base = params({ supports, loadPosition, EI: 40, elements: 32 });
      for (const sign of [1, -1])
        for (const [limit, share, code] of [
          [SLOPE_LIMIT, steep, 'large-slope'],
          [DEFLECTION_LIMIT, deep, 'large-deflection'],
        ] as const) {
          const load = (sign * limit * base.EI) / share;
          for (const [factor, warned] of [
            [0.999, false],
            [1.001, true],
          ] as const) {
            const p = { ...base, [key]: factor * load };
            // Straight still: the warning is about where the beam would rest.
            expect(codes(start(p), p).includes(code), `${code} at ${factor}`).toBe(warned);
          }
        }
    },
  );

  it('warns while the motion is too steep, and stops when it has settled', () => {
    // A sudden load swings the beam to nearly twice a static slope of 0.1.
    const p = params({ supports: SUPPORTS.simplySupported, loadPosition: 0.5, dampingRatio: 0.1 });
    const s = start(p);
    // 1000/(16 × 875) + 600/(24 × 875) = 0.0714 + 0.0286
    engine.applyInputs!(s, { pointLoad: 1000, uniformLoad: 600 }, p);
    expect(codes(s, p)).toEqual([]);
    const seen = new Set<string>();
    const rng = createRng(testSeed(1));
    const dt = engine.timestep(p);
    for (let i = 0; i < p.stepsPerPeriod; i++) {
      engine.step(s, p, dt, rng);
      codes(s, p).forEach((c) => seen.add(c));
    }
    expect([...seen]).toEqual(['large-slope']);
    for (let i = 0; i < 10 * p.stepsPerPeriod; i++) engine.step(s, p, dt, rng);
    expect(codes(s, p)).toEqual([]);
  });
});
