/**
 * Claims (P2-D6). A claim is a test tagged `@claim:<engine>/<id>` in its name. `claim()` checks
 * a measured error against its tolerance and records both in the test's metadata, which
 * Vitest's JSON report keeps, so `buildVerification` can put them in `verification.json`.
 *
 *   it('conserves energy on an insulated plate @claim:heat-grid/energy @concept:conduction', (ctx) => {
 *     claim(ctx, { measured: Math.abs(o.balance) / U0, tolerance: 1e-13 });
 *   });
 */

import type { TestContext } from 'vitest';

export interface ClaimMeasurement {
  /** The measured error (its absolute value is compared). */
  readonly measured: number;
  readonly tolerance: number;
  /** Seeds the measurement used, for a stochastic claim. */
  readonly seeds?: readonly number[];
  readonly note?: string;
}

export interface ClaimRecord extends ClaimMeasurement {
  readonly id: string;
}

declare module 'vitest' {
  interface TaskMeta {
    /** Measurements recorded by `claim()` (@simengr/verify). */
    claims?: ClaimRecord[];
  }
}

/** `@claim:<engine>/<id>` in a test name. */
export const CLAIM_TAG = /@claim:([a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*)/g;

/** Check a measurement against its tolerance and record it. Throws, failing the test, if it is out. */
export function claim(ctx: Pick<TestContext, 'task'>, m: ClaimMeasurement): void {
  const ids = [...ctx.task.name.matchAll(CLAIM_TAG)].map((x) => x[1]!);
  if (ids.length !== 1)
    throw new Error(
      `claim() needs exactly one @claim:<engine>/<id> tag in the test name; "${ctx.task.name}" has ${ids.length}`,
    );
  if (!Number.isFinite(m.measured))
    throw new Error(`${ids[0]}: the measured error is ${m.measured}`);
  if (!(m.tolerance > 0))
    throw new Error(`${ids[0]}: the tolerance ${m.tolerance} is not positive`);
  (ctx.task.meta.claims ??= []).push({ id: ids[0]!, ...m });
  if (!(Math.abs(m.measured) <= m.tolerance))
    throw new Error(`${ids[0]}: measured ${m.measured}, beyond the tolerance ${m.tolerance}`);
}
