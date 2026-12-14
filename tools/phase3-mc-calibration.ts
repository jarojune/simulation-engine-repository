/**
 * Phase 3: the calibration basis of Monte Carlo's statistical claims (physics review, point 2).
 *
 * Each statistical claim compares one or more noisy measurements with an exact result. This
 * repeats every measurement the claim tests make, at many seeds, and records each one's error,
 * so the analysis can state its scatter (standard deviation over seeds), its bias, and how many
 * standard deviations the tolerance is. The runs mirror the tests in
 * `engines/monte-carlo/src/monte-carlo.test.ts`: the same lattices, temperatures, fields and
 * sweep counts, and, like the tests, one generator per test that runs its cases in turn.
 *
 *   tsx tools/phase3-mc-calibration.ts run --from 1 --to 250 --out <file.jsonl>
 *   tsx tools/phase3-mc-calibration.ts analyse <file.jsonl>…  [--json]
 *
 * Seed i uses createRng(0x5eed0000 + i) for the 4 × 4 test, + 2i for the paramagnet and
 * + 3i for the scan (offsets 1e6 apart), so no two runs share a generator.
 */

import { appendFileSync, readFileSync } from 'node:fs';
import { createRng } from '../packages/kernel/src/numerics/rng.ts';
import {
  ISING_TC,
  isingDensityOfStates,
  isingEnergyPerSpin,
  isingExact,
  isingSpontaneousMagnetization,
  paramagnet,
} from '../packages/equations/src/models/stat-mech.ts';
import { MC_START, createLattice, measureAt } from '../engines/monte-carlo/src/monte-carlo.ts';

const EXACT_CASES = [
  [1.5, 0],
  [2.5, 0],
  [3.5, 0.4],
] as const;
const PARA_CASES = [
  [1, 0.5],
  [0.5, 1],
  [4, 0.3],
] as const;
const TEMPS = [1.5, 1.8, 2.0, 2.1, 2.2, 2.25, 2.3, 2.35, 2.4, 2.5, 2.6, 2.8, 3.0, 3.5];

interface Row {
  i: number;
  /** Signed errors, keyed by component. */
  err: Record<string, number>;
  /** The scan, as the tests see it: kT, ⟨|m|⟩, χ', C. */
  scan: { absM: number[]; chi: number[]; C: number[] };
}

function one(i: number, dos: ReturnType<typeof isingDensityOfStates>): Row {
  const err: Record<string, number> = {};

  let rng = createRng(0x5eed0000 + i);
  for (const [kT, h] of EXACT_CASES) {
    const s = createLattice(4, 1, kT, h, MC_START.random, rng);
    const p = measureAt(s, kT, h, 2000, 200_000, rng);
    const x = isingExact(dos, kT, h);
    err[`4x4 e @${kT}`] = p.e - x.energy;
    err[`4x4 |m| @${kT}`] = p.absM - x.absMagnetization;
    err[`4x4 C/C @${kT}`] = (p.heatCapacity - x.heatCapacity) / x.heatCapacity;
  }

  rng = createRng(0x5eed0000 + 1_000_000 + i);
  for (const [kT, h] of PARA_CASES) {
    const s = createLattice(32, 0, kT, h, MC_START.random, rng);
    const p = measureAt(s, kT, h, 50, 400, rng);
    const m = paramagnet(h / kT).magnetization;
    err[`para m @${kT},${h}`] = p.m - m;
    err[`para e @${kT},${h}`] = p.e - -h * m;
  }

  rng = createRng(0x5eed0000 + 2_000_000 + i);
  const s = createLattice(32, 1, 1.5, 0, MC_START.up, rng);
  const scan = TEMPS.map((kT) => measureAt(s, kT, 0, 600, 3000, rng));
  for (const [k, kT] of TEMPS.entries()) {
    if (kT <= 2.0) err[`yang @${kT}`] = scan[k]!.absM - isingSpontaneousMagnetization(kT);
    if ([1.5, 2.0, 2.6, 3.0, 3.5].includes(kT))
      err[`onsager @${kT}`] = scan[k]!.e - isingEnergyPerSpin(kT);
  }
  return {
    i,
    err,
    scan: {
      absM: scan.map((p) => p.absM),
      chi: scan.map((p) => p.susceptibility),
      C: scan.map((p) => p.heatCapacity),
    },
  };
}

// ---------- analysis ----------

const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
const sd = (x: number[]) => {
  const m = mean(x);
  return Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1));
};
/** Upper normal tail, Q(z) = P(Z > z), by the complementary error function. */
function Q(z: number): number {
  // Abramowitz and Stegun 7.1.26 is too coarse in the far tail; use the continued fraction.
  if (z < 0) return 1 - Q(-z);
  if (z < 3) {
    // erfc by series via erf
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

interface Component {
  name: string;
  claim: string;
  values: number[];
  /** Passes when lo < value < hi. */
  lo: number;
  hi: number;
}

function components(rows: Row[]): Component[] {
  const out: Component[] = [];
  const keys = Object.keys(rows[0]!.err);
  for (const k of keys) {
    const values = rows.map((r) => r.err[k]!);
    const claim = k.startsWith('4x4')
      ? 'exact-4x4'
      : k.startsWith('para')
        ? 'paramagnet'
        : k.startsWith('yang')
          ? 'spontaneous-magnetisation'
          : 'onsager-energy';
    const tol = k.startsWith('4x4 e')
      ? 0.015
      : k.startsWith('4x4 |m|')
        ? 0.01
        : k.startsWith('4x4 C')
          ? 0.1
          : k.startsWith('para')
            ? 0.01
            : 0.02;
    out.push({ name: k, claim, values, lo: -tol, hi: tol });
  }
  const at = (r: Row, kT: number) => TEMPS.indexOf(kT);
  // critical-temperature: four assertions. The halfway one passes when every scan point up to
  // 2.1 has ⟨|m|⟩ ≥ 0.5 and some point from 2.2 to 2.4 has ⟨|m|⟩ < 0.5.
  out.push({
    name: '⟨|m|⟩ @2.0 (> 0.85)',
    claim: 'critical-temperature',
    values: rows.map((r) => r.scan.absM[at(r, 2.0)]!),
    lo: 0.85,
    hi: Infinity,
  });
  out.push({
    name: '⟨|m|⟩ @2.6 (< 0.3)',
    claim: 'critical-temperature',
    values: rows.map((r) => r.scan.absM[at(r, 2.6)]!),
    lo: -Infinity,
    hi: 0.3,
  });
  out.push({
    name: '⟨|m|⟩ @3.5 (< 0.1)',
    claim: 'critical-temperature',
    values: rows.map((r) => r.scan.absM[at(r, 3.5)]!),
    lo: -Infinity,
    hi: 0.1,
  });
  out.push({
    name: 'min ⟨|m|⟩ up to 2.1 (≥ 0.5)',
    claim: 'critical-temperature',
    values: rows.map((r) => Math.min(...r.scan.absM.slice(0, at(r, 2.1) + 1))),
    lo: 0.5,
    hi: Infinity,
  });
  out.push({
    name: '⟨|m|⟩ @2.4 (< 0.5)',
    claim: 'critical-temperature',
    values: rows.map((r) => r.scan.absM[at(r, 2.4)]!),
    lo: -Infinity,
    hi: 0.5,
  });
  // critical-peaks: the peak must be at 2.1–2.4 (2.0 and 2.5 are 0.27 and 0.23 from T_c). The
  // margin is the log of the largest value in that window over the largest outside it.
  for (const [name, f] of [
    ['χ′ peak', (r: Row) => r.scan.chi],
    ['C peak', (r: Row) => r.scan.C],
  ] as const) {
    out.push({
      name: `${name}: log(max inside / max outside)`,
      claim: 'critical-peaks',
      values: rows.map((r) => {
        const v = f(r);
        const inside = TEMPS.map((t, k) => (Math.abs(t - ISING_TC) < 0.2 ? v[k]! : 0));
        const outside = TEMPS.map((t, k) => (Math.abs(t - ISING_TC) < 0.2 ? 0 : v[k]!));
        return Math.log(Math.max(...inside) / Math.max(...outside));
      }),
      lo: 0,
      hi: Infinity,
    });
  }
  return out;
}

function analyse(files: string[], json: boolean): void {
  const rows: Row[] = files.flatMap((f) =>
    readFileSync(f, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Row),
  );
  const comps = components(rows).map((c) => {
    const m = mean(c.values);
    const s = sd(c.values);
    const zLo = Number.isFinite(c.lo) ? (m - c.lo) / s : Infinity;
    const zHi = Number.isFinite(c.hi) ? (c.hi - m) / s : Infinity;
    const failed = c.values.filter((v) => !(v > c.lo && v < c.hi)).length;
    return {
      claim: c.claim,
      name: c.name,
      n: c.values.length,
      mean: m,
      sd: s,
      se: s / Math.sqrt(c.values.length),
      worst: Math.max(...c.values.map((v) => Math.abs(v))),
      zLo,
      zHi,
      z: Math.min(zLo, zHi),
      pNormal: Q(zLo) + Q(zHi),
      failed,
      // Is the normal tail a fair extrapolation? Skewness, and how many values lie beyond
      // 3 sd on the side of the bound, against the normal's 0.135 %.
      skew: mean(c.values.map((v) => ((v - m) / s) ** 3)),
      beyond3: c.values.filter((v) => (zHi <= zLo ? v > m + 3 * s : v < m - 3 * s)).length,
    };
  });
  const claims = [...new Set(comps.map((c) => c.claim))].map((claim) => {
    const cs = comps.filter((c) => c.claim === claim);
    return {
      claim,
      components: cs.length,
      zMin: Math.min(...cs.map((c) => c.z)),
      pUnion: cs.reduce((a, c) => a + c.pNormal, 0),
      failed: rows.filter((_, r) =>
        components([rows[r]!])
          .filter((c) => c.claim === claim)
          .some((c) => !(c.values[0]! > c.lo && c.values[0]! < c.hi)),
      ).length,
    };
  });
  // The four scan claims share one run: how often does any of them fail?
  const scanClaims = new Set([
    'spontaneous-magnetisation',
    'onsager-energy',
    'critical-temperature',
    'critical-peaks',
  ]);
  const scanUnion = claims.filter((c) => scanClaims.has(c.claim)).reduce((a, c) => a + c.pUnion, 0);
  const peakTemps = (pick: (r: Row) => number[]) => {
    const n: Record<string, number> = {};
    for (const r of rows) {
      const v = pick(r);
      const k = TEMPS[v.indexOf(Math.max(...v))]!;
      n[k] = (n[k] ?? 0) + 1;
    }
    return n;
  };
  const half: Record<string, number> = {};
  for (const r of rows) {
    const k = TEMPS.find((_, j) => r.scan.absM[j]! < 0.5)!;
    half[k] = (half[k] ?? 0) + 1;
  }
  const result = {
    seeds: rows.length,
    components: comps,
    claims,
    scanUnion,
    halfway: half,
    chiPeak: peakTemps((r) => r.scan.chi),
    cPeak: peakTemps((r) => r.scan.C),
  };
  if (json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const g = (x: number) =>
    Math.abs(x) >= 1e-3 && Math.abs(x) < 1e4 ? x.toFixed(4) : x.toExponential(2);
  console.log(`${rows.length} seeds\n`);
  console.log(
    'claim | component | mean | sd | worst |x| | z to bound | P(fail), normal | skew | beyond 3 sd | failed',
  );
  for (const c of comps)
    console.log(
      `${c.claim} | ${c.name} | ${g(c.mean)} | ${g(c.sd)} | ${g(c.worst)} | ${c.z.toFixed(2)} | ${c.pNormal.toExponential(1)} | ${c.skew.toFixed(2)} | ${c.beyond3} (normal ${(c.n * 0.00135).toFixed(1)}) | ${c.failed}`,
    );
  console.log('\nclaim | components | smallest z | union bound | failed');
  for (const c of claims)
    console.log(
      `${c.claim} | ${c.components} | ${c.zMin.toFixed(2)} | ${c.pUnion.toExponential(1)} | ${c.failed}`,
    );
  console.log(`\nscan claims together (union): ${scanUnion.toExponential(1)}`);
  console.log('first scan temperature with ⟨|m|⟩ < 0.5:', half);
  console.log('χ′ peak at:', result.chiPeak);
  console.log('C peak at:', result.cPeak);
}

const [cmd, ...rest] = process.argv.slice(2);
const arg = (k: string) => {
  const j = rest.indexOf(k);
  return j < 0 ? undefined : rest[j + 1];
};
if (cmd === 'run') {
  const from = Number(arg('--from') ?? 1);
  const to = Number(arg('--to') ?? 100);
  const out = arg('--out')!;
  const dos = isingDensityOfStates(4);
  for (let i = from; i <= to; i++) appendFileSync(out, JSON.stringify(one(i, dos)) + '\n');
} else if (cmd === 'analyse') {
  analyse(
    rest.filter((a) => !a.startsWith('--')),
    rest.includes('--json'),
  );
} else {
  console.error(
    'usage: phase3-mc-calibration.ts run --from a --to b --out f | analyse f… [--json]',
  );
  process.exit(2);
}
