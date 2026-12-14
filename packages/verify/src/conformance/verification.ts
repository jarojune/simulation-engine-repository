/**
 * `verification.json` (P2-D6): what was verified for one engine version, built from the Vitest
 * JSON report. It ships in the engine's package next to the report, so a host can check at
 * runtime which claims hold for the version it loaded.
 *
 * Schema 2 (phase 3) adds how the run chose its seeds and each statistical claim's designed
 * failure rate (P3-D7, P3-D9). Schema 1 files, from earlier versions, lack both.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { posix, relative, sep } from 'node:path';
import type { SeedMode } from '../seeds/seeds.js';
import { CLAIM_TAG, type ClaimRecord } from './claim.js';
import { suiteName } from './names.js';

/** The parts of Vitest's JSON report this reads. */
export interface VitestJsonReport {
  readonly testResults: readonly {
    readonly name: string;
    readonly assertionResults: readonly {
      readonly title: string;
      readonly fullName: string;
      readonly ancestorTitles: readonly string[];
      readonly status: string;
      readonly meta?: { readonly claims?: readonly ClaimRecord[] };
    }[];
  }[];
}

export interface ClaimResult {
  readonly id: string;
  readonly test: string;
  readonly file: string;
  readonly status: string;
  /** The worst measurement `claim()` recorded (largest error relative to tolerance), if any. */
  readonly measured?: number;
  readonly tolerance?: number;
  readonly seeds?: readonly number[];
  /** The designed failure rate, for a statistical claim (P3-D9). */
  readonly failureRate?: number;
}

export interface CheckResult {
  readonly check: string;
  readonly status: string;
}

export interface Verification {
  readonly schema: 2;
  readonly engine: string;
  readonly version: string;
  readonly commit: string;
  readonly generated: string;
  /** Each test's own seeds, or seeds derived from a base (P3-D7). */
  readonly seeds: SeedMode;
  readonly conformance: readonly CheckResult[];
  readonly claims: readonly ClaimResult[];
  readonly summary: {
    readonly claims: number;
    readonly claimsPassed: number;
    readonly checks: number;
    readonly checksPassed: number;
    /** Checks that do not apply to this engine, e.g. inputs for an engine that declares none. */
    readonly checksSkipped: number;
  };
}

/** A schema 1 file, as phase 2 versions shipped it. */
export type VerificationV1 = Omit<Verification, 'schema' | 'seeds'> & { readonly schema: 1 };

/** What a reader of `verification.json` may find. */
export type AnyVerification = Verification | VerificationV1;

export interface VerificationMeta {
  readonly engine: string;
  readonly version: string;
  readonly commit: string;
  /** ISO timestamp. Default: now. */
  readonly generated?: string;
  /** Test files are listed relative to this folder. Default: the working directory. */
  readonly root?: string;
  /** How the run chose its seeds. Default: the base the claims recorded, if any, else fixed. */
  readonly seeds?: SeedMode;
}

export function buildVerification(report: VitestJsonReport, meta: VerificationMeta): Verification {
  const root = meta.root ?? process.cwd();
  const conformance: CheckResult[] = [];
  const claims: ClaimResult[] = [];
  const bases = new Set<number>();
  for (const file of report.testResults) {
    for (const t of file.assertionResults) {
      if (t.ancestorTitles[0] === suiteName(meta.engine))
        conformance.push({ check: t.title, status: t.status });
      for (const [, id] of t.title.matchAll(CLAIM_TAG)) {
        if (!id!.startsWith(`${meta.engine}/`)) continue;
        const recorded = (t.meta?.claims ?? []).filter((c) => c.id === id);
        for (const c of recorded) if (c.seedBase !== undefined) bases.add(c.seedBase);
        const failureRate = recorded.find((c) => c.failureRate !== undefined)?.failureRate;
        const worst = recorded.reduce<ClaimRecord | undefined>(
          (w, c) =>
            !w || Math.abs(c.measured) / c.tolerance > Math.abs(w.measured) / w.tolerance ? c : w,
          undefined,
        );
        claims.push({
          id: id!,
          test: t.fullName,
          file: relative(root, file.name).split(sep).join(posix.sep),
          status: t.status,
          ...(worst && {
            measured: worst.measured,
            tolerance: worst.tolerance,
            ...(worst.seeds && { seeds: worst.seeds }),
          }),
          ...(failureRate !== undefined && { failureRate }),
        });
      }
    }
  }
  claims.sort((a, b) => a.id.localeCompare(b.id) || a.test.localeCompare(b.test));
  if (bases.size > 1)
    throw new Error(
      `the claims recorded different base seeds (${[...bases].join(', ')}): one run has one base`,
    );
  const [base] = bases;
  return {
    schema: 2,
    engine: meta.engine,
    version: meta.version,
    commit: meta.commit,
    generated: meta.generated ?? new Date().toISOString(),
    seeds: meta.seeds ?? (base === undefined ? { mode: 'fixed' } : { mode: 'random', base }),
    conformance,
    claims,
    summary: {
      claims: claims.length,
      claimsPassed: claims.filter((c) => c.status === 'passed').length,
      checks: conformance.length,
      checksPassed: conformance.filter((c) => c.status === 'passed').length,
      checksSkipped: conformance.filter((c) => c.status === 'skipped').length,
    },
  };
}

/** Read a Vitest JSON report and write `verification.json` from it. */
export function writeVerification(
  reportPath: string,
  outPath: string,
  meta: VerificationMeta,
): Verification {
  const report = JSON.parse(readFileSync(reportPath, 'utf8')) as VitestJsonReport;
  const v = buildVerification(report, meta);
  writeFileSync(outPath, JSON.stringify(v, null, 2) + '\n');
  return v;
}
