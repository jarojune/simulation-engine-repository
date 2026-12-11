/**
 * `verification.json` (P2-D6): what was verified for one engine version, built from the Vitest
 * JSON report. It ships in the engine's package next to the report, so a host can check at
 * runtime which claims hold for the version it loaded.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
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
}

export interface CheckResult {
  readonly check: string;
  readonly status: string;
}

export interface Verification {
  readonly schema: 1;
  readonly engine: string;
  readonly version: string;
  readonly commit: string;
  readonly generated: string;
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

export interface VerificationMeta {
  readonly engine: string;
  readonly version: string;
  readonly commit: string;
  /** ISO timestamp. Default: now. */
  readonly generated?: string;
  /** Test files are listed relative to this folder. Default: the working directory. */
  readonly root?: string;
}

export function buildVerification(report: VitestJsonReport, meta: VerificationMeta): Verification {
  const root = meta.root ?? process.cwd();
  const conformance: CheckResult[] = [];
  const claims: ClaimResult[] = [];
  for (const file of report.testResults) {
    for (const t of file.assertionResults) {
      if (t.ancestorTitles[0] === suiteName(meta.engine))
        conformance.push({ check: t.title, status: t.status });
      for (const [, id] of t.title.matchAll(CLAIM_TAG)) {
        if (!id!.startsWith(`${meta.engine}/`)) continue;
        const recorded = (t.meta?.claims ?? []).filter((c) => c.id === id);
        const worst = recorded.reduce<ClaimRecord | undefined>(
          (w, c) =>
            !w || Math.abs(c.measured) / c.tolerance > Math.abs(w.measured) / w.tolerance ? c : w,
          undefined,
        );
        claims.push({
          id: id!,
          test: t.fullName,
          file: relative(root, file.name),
          status: t.status,
          ...(worst && {
            measured: worst.measured,
            tolerance: worst.tolerance,
            ...(worst.seeds && { seeds: worst.seeds }),
          }),
        });
      }
    }
  }
  claims.sort((a, b) => a.id.localeCompare(b.id) || a.test.localeCompare(b.test));
  return {
    schema: 1,
    engine: meta.engine,
    version: meta.version,
    commit: meta.commit,
    generated: meta.generated ?? new Date().toISOString(),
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
