/**
 * Claims (P2-D6). A claim is a test tagged `@claim:<engine>/<id>` in its name. `claim()` checks
 * a measured error against its tolerance and records both in the test's metadata, which
 * Vitest's JSON report keeps, so `buildVerification` can put them in `verification.json`.
 *
 *   it('conserves energy on an insulated plate @claim:heat-grid/energy @concept:conduction', (ctx) => {
 *     claim(ctx, { measured: Math.abs(o.balance) / U0, tolerance: 1e-13 });
 *   });
 *
 * A statistical claim fails by chance now and then, at a rate its test is designed for: a KS or
 * χ² test at α = 0.001, or a tolerance of 3.3 standard errors (P3-D9). It says so, and the rate
 * is recorded, so the random-seed runs can tell bad luck from a claim that does not hold:
 *
 *   claim(ctx, { measured: d, tolerance: dCritical, statistical: true });             // 1 in 1,000
 *   claim(ctx, { measured: d, tolerance: dCritical, statistical: { failureRate: 1e-4 } });
 */

import type { TestContext } from 'vitest';
import { seedMode } from '../seeds/seeds.js';

/** A statistical claim's designed failure rate unless it gives one: 1 in 1,000 runs (P3-D9). */
export const DEFAULT_FAILURE_RATE = 1e-3;

export interface ClaimMeasurement {
  /** The measured error (its absolute value is compared). */
  readonly measured: number;
  readonly tolerance: number;
  /** Seeds the measurement used, for a stochastic claim. */
  readonly seeds?: readonly number[];
  readonly note?: string;
  /**
   * A statistical claim: one designed to fail by chance in a given fraction of runs (P3-D9).
   * `true` means `DEFAULT_FAILURE_RATE`. Leave it out for a claim that should never fail.
   */
  readonly statistical?: true | { readonly failureRate: number };
}

export interface ClaimRecord extends Omit<ClaimMeasurement, 'statistical'> {
  readonly id: string;
  /** The designed failure rate of a statistical claim. */
  readonly failureRate?: number;
  /** The base seed, when the run derived its seeds from one (`SIMENGR_SEEDS=random`, P3-D7). */
  readonly seedBase?: number;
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
  const { statistical, ...measurement } = m;
  const failureRate =
    statistical === undefined
      ? undefined
      : statistical === true
        ? DEFAULT_FAILURE_RATE
        : statistical.failureRate;
  if (failureRate !== undefined && !(failureRate > 0 && failureRate < 1))
    throw new Error(`${ids[0]}: the designed failure rate ${failureRate} is not between 0 and 1`);
  const seeds = seedMode();
  (ctx.task.meta.claims ??= []).push({
    id: ids[0]!,
    ...measurement,
    ...(failureRate !== undefined && { failureRate }),
    ...(seeds.mode === 'random' && { seedBase: seeds.base }),
  });
  if (!(Math.abs(m.measured) <= m.tolerance))
    throw new Error(`${ids[0]}: measured ${m.measured}, beyond the tolerance ${m.tolerance}`);
}
