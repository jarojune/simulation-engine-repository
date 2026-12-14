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
import { createRng } from '../packages/kernel/src/numerics/rng.js';
import {
  ISING_TC,
  isingDensityOfStates,
  isingEnergyPerSpin,
  isingExact,
  isingSpontaneousMagnetization,
  paramagnet,
} from '../packages/equations/src/models/stat-mech.js';
import { MC_START, createLattice, measureAt } from '../engines/monte-carlo/src/monte-carlo.js';
import { type Comparison, claimStats, printStats } from './calibration-stats.js';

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

function components(rows: Row[]): Comparison[] {
  const out: Comparison[] = [];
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
  const at = (kT: number) => TEMPS.indexOf(kT);
  // critical-temperature: four assertions. The halfway one passes when every scan point up to
  // 2.1 has ⟨|m|⟩ ≥ 0.5 and some point from 2.2 to 2.4 has ⟨|m|⟩ < 0.5.
  out.push({
    name: '⟨|m|⟩ @2.0 (> 0.85)',
    claim: 'critical-temperature',
    values: rows.map((r) => r.scan.absM[at(2.0)]!),
    lo: 0.85,
    hi: Infinity,
  });
  out.push({
    name: '⟨|m|⟩ @2.6 (< 0.3)',
    claim: 'critical-temperature',
    values: rows.map((r) => r.scan.absM[at(2.6)]!),
    lo: -Infinity,
    hi: 0.3,
  });
  out.push({
    name: '⟨|m|⟩ @3.5 (< 0.1)',
    claim: 'critical-temperature',
    values: rows.map((r) => r.scan.absM[at(3.5)]!),
    lo: -Infinity,
    hi: 0.1,
  });
  out.push({
    name: 'min ⟨|m|⟩ up to 2.1 (≥ 0.5)',
    claim: 'critical-temperature',
    values: rows.map((r) => Math.min(...r.scan.absM.slice(0, at(2.1) + 1))),
    lo: 0.5,
    hi: Infinity,
  });
  out.push({
    name: '⟨|m|⟩ @2.4 (< 0.5)',
    claim: 'critical-temperature',
    values: rows.map((r) => r.scan.absM[at(2.4)]!),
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
  const stats = claimStats(components(rows));
  // The four scan claims share one run: how often does any of them fail?
  const scan = stats.claims.filter((c) =>
    [
      'spontaneous-magnetisation',
      'onsager-energy',
      'critical-temperature',
      'critical-peaks',
    ].includes(c.claim),
  );
  const scanUnion = {
    normal: scan.reduce((a, c) => a + c.pNormal, 0),
    tail: scan.reduce((a, c) => a + c.pTail, 0),
  };
  const histogram = (pick: (r: Row) => number) => {
    const n: Record<string, number> = {};
    for (const r of rows) n[pick(r)] = (n[pick(r)] ?? 0) + 1;
    return n;
  };
  const argmax = (v: number[]) => TEMPS[v.indexOf(Math.max(...v))]!;
  const result = {
    seeds: rows.length,
    ...stats,
    scanUnion,
    halfway: histogram((r) => TEMPS.find((_, j) => r.scan.absM[j]! < 0.5)!),
    chiPeak: histogram((r) => argmax(r.scan.chi)),
    cPeak: histogram((r) => argmax(r.scan.C)),
  };
  if (json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  printStats(rows.length, stats);
  console.log(
    `\nscan claims together (union): ${scanUnion.normal.toExponential(1)} normal, ${scanUnion.tail.toExponential(1)} exp. tail`,
  );
  console.log('first scan temperature with ⟨|m|⟩ < 0.5:', result.halfway);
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
