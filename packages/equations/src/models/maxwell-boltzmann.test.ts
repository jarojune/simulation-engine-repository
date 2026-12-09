import { describe, expect, it } from 'vitest';
import { characteristicSpeeds, sampleSpeed, speedCdf, speedPdf } from './maxwell-boltzmann';
import { adaptiveSimpson } from '../numerics/quadrature';
import { createRng } from '../numerics/rng';
import { ksTest } from '../numerics/stats';
import { rmsSpeed } from '../equations/unit1-kinetic';

const T = 300;
const m = 6.6335209e-26; // argon

describe.each([2, 3] as const)(
  'Maxwell–Boltzmann speed distribution in %iD @concept:maxwell-boltzmann',
  (d) => {
    const { mostProbable, mean, rms } = characteristicSpeeds(T, m, d);
    const vmax = 10 * rms;

    it('the density integrates to 1', () => {
      expect(adaptiveSimpson((v) => speedPdf(v, T, m, d), 0, vmax, 1e-12)).toBeCloseTo(1, 9);
    });

    it('the CDF is the integral of the density', () => {
      for (const v of [0.3 * rms, rms, 2 * rms]) {
        expect(adaptiveSimpson((x) => speedPdf(x, T, m, d), 0, v, 1e-12)).toBeCloseTo(
          speedCdf(v, T, m, d),
          9,
        );
      }
    });

    it('mean and rms speeds agree with the moments of the density', () => {
      const m1 = adaptiveSimpson((v) => v * speedPdf(v, T, m, d), 0, vmax, 1e-10);
      const m2 = adaptiveSimpson((v) => v * v * speedPdf(v, T, m, d), 0, vmax, 1e-6);
      expect(m1 / mean).toBeCloseTo(1, 8);
      expect(Math.sqrt(m2) / rms).toBeCloseTo(1, 8);
    });

    it('the density peaks at the most probable speed', () => {
      const h = 1e-3 * mostProbable;
      expect(speedPdf(mostProbable, T, m, d)).toBeGreaterThan(speedPdf(mostProbable - h, T, m, d));
      expect(speedPdf(mostProbable, T, m, d)).toBeGreaterThan(speedPdf(mostProbable + h, T, m, d));
    });

    it('speeds built from Gaussian velocity components pass a KS test (fixed seed)', () => {
      const rng = createRng(1859 + d); // Maxwell, 1859
      const speeds = Array.from({ length: 20_000 }, () => sampleSpeed(rng, T, m, d));
      expect(ksTest(speeds, (v) => speedCdf(v, T, m, d)).pValue).toBeGreaterThan(0.01);
    });
  },
);

it('3D rms speed agrees with the registry equation', () => {
  expect(characteristicSpeeds(T, m, 3).rms).toBeCloseTo(rmsSpeed.solveFor('v', { T, m }), 9);
});
