/**
 * Estimator (P3-D4): running means with honest error bars, from thermo-explore's recorder,
 * where it was `WeightedSamples`. Its arithmetic is unchanged.
 *
 * Averages are time-weighted (each frame counts for the simulated time it covers), so the
 * average of a rate measurement such as pressure is the ratio of totals: Σ impulse / Σ time.
 * Error bars come from block averaging over a fixed number of blocks that lengthen as data
 * accumulates. That is right for observables whose correlations die out within a block. For the
 * Particle Lab's wall pressure, momentum transport makes block means anti-correlated and the
 * bars come out 2–3× too large, i.e. conservative (thermo-explore, docs/spikes/phase0.md).
 *
 * `Averages` keeps one Estimator per observable over a run's frames and reports `<key>.se`
 * for the observables a contract v2 engine declares `se: true` (P3-D3).
 */

import { isEngineV2 } from '@simengr/kernel';
import type { Observables } from '@simengr/kernel';
import type { AnyEngine, Frame } from './driver.js';

/**
 * Weighted samples with bounded memory. When full, adjacent pairs merge into one sample
 * (their weighted mean, with summed weight) and the stride doubles: from then on, `stride`
 * incoming samples are pooled before one is stored. Every stored sample therefore covers the
 * same number of raw samples, so equal-count blocks stay equal-length blocks; that is what
 * block averaging needs.
 */
export class Estimator {
  private v: Float64Array;
  private w: Float64Array;
  private n = 0;
  private stride = 1;
  private pendCount = 0;
  private pendW = 0;
  private pendWV = 0;
  private totalW = 0;
  private totalWV = 0;

  constructor(private readonly capacity = 4096) {
    if (capacity % 2) throw new Error('capacity must be even');
    this.v = new Float64Array(capacity);
    this.w = new Float64Array(capacity);
  }

  /** Stored (pooled) samples. */
  get length(): number {
    return this.n;
  }

  push(value: number, weight: number): void {
    if (!(weight > 0) || !Number.isFinite(value)) return;
    this.totalW += weight;
    this.totalWV += weight * value;
    this.pendCount++;
    this.pendW += weight;
    this.pendWV += weight * value;
    if (this.pendCount < this.stride) return;
    if (this.n === this.capacity) this.compact();
    this.v[this.n] = this.pendWV / this.pendW;
    this.w[this.n] = this.pendW;
    this.n++;
    this.pendCount = 0;
    this.pendW = 0;
    this.pendWV = 0;
  }

  private compact(): void {
    const half = this.n / 2;
    for (let k = 0; k < half; k++) {
      const w = this.w[2 * k]! + this.w[2 * k + 1]!;
      this.v[k] = (this.v[2 * k]! * this.w[2 * k]! + this.v[2 * k + 1]! * this.w[2 * k + 1]!) / w;
      this.w[k] = w;
    }
    this.n = half;
    this.stride *= 2;
  }

  clear(): void {
    this.n = 0;
    this.stride = 1;
    this.pendCount = this.pendW = this.pendWV = 0;
    this.totalW = this.totalWV = 0;
  }

  /**
   * Weighted mean of everything pushed, and its standard error from `blocks` equal blocks of
   * the stored samples.
   */
  estimate(blocks = 10): Average | null {
    if (this.totalW === 0) return null;
    const n = this.n;
    const mean = this.totalWV / this.totalW;
    const B = Math.min(blocks, Math.floor(n / 2));
    if (B < 4) return { mean, stderr: NaN, samples: n, blocks: 0, weight: this.totalW };
    const means: number[] = [];
    for (let b = 0; b < B; b++) {
      const lo = Math.floor((b * n) / B);
      const hi = Math.floor(((b + 1) * n) / B);
      let bw = 0;
      let bwv = 0;
      for (let k = lo; k < hi; k++) {
        bw += this.w[k]!;
        bwv += this.w[k]! * this.v[k]!;
      }
      means.push(bwv / bw);
    }
    const m = means.reduce((a, x) => a + x, 0) / B;
    const varB = means.reduce((a, x) => a + (x - m) ** 2, 0) / (B - 1);
    return { mean, stderr: Math.sqrt(varB / B), samples: n, blocks: B, weight: this.totalW };
  }
}

export interface Average {
  mean: number;
  /** Standard error of the mean (NaN until there are enough samples). */
  stderr: number;
  samples: number;
  blocks: number;
  /** Total weight (simulated seconds) behind the average. */
  weight: number;
}

export interface Average {
  mean: number;
  /** Standard error of the mean (NaN until there are enough samples). */
  stderr: number;
  samples: number;
  blocks: number;
  /** Total weight (simulated seconds) behind the average. */
  weight: number;
}

/**
 * Running averages of a run's observables and interval measurements, from its frames, as
 * thermo-explore's Recorder keeps them: a param, input or action change restarts them, a
 * re-initialisation too, cumulative observables are never averaged, and a frame that adds no
 * time (a refresh) adds nothing. Frames need the observable `t`.
 */
export class Averages {
  private readonly cumulative: Set<string>;
  private readonly se: Set<string>;
  private readonly blocks: number;
  private readonly estimators = new Map<string, Estimator>();
  private epoch = -1;
  private paramsVersion = -1;
  private prevT: number | null = null;

  constructor(engine: AnyEngine, options: { readonly blocks?: number } = {}) {
    this.blocks = options.blocks ?? 10;
    const v2 = isEngineV2(engine) ? engine.manifest.observables : [];
    this.cumulative = new Set([
      ...(engine.cumulative ?? []),
      ...v2.filter((o) => o.kind === 'cumulative').map((o) => o.key),
    ]);
    this.se = new Set(v2.filter((o) => o.se).map((o) => o.key));
  }

  /** Add one frame. */
  push(frame: Frame): void {
    if (frame.epoch !== this.epoch) {
      this.clear();
      this.epoch = frame.epoch;
    }
    // The steps since the last frame all ran after the change, so its time still counts.
    if (frame.paramsVersion !== this.paramsVersion) {
      this.estimators.clear();
      this.paramsVersion = frame.paramsVersion;
    }
    const t = frame.obs.t;
    if (t === undefined) throw new Error('Averages needs an observable "t"');
    const dt = this.prevT === null ? 0 : t - this.prevT;
    this.prevT = t;
    if (!(dt > 0)) return;
    const all: Observables = { ...frame.obs, ...frame.measured };
    for (const [k, v] of Object.entries(all)) {
      if (k === 't' || this.cumulative.has(k)) continue;
      let e = this.estimators.get(k);
      if (!e) this.estimators.set(k, (e = new Estimator()));
      e.push(v, dt);
    }
  }

  /** The average of one key, or null before any time has passed. */
  get(key: string): Average | null {
    return this.estimators.get(key)?.estimate(this.blocks) ?? null;
  }

  /**
   * Every average as plain numbers: `<key>` the mean, and `<key>.se` its standard error for
   * the observables declared `se: true` (NaN until there are enough samples).
   */
  values(): Observables {
    const out: Record<string, number> = {};
    for (const k of this.estimators.keys()) {
      const a = this.get(k);
      if (!a) continue;
      out[k] = a.mean;
      if (this.se.has(k)) out[`${k}.se`] = a.stderr;
    }
    return out;
  }

  clear(): void {
    this.estimators.clear();
    this.prevT = null;
  }
}
