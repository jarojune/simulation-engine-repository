/**
 * Recorder (architecture §7): time series for plots, running averages with honest error bars,
 * and CSV export.
 *
 * Averages are time-weighted (each frame counts for the simulated time it covers), so the
 * average of a rate measurement such as pressure is the ratio of totals: Σ impulse / Σ time.
 * Error bars come from block averaging over a fixed number of blocks that lengthen as data
 * accumulates. That is right for observables whose correlations die out within a block. For the
 * Particle Lab's wall pressure, momentum transport makes block means anti-correlated and the
 * bars come out 2–3× too large, i.e. conservative (docs/spikes/phase0.md).
 */

import type { Observables } from '@thermo/core';
import type { Frame } from './driver';

/** Fixed-capacity ring buffer of numbers. */
export class RingBuffer {
  private data: Float64Array;
  private start = 0;
  private count = 0;

  constructor(readonly capacity: number) {
    this.data = new Float64Array(capacity);
  }

  get length(): number {
    return this.count;
  }

  push(v: number): void {
    const i = (this.start + this.count) % this.capacity;
    this.data[i] = v;
    if (this.count < this.capacity) this.count++;
    else this.start = (this.start + 1) % this.capacity;
  }

  /** Oldest first. */
  toArray(): Float64Array {
    const out = new Float64Array(this.count);
    for (let k = 0; k < this.count; k++) out[k] = this.data[(this.start + k) % this.capacity]!;
    return out;
  }

  clear(): void {
    this.start = 0;
    this.count = 0;
  }
}

/**
 * Weighted samples with bounded memory. When full, adjacent pairs merge into one sample
 * (their weighted mean, with summed weight) and the stride doubles: from then on, `stride`
 * incoming samples are pooled before one is stored. Every stored sample therefore covers the
 * same number of raw samples, so equal-count blocks stay equal-length blocks; that is what
 * block averaging needs.
 */
export class WeightedSamples {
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

export interface RecorderOptions {
  /** Points kept for time-series plots. */
  capacity?: number;
  /** Blocks used for error bars. */
  blocks?: number;
  /** Observable keys to leave out entirely. */
  exclude?: readonly string[];
  /** Running totals: kept in the series (and CSV) but never averaged. */
  cumulative?: readonly string[];
}

export class Recorder {
  private readonly capacity: number;
  private readonly blocks: number;
  private readonly exclude: Set<string>;
  private readonly cumulative: Set<string>;
  private readonly series = new Map<string, RingBuffer>();
  private readonly averages = new Map<string, WeightedSamples>();
  private readonly time: RingBuffer;
  private paramsVersion = -1;
  private epoch = -1;
  private prevT: number | null = null;
  private listeners = new Set<() => void>();

  constructor(opts: RecorderOptions = {}) {
    this.capacity = opts.capacity ?? 2048;
    this.blocks = opts.blocks ?? 10;
    this.exclude = new Set(opts.exclude ?? []);
    this.cumulative = new Set(opts.cumulative ?? []);
    this.time = new RingBuffer(this.capacity);
  }

  /** Record one frame. A parameter change or re-initialisation restarts the averages. */
  push(frame: Frame): void {
    if (frame.epoch !== this.epoch) {
      this.clear();
      this.epoch = frame.epoch;
    }
    if (frame.paramsVersion !== this.paramsVersion) {
      this.resetAverages();
      this.paramsVersion = frame.paramsVersion;
    }
    const t = frame.obs.t;
    if (t === undefined) throw new Error('Recorder needs an observable "t" (time, s)');
    const dt = this.prevT === null ? 0 : t - this.prevT;
    if (frame.steps === 0 && this.prevT !== null && dt === 0) return; // a refresh, not new data
    this.prevT = t;
    this.time.push(t);
    const all: Observables = { ...frame.obs, ...frame.measured };
    for (const [k, v] of Object.entries(all)) {
      if (k === 't' || this.exclude.has(k)) continue;
      let ring = this.series.get(k);
      if (!ring) {
        ring = new RingBuffer(this.capacity);
        // Pad so every series lines up with the time axis.
        for (let i = 1; i < this.time.length; i++) ring.push(NaN);
        this.series.set(k, ring);
      }
      ring.push(v);
      if (dt > 0 && !this.cumulative.has(k)) {
        let acc = this.averages.get(k);
        if (!acc) this.averages.set(k, (acc = new WeightedSamples()));
        acc.push(v, dt);
      }
    }
    // Keys absent from this frame (e.g. measurements on the first frame) get a gap.
    for (const [k, ring] of this.series) if (!(k in all)) ring.push(NaN);
    for (const l of this.listeners) l();
  }

  keys(): string[] {
    return [...this.series.keys()];
  }

  /** Time axis and values for one key, oldest first. */
  getSeries(key: string): { t: Float64Array; v: Float64Array } {
    const ring = this.series.get(key);
    const t = this.time.toArray();
    return { t, v: ring ? ring.toArray() : new Float64Array(t.length).fill(NaN) };
  }

  average(key: string): Average | null {
    return this.averages.get(key)?.estimate(this.blocks) ?? null;
  }

  resetAverages(): void {
    for (const acc of this.averages.values()) acc.clear();
  }

  clear(): void {
    this.time.clear();
    this.series.clear();
    this.averages.clear();
    this.prevT = null;
    for (const l of this.listeners) l();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** CSV of the recorded window: a time column then one column per key (SI units). */
  toCSV(keys: readonly string[] = this.keys(), units: Record<string, string> = {}): string {
    const head = ['t', ...keys].map((k) => {
      const u = k === 't' ? 's' : units[k];
      return u ? `${k} (${u})` : k;
    });
    const t = this.time.toArray();
    const cols = keys.map((k) => this.getSeries(k).v);
    const lines = [head.join(',')];
    for (let i = 0; i < t.length; i++) {
      lines.push(
        [t[i]!, ...cols.map((c) => c[i]!)]
          .map((x) => (Number.isFinite(x) ? String(x) : ''))
          .join(','),
      );
    }
    return lines.join('\n') + '\n';
  }
}
