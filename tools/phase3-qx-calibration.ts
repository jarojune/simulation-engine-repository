/**
 * Phase 3: the calibration basis of Quanta Exchange's statistical claims (physics review of
 * Monte Carlo, point 2, extended by the owner to Quanta Exchange on 2026-12-14).
 *
 * Repeats every comparison the five statistical claims make, at many seeds, as
 * `phase3-mc-calibration.ts` does for Monte Carlo. The runs mirror
 * `engines/quanta-exchange/src/quanta-exchange.test.ts`: the same sizes, step counts and
 * samples.
 *
 *   tsx tools/phase3-qx-calibration.ts run --from 1 --to 250 --out <file.jsonl>
 *   tsx tools/phase3-qx-calibration.ts analyse <file.jsonl>…  [--json]
 *
 * Seed i uses createRng(0x9e000000 + offset + i), with a different offset for each test, and
 * the Ehrenfest mean's 400 runs offset + 400 i + r, so no two runs share a generator.
 *
 * second-law also asserts that ln Ω rises from block to block while its deficit is above 20.
 * The deficit is usually below 20 by the first check (2000 hop attempts), so the assertion
 * seldom applies; the analysis counts the runs in which it did.
 */

import { appendFileSync, readFileSync } from 'node:fs';
import { createRng, chiSquaredTest, defaultParams } from '../packages/kernel/src/index.js';
import { lnMultiplicity, sharedQuanta } from '../packages/equations/src/models/einstein-solid.js';
import {
  boltzmannQuanta,
  reservoirBoltzmannFactor,
} from '../packages/equations/src/models/stat-mech.js';
import {
  QUANTA_MODES,
  type QuantaExchangeParams,
  quantaExchange as qx,
} from '../engines/quanta-exchange/src/quanta-exchange.js';
import { type Comparison, claimStats, mean, printStats, sd } from './calibration-stats.js';

const BASE = 0x9e000000;
const RISE = 'smallest rise in ln Ω while deficit > 20';
/** Stored when the rise check never applied in a run. */
const NOT_APPLIED = 1e9;
const rngAt = (offset: number, i: number) => createRng((BASE + offset + i) >>> 0);

function params(over: Partial<QuantaExchangeParams>): QuantaExchangeParams {
  return { ...defaultParams(qx.params), ...over } as QuantaExchangeParams;
}

const lnBinom = (n: number, k: number) => lnMultiplicity(k + 1, n - k);

interface Row {
  i: number;
  /** Values the assertions bound, keyed by comparison. */
  v: Record<string, number>;
  /** χ² p-values of reservoir-boltzmann, keyed by N_A and reference. */
  p: Record<string, number>;
}

function one(i: number): Row {
  const v: Record<string, number> = {};
  const pv: Record<string, number> = {};

  // equal-likelihood: N_A = 3, N_B = 4, q = 6, 200 000 samples 5 steps apart.
  {
    const p = params({ NA: 3, NB: 4, q: 6, startA: 1 });
    const rng = rngAt(0, i);
    const s = qx.init(p, rng);
    const exact = sharedQuanta(3, 4, 6).probability;
    const counts = new Array<number>(7).fill(0);
    qx.step(s, p, 2000, rng);
    const samples = 200_000;
    for (let k = 0; k < samples; k++) {
      qx.step(s, p, 5, rng);
      counts[qx.observe(s, p).qA]!++;
    }
    for (let k = 0; k <= 6; k++) {
      const sigma = Math.sqrt((exact[k]! * (1 - exact[k]!)) / samples);
      v[`P(q_A = ${k}) error / tolerance`] =
        (counts[k]! / samples - exact[k]!) / (10 * sigma + 1e-4);
    }
  }

  // second-law: N_A = N_B = 200, q = 400, from all in A.
  {
    const p = params({ NA: 200, NB: 200, q: 400, startA: 1 });
    const rng = rngAt(1_000_000, i);
    const s = qx.init(p, rng);
    let last = qx.observe(s, p).lnOmega;
    let smallestRise = Infinity;
    for (let b = 0; b < 10; b++) {
      qx.step(s, p, 2000, rng);
      const o = qx.observe(s, p);
      if (o.lnOmegaDeficit > 20) smallestRise = Math.min(smallestRise, o.lnOmega - last);
      last = o.lnOmega;
    }
    let worst = 0;
    for (let b = 0; b < 200; b++) {
      qx.step(s, p, 500, rng);
      worst = Math.max(worst, qx.observe(s, p).lnOmegaDeficit);
    }
    v['largest ln Ω deficit, 200 checks'] = worst;
    // Infinity when the deficit fell below 20 within the first block: nothing to check.
    v[RISE] = Number.isFinite(smallestRise) ? smallestRise : NOT_APPLIED;
  }

  // ehrenfest-mean: N = 50, 400 runs of 120 steps from all on the left.
  {
    const N = 50,
      runs = 400,
      T = 120;
    const mean = new Array<number>(T + 1).fill(0);
    for (let r = 0; r < runs; r++) {
      const p = params({ mode: QUANTA_MODES.urn, balls: N, startL: 1 });
      const rng = rngAt(2_000_000, 400 * i + r);
      const s = qx.init(p, rng);
      for (let t = 1; t <= T; t++) {
        qx.step(s, p, 1, rng);
        mean[t]! += s.NL / runs;
      }
    }
    for (const t of [10, 40, 120])
      v[`mean N_L at t = ${t}, error`] = mean[t]! - (N / 2 + (N / 2) * Math.pow(1 - 2 / N, t));
  }

  // ehrenfest-binomial: N = 10, 100 000 samples 3 steps apart.
  {
    const N = 10;
    const p = params({ mode: QUANTA_MODES.urn, balls: N, startL: 1 });
    const rng = rngAt(3_000_000 + 400_000_000, i);
    const s = qx.init(p, rng);
    qx.step(s, p, 1000, rng);
    const counts = new Array<number>(N + 1).fill(0);
    const samples = 100_000;
    for (let k = 0; k < samples; k++) {
      qx.step(s, p, 3, rng);
      counts[s.NL]!++;
    }
    for (let k = 0; k <= N; k++)
      v[`P(N_L = ${k}), error`] = counts[k]! / samples - Math.exp(lnBinom(N, k)) / 2 ** N;
  }

  // reservoir-boltzmann: N_A = 1 and 3, N_B = 1000, q = 1000, 2000 samples 30 M apart.
  for (const NA of [1, 3]) {
    const p = params({ NA, NB: 1000, q: 1000, startA: 0 });
    const rng = rngAt(5_000_000 + 400_000_000 + NA * 1_000_000, i);
    const s = qx.init(p, rng);
    const M = p.NA + p.NB;
    qx.step(s, p, 20 * M, rng);
    const samples = 2000;
    const counts = new Array<number>(p.q + 1).fill(0);
    for (let k = 0; k < samples; k++) {
      qx.step(s, p, 30 * M, rng);
      counts[s.qA]!++;
    }
    const x = reservoirBoltzmannFactor(M, p.q);
    pv[`N_A = ${NA}, Boltzmann`] = chiSquaredTest(counts, boltzmannQuanta(NA, x, p.q)).pValue;
    pv[`N_A = ${NA}, exact`] = chiSquaredTest(
      counts,
      sharedQuanta(NA, p.NB, p.q).probability,
    ).pValue;
  }
  return { i, v, p: pv };
}

function comparisons(rows: Row[]): Comparison[] {
  const out: Comparison[] = [];
  for (const k of Object.keys(rows[0]!.v)) {
    const values = rows.map((r) => r.v[k]!);
    // The rise check applies only in some runs; it is reported on its own.
    if (k === RISE) continue;
    const [claim, lo, hi] = k.startsWith('P(q_A')
      ? ['equal-likelihood', -1, 1]
      : k.startsWith('largest ln')
        ? ['second-law', -Infinity, 15]
        : k.startsWith('mean N_L')
          ? ['ehrenfest-mean', -0.9, 0.9]
          : ['ehrenfest-binomial', -0.01, 0.01];
    out.push({ claim, name: k, values, lo, hi });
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
  const stats = claimStats(comparisons(rows));
  // reservoir-boltzmann: a calibrated χ² test has p uniform on (0, 1), so it fails at α.
  // Count small p-values against that, and how often the two references fail together.
  const n = rows.length;
  const reservoir = [1, 3].map((NA) => {
    const b = rows.map((r) => r.p[`N_A = ${NA}, Boltzmann`]!);
    const e = rows.map((r) => r.p[`N_A = ${NA}, exact`]!);
    const below = (x: number[], a: number) => x.filter((p) => p < a).length;
    const either = (a: number) => rows.filter((_, j) => Math.min(b[j]!, e[j]!) < a).length;
    const both = (a: number) => rows.filter((_, j) => Math.max(b[j]!, e[j]!) < a).length;
    // KS distance of each list from uniform.
    const ks = (x: number[]) =>
      [...x]
        .sort((u, w) => u - w)
        .reduce((d, p, j) => Math.max(d, Math.abs(p - j / n), Math.abs(p - (j + 1) / n)), 0);
    return {
      NA,
      boltzmann: {
        below01: below(b, 0.1),
        below001: below(b, 0.01),
        below0001: below(b, 1e-3),
        min: Math.min(...b),
        ks: ks(b),
      },
      exact: {
        below01: below(e, 0.1),
        below001: below(e, 0.01),
        below0001: below(e, 1e-3),
        min: Math.min(...e),
        ks: ks(e),
      },
      either: { below01: either(0.1), below001: either(0.01), below0001: either(1e-3) },
      both: { below01: both(0.1), below001: both(0.01) },
    };
  });
  if (json) {
    console.log(JSON.stringify({ seeds: n, ...stats, reservoir }, null, 2));
    return;
  }
  printStats(n, stats);
  const rises = rows.map((r) => r.v[RISE]!).filter((x) => x !== NOT_APPLIED);
  console.log(
    `\nsecond-law's rise check (ln Ω must rise from block to block while its deficit is above 20) applied in ${rises.length} of ${n} runs` +
      (rises.length
        ? `; smallest rise ${Math.min(...rises).toFixed(1)}, mean ${mean(rises).toFixed(1)}, sd ${rises.length > 1 ? sd(rises).toFixed(1) : '—'}`
        : ''),
  );
  console.log(
    `\nreservoir-boltzmann (χ², α = 0.001): counts of p below 0.1, 0.01, 0.001 (uniform: ${n / 10}, ${n / 100}, ${n / 1000}); KS distance from uniform (5 % critical value ${(1.36 / Math.sqrt(n)).toFixed(3)})`,
  );
  for (const r of reservoir) {
    for (const [k, x] of [
      ['Boltzmann', r.boltzmann],
      ['exact', r.exact],
    ] as const)
      console.log(
        `N_A = ${r.NA}, ${k}: ${x.below01}, ${x.below001}, ${x.below0001}; min p ${x.min.toExponential(1)}; KS ${x.ks.toFixed(3)}`,
      );
    console.log(
      `N_A = ${r.NA}, either test: ${r.either.below01}, ${r.either.below001}, ${r.either.below0001}; both: ${r.both.below01}, ${r.both.below001}`,
    );
  }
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
  for (let i = from; i <= to; i++) appendFileSync(out, JSON.stringify(one(i)) + '\n');
} else if (cmd === 'analyse') {
  analyse(
    rest.filter((a) => !a.startsWith('--')),
    rest.includes('--json'),
  );
} else {
  console.error(
    'usage: phase3-qx-calibration.ts run --from a --to b --out f | analyse f… [--json]',
  );
  process.exit(2);
}
