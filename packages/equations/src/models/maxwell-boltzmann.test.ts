import { describe, expect, it } from 'vitest';
import { characteristicSpeeds, sampleSpeed, speedCdf, speedPdf } from './maxwell-boltzmann.js';
import { adaptiveSimpson } from '@simengr/kernel';
import { createRng } from '@simengr/kernel';
import { ksTest } from '@simengr/kernel';
import {
  meanSpeed2d,
  mostProbableSpeed2d,
  rmsSpeed,
  rmsSpeed2d,
} from '../equations/unit1-kinetic.js';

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

it('2D characteristic speeds agree with the registry equations @concept:maxwell-boltzmann @eq:most-probable-speed-2d @eq:mean-speed-2d @eq:rms-speed-2d', () => {
  const s = characteristicSpeeds(T, m, 2);
  expect(s.mostProbable).toBeCloseTo(mostProbableSpeed2d.solveFor('v', { T, m }), 9);
  expect(s.mean).toBeCloseTo(meanSpeed2d.solveFor('v', { T, m }), 9);
  expect(s.rms).toBeCloseTo(rmsSpeed2d.solveFor('v', { T, m }), 9);
  // and they are the peak, the mean and the rms of the 2D density
  const pdf = (v: number) => speedPdf(v, T, m, 2);
  expect(pdf(s.mostProbable)).toBeGreaterThan(pdf(s.mostProbable * 0.99));
  expect(pdf(s.mostProbable)).toBeGreaterThan(pdf(s.mostProbable * 1.01));
  const vmax = 12 * s.rms;
  // (tolerances relative to the result: these integrals are of order 10² and 10⁵)
  const mean = adaptiveSimpson((v) => v * pdf(v), 0, vmax, 1e-9 * s.mean);
  const meanSquare = adaptiveSimpson((v) => v * v * pdf(v), 0, vmax, 1e-9 * s.rms ** 2);
  expect(mean / s.mean).toBeCloseTo(1, 8);
  expect(Math.sqrt(meanSquare) / s.rms).toBeCloseTo(1, 8);
});
