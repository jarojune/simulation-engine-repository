/**
 * Equation contract checks (architecture §8.1), generated for every registry entry.
 *
 * These functions are framework-agnostic: they return lists of failures. The Vitest suite in
 * equations/contracts.test.ts runs them for every registered equation, so adding an equation
 * automatically adds its tests.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { BASE_UNITS, dimensionScale, exact } from '@simengr/kernel';
import type { Equation, Values } from '@simengr/kernel';
import type { Rng } from '@simengr/kernel';

/** Log-uniform (or uniform, if the range includes 0 or negatives) draw from [lo, hi]. */
export function drawFromRange(rng: Rng, lo: number, hi: number): number {
  if (lo > 0) return exact.exp(rng.uniform(exact.log(lo), exact.log(hi)));
  return rng.uniform(lo, hi);
}

/**
 * Draw a physically consistent assignment of every symbol: sample all symbols but one from
 * the equation's sampler or the quantities' typical ranges, then solve for the remaining
 * "primary" symbol (the first one with a closed-form solver).
 */
export function sampleConsistent(eq: Equation, rng: Rng, maxTries = 50): Record<string, number> {
  const primary = Object.keys(eq.solve)[0]!;
  for (let attempt = 0; attempt < maxTries; attempt++) {
    const custom = eq.sample?.(rng) ?? {};
    const vals: Record<string, number> = {};
    for (const k of eq.symbolKeys) {
      if (k === primary) continue;
      if (k in custom) {
        vals[k] = custom[k]!;
        continue;
      }
      const s = eq.symbols[k]!;
      const x = drawFromRange(rng, s.q.typical[0], s.q.typical[1]);
      vals[k] = s.signed && rng.next() < 0.5 ? -x : x;
    }
    const p = eq.solveFor(primary, vals);
    if (Number.isFinite(p) && (eq.symbols[primary]!.signed || p > 0)) {
      vals[primary] = p;
      return vals;
    }
  }
  throw new Error(`${eq.id}: could not sample a consistent assignment`);
}

function without(vals: Values, key: string): Values {
  const out: Record<string, number> = { ...vals };
  delete out[key];
  return out;
}

function relErr(actual: number, expected: number, scale = Math.abs(expected)): number {
  return Math.abs(actual - expected) / (scale || 1);
}

export interface ContractFailure {
  readonly check: 'example' | 'round-trip' | 'dimensions';
  readonly message: string;
}

/** Every worked example reproduces its expected values. */
export function checkExamples(eq: Equation): ContractFailure[] {
  const failures: ContractFailure[] = [];
  for (const [i, ex] of eq.examples.entries()) {
    for (const [key, expected] of Object.entries(ex.expect)) {
      const given = { ...ex.expect, ...ex.given };
      const actual = eq.solveFor(key, without(given, key));
      const err = relErr(actual, expected);
      const tol = ex.rtol ?? 1e-9;
      if (!(err <= tol)) {
        failures.push({
          check: 'example',
          message: `example ${i + 1}: ${key} = ${actual}, expected ${expected} (rel. error ${err.toExponential(2)} > ${tol})`,
        });
      }
    }
  }
  return failures;
}

/**
 * Round trip: for a consistent assignment, solving for each symbol from all the others
 * returns its value. Errors are measured relative to the largest value of the same dimension,
 * so cancellation in sums such as ΔU = Q + W is not mistaken for a bug.
 */
export function checkRoundTrip(eq: Equation, rng: Rng, trials = 25): ContractFailure[] {
  const failures: ContractFailure[] = [];
  for (let t = 0; t < trials; t++) {
    const vals = sampleConsistent(eq, rng);
    for (const key of eq.symbolKeys) {
      const actual = eq.solveFor(key, without(vals, key));
      const expected = vals[key]!;
      const sameDim = eq.symbolKeys
        .filter((k) =>
          eq.symbols[k]!.q.dimension.every((e, i) => e === eq.symbols[key]!.q.dimension[i]),
        )
        .map((k) => Math.abs(vals[k]!));
      const err = relErr(actual, expected, Math.max(...sameDim));
      const tol = eq.hasClosedForm(key) ? 1e-9 : 1e-7;
      if (!(err <= tol)) {
        failures.push({
          check: 'round-trip',
          message: `${key}: got ${actual}, expected ${expected} from ${JSON.stringify(without(vals, key))} (rel. error ${err.toExponential(2)})`,
        });
      }
    }
  }
  return failures;
}

/**
 * Dimensional covariance: rescale every SI base unit by a random factor. Each input and
 * constant rescales by its dimension; every closed-form solver's output must then rescale by
 * the dimension of the symbol it solves for. A dimensionally inconsistent formula fails.
 */
export function checkDimensions(eq: Equation, rng: Rng, trials = 25): ContractFailure[] {
  const failures: ContractFailure[] = [];
  for (let t = 0; t < trials; t++) {
    const vals = sampleConsistent(eq, rng);
    const scales = BASE_UNITS.map(() => exact.exp(rng.uniform(exact.log(1e-2), exact.log(1e2))));
    const scaled: Record<string, number> = {};
    for (const k of eq.symbolKeys)
      scaled[k] = vals[k]! * dimensionScale(eq.symbols[k]!.q.dimension, scales);
    const scaledConsts: Record<string, number> = {};
    for (const c of eq.constants)
      scaledConsts[c.id] = c.value * dimensionScale(c.dimension, scales);

    for (const key of Object.keys(eq.solve)) {
      const out = eq.solveFor(key, without(vals, key));
      const outScaled = eq.solveFor(key, without(scaled, key), scaledConsts);
      const expected = out * dimensionScale(eq.symbols[key]!.q.dimension, scales);
      const err = relErr(outScaled, expected);
      if (!(err <= 1e-9)) {
        failures.push({
          check: 'dimensions',
          message: `solver for ${key} is not dimensionally consistent: under unit rescaling got ${outScaled}, expected ${expected} (rel. error ${err.toExponential(2)})`,
        });
      }
    }
  }
  return failures;
}

export function checkEquationContracts(eq: Equation, rng: Rng): ContractFailure[] {
  return [...checkExamples(eq), ...checkRoundTrip(eq, rng), ...checkDimensions(eq, rng)];
}
