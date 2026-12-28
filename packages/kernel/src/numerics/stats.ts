/** Statistics for simulation measurements and statistical tests. */

import * as exact from './exact.js';
import { gammaQ } from './special.js';

/** Welford's online mean and variance. */
export class RunningStats {
  private n = 0;
  private m = 0;
  private s = 0;
  private lo = Infinity;
  private hi = -Infinity;

  push(x: number): this {
    this.n++;
    const d = x - this.m;
    this.m += d / this.n;
    this.s += d * (x - this.m);
    if (x < this.lo) this.lo = x;
    if (x > this.hi) this.hi = x;
    return this;
  }

  get count(): number {
    return this.n;
  }
  get mean(): number {
    return this.n ? this.m : NaN;
  }
  /** Unbiased sample variance. */
  get variance(): number {
    return this.n > 1 ? this.s / (this.n - 1) : NaN;
  }
  get stdDev(): number {
    return Math.sqrt(this.variance);
  }
  /** Standard error of the mean, valid only for uncorrelated samples. */
  get stdErr(): number {
    return Math.sqrt(this.variance / this.n);
  }
  get min(): number {
    return this.lo;
  }
  get max(): number {
    return this.hi;
  }
}

export function mean(xs: readonly number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

export function variance(xs: readonly number[]): number {
  const m = mean(xs);
  let s = 0;
  for (const x of xs) s += (x - m) ** 2;
  return s / (xs.length - 1);
}

export interface BlockEstimate {
  mean: number;
  /** Standard error of the mean, corrected for correlation between successive samples. */
  stdErr: number;
  blocks: number;
  blockSize: number;
}

/**
 * Block averaging (Flyvbjerg & Petersen, J. Chem. Phys. 91, 461 (1989)).
 * Successive simulation samples are correlated, so the naive σ/√n underestimates the error.
 * Averaging over blocks longer than the correlation time gives independent block means.
 */
export function blockAverage(samples: readonly number[], blocks = 20): BlockEstimate {
  const blockSize = Math.floor(samples.length / blocks);
  if (blockSize < 1) throw new RangeError(`Need at least ${blocks} samples for ${blocks} blocks`);
  const means: number[] = [];
  for (let b = 0; b < blocks; b++) {
    let s = 0;
    for (let i = b * blockSize; i < (b + 1) * blockSize; i++) s += samples[i]!;
    means.push(s / blockSize);
  }
  return { mean: mean(means), stdErr: Math.sqrt(variance(means) / blocks), blocks, blockSize };
}

/** Fixed-width histogram on [lo, hi). Values outside the range are counted separately. */
export class Histogram {
  readonly counts: Float64Array;
  readonly width: number;
  total = 0;
  outside = 0;

  constructor(
    readonly lo: number,
    readonly hi: number,
    readonly bins: number,
  ) {
    this.counts = new Float64Array(bins);
    this.width = (hi - lo) / bins;
  }

  push(x: number): this {
    this.total++;
    const i = Math.floor((x - this.lo) / this.width);
    if (i >= 0 && i < this.bins) this.counts[i]!++;
    else this.outside++;
    return this;
  }

  pushAll(xs: Iterable<number>): this {
    for (const x of xs) this.push(x);
    return this;
  }

  center(i: number): number {
    return this.lo + (i + 0.5) * this.width;
  }

  /** Probability density estimate in each bin (integrates to the in-range fraction). */
  density(): number[] {
    return Array.from(this.counts, (c) => c / (this.total * this.width));
  }
}

export interface ChiSquaredResult {
  /** Σ (observed − expected)² / expected over the (merged) bins. */
  statistic: number;
  /** Degrees of freedom: bins − 1 − fitted parameters. */
  dof: number;
  /** Probability of a statistic at least this large if the model is right. */
  pValue: number;
  /** Bins after merging. */
  bins: number;
}

/**
 * Pearson's χ² goodness-of-fit test of histogram counts against model probabilities, one per
 * bin. Neighbouring bins are merged, left to right, until each expects at least `minExpected`
 * counts (the χ² approximation needs that); probability the bins leave out (Σp < 1) goes into
 * the last bin. The counts must be independent samples.
 */
export function chiSquaredTest(
  observed: readonly number[],
  probabilities: readonly number[],
  { minExpected = 5, fitted = 0 }: { minExpected?: number; fitted?: number } = {},
): ChiSquaredResult {
  if (observed.length !== probabilities.length)
    throw new RangeError('chiSquaredTest needs one probability per bin');
  const n = observed.reduce((a, b) => a + b, 0);
  const pTotal = probabilities.reduce((a, b) => a + b, 0);
  const obs: number[] = [];
  const exp: number[] = [];
  let o = 0;
  let e = 0;
  for (let i = 0; i < observed.length; i++) {
    o += observed[i]!;
    e += n * probabilities[i]!;
    if (e >= minExpected) {
      obs.push(o);
      exp.push(e);
      o = 0;
      e = 0;
    }
  }
  e += n * Math.max(0, 1 - pTotal);
  if (obs.length === 0 || e >= minExpected) {
    obs.push(o);
    exp.push(e);
  } else {
    obs[obs.length - 1]! += o;
    exp[exp.length - 1]! += e;
  }
  let statistic = 0;
  for (let i = 0; i < obs.length; i++) {
    if (exp[i]! > 0) statistic += (obs[i]! - exp[i]!) ** 2 / exp[i]!;
    else if (obs[i]! > 0) statistic = Infinity;
  }
  const dof = obs.length - 1 - fitted;
  return {
    statistic,
    dof,
    pValue: dof > 0 ? gammaQ(dof / 2, statistic / 2) : Number.NaN,
    bins: obs.length,
  };
}

export interface KsResult {
  /** Largest gap between empirical and model CDF. */
  statistic: number;
  /** Asymptotic p-value. */
  pValue: number;
  n: number;
}

/** One-sample Kolmogorov–Smirnov test of `samples` against a model CDF. */
export function ksTest(samples: readonly number[], cdf: (x: number) => number): KsResult {
  const xs = samples.slice().sort((a, b) => a - b);
  const n = xs.length;
  let d = 0;
  for (let i = 0; i < n; i++) {
    const F = cdf(xs[i]!);
    d = Math.max(d, (i + 1) / n - F, F - i / n);
  }
  // Stephens (1970) small-sample correction to the Kolmogorov distribution argument.
  const sqn = Math.sqrt(n);
  return { statistic: d, pValue: kolmogorovQ((sqn + 0.12 + 0.11 / sqn) * d), n };
}

/** Survival function of the Kolmogorov distribution, Q(λ) = 2 Σ (−1)^{k−1} e^{−2k²λ²}. */
export function kolmogorovQ(lambda: number): number {
  if (lambda < 0.2) return 1;
  let sum = 0;
  for (let k = 1; k <= 100; k++) {
    const term = exact.exp(-2 * k * k * lambda * lambda);
    sum += (k % 2 ? 1 : -1) * term;
    if (term < 1e-16) break;
  }
  return Math.min(1, Math.max(0, 2 * sum));
}
