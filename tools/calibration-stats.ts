/**
 * Shared analysis for the calibration tools (`phase3-mc-calibration.ts`,
 * `phase3-qx-calibration.ts`): how often a statistical claim may fail by chance, from many
 * seeds of each comparison it makes.
 *
 * A comparison is a list of values over seeds (an error, or a quantity an assertion bounds)
 * that passes when lo < value < hi. Each comparison's chance of failing is extrapolated two
 * ways:
 *
 *   normal     from the mean and standard deviation: it fits the bulk.
 *   exp. tail  an exponential fitted to the 30 values nearest each bound (the top 3 % of
 *              1,000), extended to the bound: heavier than a normal tail, so the cautious one.
 *
 * A claim fails when any of its comparisons fails, so its rate is at most their sum (the union
 * bound). Seed i of every comparison must come from the same run of seed i.
 */

export interface Comparison {
  claim: string;
  name: string;
  values: number[];
  /** Passes when lo < value < hi. */
  lo: number;
  hi: number;
}

export interface ComparisonStats {
  claim: string;
  name: string;
  n: number;
  mean: number;
  sd: number;
  /** The value nearest a bound. */
  worst: number;
  /** Distance from the mean to the nearer bound, in standard deviations. */
  z: number;
  pNormal: number;
  pTail: number;
  skew: number;
  /** Values beyond 3 sd on the side of the nearer bound (a normal has 0.135 %). */
  beyond3: number;
  failed: number;
}

export interface ClaimStats {
  claim: string;
  comparisons: number;
  /** The comparison with the largest estimate. */
  binding: string;
  zMin: number;
  pNormal: number;
  pTail: number;
  /** Seeds at which any comparison failed. */
  failed: number;
}

export const mean = (x: readonly number[]) => x.reduce((a, b) => a + b, 0) / x.length;

export const sd = (x: readonly number[]) => {
  const m = mean(x);
  return Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1));
};

/** Upper normal tail, Q(z) = P(Z > z): a series below 3, a continued fraction above. */
export function Q(z: number): number {
  if (z === Infinity) return 0;
  if (z < 0) return 1 - Q(-z);
  if (z < 3) {
    const t = z / Math.SQRT2;
    let sum = t,
      term = t;
    for (let n = 1; n < 200; n++) {
      term *= (-t * t) / n;
      sum += term / (2 * n + 1);
    }
    return 0.5 * (1 - (2 / Math.sqrt(Math.PI)) * sum);
  }
  let f = 0;
  for (let n = 60; n >= 1; n--) f = n / (z + f);
  return Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI) / (z + f);
}

/**
 * P(value beyond `bound`) on one side (+1: above, −1: below), from an exponential fitted to
 * the k values nearest it. If the bound lies inside those k values, the empirical fraction.
 */
export function expTail(values: readonly number[], bound: number, side: 1 | -1, k = 30): number {
  if (!Number.isFinite(bound)) return 0;
  if (values.length <= k) return NaN;
  const x = values.map((v) => side * v).sort((a, b) => a - b);
  const b = side * bound;
  const u = x[x.length - k - 1]!;
  if (b <= u) return x.filter((v) => v >= b).length / x.length;
  const mu = mean(x.slice(-k).map((v) => v - u));
  if (mu === 0) return 0;
  return (k / x.length) * Math.exp(-(b - u) / mu);
}

export function comparisonStats(c: Comparison): ComparisonStats {
  const m = mean(c.values);
  const s = sd(c.values);
  const zLo = Number.isFinite(c.lo) ? (m - c.lo) / s : Infinity;
  const zHi = Number.isFinite(c.hi) ? (c.hi - m) / s : Infinity;
  const nearHi = zHi <= zLo;
  const distance = (v: number) => Math.min(v - c.lo, c.hi - v);
  return {
    claim: c.claim,
    name: c.name,
    n: c.values.length,
    mean: m,
    sd: s,
    worst: c.values.reduce((a, v) => (distance(v) < distance(a) ? v : a)),
    z: Math.min(zLo, zHi),
    pNormal: Q(zLo) + Q(zHi),
    pTail: expTail(c.values, c.lo, -1) + expTail(c.values, c.hi, 1),
    skew: s > 0 ? mean(c.values.map((v) => ((v - m) / s) ** 3)) : 0,
    beyond3: c.values.filter((v) => (nearHi ? v > m + 3 * s : v < m - 3 * s)).length,
    failed: c.values.filter((v) => !(v > c.lo && v < c.hi)).length,
  };
}

export function claimStats(comparisons: readonly Comparison[]): {
  comparisons: ComparisonStats[];
  claims: ClaimStats[];
} {
  const stats = comparisons.map(comparisonStats);
  const claims = [...new Set(comparisons.map((c) => c.claim))].map((claim) => {
    const cs = comparisons.filter((c) => c.claim === claim);
    const ss = stats.filter((c) => c.claim === claim);
    const worst = (c: ComparisonStats) => Math.max(c.pNormal, Number.isNaN(c.pTail) ? 0 : c.pTail);
    const binding = ss.reduce((a, b) => (worst(b) > worst(a) ? b : a));
    const n = cs[0]!.values.length;
    let failed = 0;
    for (let i = 0; i < n; i++)
      if (cs.some((c) => !(c.values[i]! > c.lo && c.values[i]! < c.hi))) failed++;
    return {
      claim,
      comparisons: cs.length,
      binding: binding.name,
      zMin: Math.min(...ss.map((c) => c.z)),
      pNormal: ss.reduce((a, c) => a + c.pNormal, 0),
      pTail: ss.reduce((a, c) => a + c.pTail, 0),
      failed,
    };
  });
  return { comparisons: stats, claims };
}

const g = (x: number) =>
  x === 0 ? '0' : Math.abs(x) >= 1e-3 && Math.abs(x) < 1e4 ? x.toFixed(4) : x.toExponential(2);
const p = (x: number) => (x < 1e-20 ? '< 1e-20' : x.toExponential(1));

export function printStats(seeds: number, r: ReturnType<typeof claimStats>): void {
  console.log(`${seeds} seeds\n`);
  console.log(
    'claim | comparison | mean | sd | worst | z to bound | normal | exp. tail | skew | beyond 3 sd | failed',
  );
  for (const c of r.comparisons)
    console.log(
      `${c.claim} | ${c.name} | ${g(c.mean)} | ${g(c.sd)} | ${g(c.worst)} | ${c.z.toFixed(2)} | ${p(c.pNormal)} | ${p(c.pTail)} | ${c.skew.toFixed(2)} | ${c.beyond3} (normal ${(c.n * 0.00135).toFixed(1)}) | ${c.failed}`,
    );
  console.log('\nclaim | comparisons | binding | smallest z | normal | exp. tail | failed');
  for (const c of r.claims)
    console.log(
      `${c.claim} | ${c.comparisons} | ${c.binding} | ${c.zMin.toFixed(2)} | ${p(c.pNormal)} | ${p(c.pTail)} | ${c.failed}`,
    );
}
