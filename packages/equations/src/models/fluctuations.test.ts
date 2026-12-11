import { describe, expect, it } from 'vitest';
import {
  density,
  dragMeanWorkContinuous,
  dragWorkStats,
  gaussianViolationProbability,
  jarzynskiEstimate,
  quenchWorkDensity,
  trapFreeEnergy,
  trapWork,
  violationFraction,
  workStats,
  type TrapProtocol,
} from './fluctuations';
import { createRng } from '../numerics/rng';
import { adaptiveSimpson } from '../numerics/quadrature';

const stiffen: TrapProtocol = { kind: 'stiffness', k0: 1, k1: 4, distance: 0, duration: 0.5 };
const drag: TrapProtocol = { kind: 'drag', k0: 2, k1: 2, distance: 3, duration: 2 };

describe('work fluctuations of a trapped bead @concept:fluctuation-theorems', () => {
  it('the second law holds on average: ⟨W⟩ > ΔF, yet some runs beat it', () => {
    const { works, deltaF } = trapWork(stiffen, createRng(1), { runs: 20000, steps: 50 });
    const { mean } = workStats(works);
    expect(deltaF).toBeCloseTo(Math.log(2), 12); // ½ ln 4
    expect(mean).toBeGreaterThan(deltaF);
    expect(violationFraction(works, deltaF)).toBeGreaterThan(0.05);
  });

  it('Jarzynski: ⟨e^{−W/kT}⟩ gives ΔF for fast and slow stiffening', () => {
    for (const duration of [0.02, 0.5, 5]) {
      const p = { ...stiffen, duration };
      const { works, deltaF } = trapWork(p, createRng(2), { runs: 40000, steps: 40 });
      const est = jarzynskiEstimate(works);
      expect(Math.abs(est - deltaF)).toBeLessThan(0.02);
      // slower protocols dissipate less
      if (duration === 5) expect(workStats(works).mean - deltaF).toBeLessThan(0.08);
    }
  });

  it('Jarzynski also holds backwards (ΔF → −ΔF) and for a dragged trap (ΔF = 0)', () => {
    const back = trapWork(stiffen, createRng(3), { runs: 40000, steps: 40, reverse: true });
    expect(back.deltaF).toBeCloseTo(-Math.log(2), 12);
    expect(Math.abs(jarzynskiEstimate(back.works) - back.deltaF)).toBeLessThan(0.02);
    const d = trapWork(drag, createRng(4), { runs: 40000, steps: 100 });
    expect(Math.abs(jarzynskiEstimate(d.works))).toBeLessThan(0.05);
  });

  it('a quench (one step) follows the scaled χ² work density', () => {
    const { works } = trapWork(stiffen, createRng(5), { runs: 100000, steps: 1 });
    // instantaneous: ⟨W⟩ = ½(k1 − k0)kT/k0 = 1.5
    expect(workStats(works).mean).toBeCloseTo(1.5, 1);
    const area = adaptiveSimpson((w) => quenchWorkDensity(w, 1, 4), 1e-12, 60, 1e-10);
    expect(area).toBeCloseTo(1, 4);
    // the fraction below 0.5 against the density's integral
    const below = Array.from(works).filter((w) => w < 0.5).length / works.length;
    const cdf = adaptiveSimpson((w) => quenchWorkDensity(w, 1, 4), 1e-12, 0.5, 1e-10);
    expect(Math.abs(below - cdf)).toBeLessThan(0.006);
  });

  it('dragged trap: Gaussian work with the exact mean and variance 2kT⟨W⟩', () => {
    const { works } = trapWork(drag, createRng(6), { runs: 40000, steps: 100 });
    const exact = dragWorkStats(drag, { steps: 100 });
    const { mean, variance } = workStats(works);
    expect(Math.abs(mean - exact.mean)).toBeLessThan(4 * Math.sqrt(exact.variance / works.length));
    expect(variance / exact.variance).toBeCloseTo(1, 1);
    // P(W < 0) matches the Gaussian prediction
    expect(violationFraction(works, 0)).toBeCloseTo(gaussianViolationProbability(exact.mean, 0), 2);
    // the stepped protocol converges to the continuous drag
    const fine = dragWorkStats(drag, { steps: 20000 }).mean;
    expect(fine).toBeCloseTo(dragMeanWorkContinuous(2, 1, 3, 2), 3);
  });

  it('Crooks: ln[P_F(W)/P_R(−W)] is a line of slope 1/kT through W = ΔF', () => {
    const fwd = trapWork(stiffen, createRng(7), { runs: 200000, steps: 20 });
    const rev = trapWork(stiffen, createRng(8), { runs: 200000, steps: 20, reverse: true });
    const dF = fwd.deltaF;
    // bins over the overlap region around ΔF
    const lo = dF - 0.4;
    const hi = dF + 0.4;
    const bins = 8;
    const pf = density(fwd.works, lo, hi, bins);
    const pr = density(
      Array.from(rev.works, (w) => -w),
      lo,
      hi,
      bins,
    );
    const xs: number[] = [];
    const ys: number[] = [];
    for (let b = 0; b < bins; b++) {
      if (pf[b]! > 0 && pr[b]! > 0) {
        xs.push(lo + (b + 0.5) * ((hi - lo) / bins));
        ys.push(Math.log(pf[b]! / pr[b]!));
      }
    }
    const n = xs.length;
    const mx = xs.reduce((a, b) => a + b, 0) / n;
    const my = ys.reduce((a, b) => a + b, 0) / n;
    let sxy = 0;
    let sxx = 0;
    for (let i = 0; i < n; i++) {
      sxy += (xs[i]! - mx) * (ys[i]! - my);
      sxx += (xs[i]! - mx) ** 2;
    }
    const slope = sxy / sxx;
    const crossing = mx - my / slope;
    expect(slope).toBeCloseTo(1, 1);
    expect(crossing).toBeCloseTo(dF, 1);
  });

  it('runs are reproducible from the seed', () => {
    const a = trapWork(drag, createRng(9), { runs: 10, keep: 2 });
    const b = trapWork(drag, createRng(9), { runs: 10, keep: 2 });
    expect(Array.from(a.works)).toEqual(Array.from(b.works));
    expect(a.paths).toHaveLength(2);
    expect(a.paths[0]).toHaveLength(101);
    expect(trapFreeEnergy(drag)).toBe(0);
  });
});
