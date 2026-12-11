/**
 * Equation definitions (architecture §3.3).
 *
 * An equation is a *relation* among quantities, defined once and used everywhere: rendered
 * on the page, evaluated by calculators and simulation overlays, used to compute exercise
 * answers, and checked by auto-generated contract tests (testing/contracts.ts).
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { type Constant, getConstant } from '../constants/constants.js';
import { type Quantity, getQuantity } from '../quantities/quantities.js';
import { bracketRoot, brent } from '../numerics/roots.js';
import type { Rng } from '../numerics/rng.js';

export type Values = Readonly<Record<string, number>>;
export type Solver = (vars: Values, constants: Values) => number;

export interface SymbolSpec {
  /** Quantity id from the quantity registry. */
  readonly quantity: string;
  /** LaTeX for this symbol in this equation (defaults to the quantity's symbol). */
  readonly latex?: string;
  /** Role-specific name, e.g. "Temperature of the cold reservoir". */
  readonly name?: string;
  /** Whether the value may be negative (Q, W, ΔU …). Defaults to false. */
  readonly signed?: boolean;
}

export interface EquationExample {
  readonly given: Values;
  readonly expect: Values;
  /** Relative tolerance; default 1e-9. */
  readonly rtol?: number;
  readonly note?: string;
  /** Where the expected value comes from. */
  readonly source?: string;
}

export interface EquationSpec {
  readonly id: string;
  readonly name: string;
  readonly latex: string;
  readonly description?: string;
  /** Curriculum unit the equation is introduced in (docs/curriculum.md). */
  readonly unit: number;
  /** Local symbol name → quantity id (string shorthand) or a full spec. */
  readonly symbols: Readonly<Record<string, string | SymbolSpec>>;
  /** Constants the solvers use; injected so the dimensional test can rescale them. */
  readonly constants?: readonly string[];
  /** Closed-form solver for some or all symbols; the rest are solved numerically. */
  readonly solve: Readonly<Record<string, Solver>>;
  /** When the relation holds. */
  readonly validity: string;
  /** Equation ids this one is derived from. */
  readonly derivedFrom?: readonly string[];
  /** Worked examples: shown on the page and asserted by the contract tests. */
  readonly examples: readonly EquationExample[];
  /**
   * Optional sampler for physically sensible test inputs. It may return values for any
   * subset of symbols; the rest are drawn from each quantity's typical range.
   */
  readonly sample?: (rng: Rng) => Values;
  readonly references?: readonly string[];
}

export interface ResolvedSymbol extends Required<Omit<SymbolSpec, 'name'>> {
  readonly key: string;
  readonly name: string;
  readonly q: Quantity;
}

export interface Equation extends Omit<EquationSpec, 'symbols' | 'constants'> {
  readonly symbols: Readonly<Record<string, ResolvedSymbol>>;
  readonly symbolKeys: readonly string[];
  readonly constants: readonly Constant[];
  /** SI values of the constants, keyed by constant id. */
  readonly constantValues: Values;
  /** Solve for `target` given values (SI) for all other symbols. */
  solveFor(target: string, given: Values, constants?: Values): number;
  /** Whether `target` has a closed-form solver (otherwise it is solved numerically). */
  hasClosedForm(target: string): boolean;
}

export class EquationError extends Error {
  override name = 'EquationError';
}

/**
 * Build an equation from its spec, validating symbols, constants, solvers and examples.
 * Pure: it does not register anything. The registry (registry.ts) lists equations explicitly.
 */
export function defineEquation(spec: EquationSpec): Equation {
  const symbols: Record<string, ResolvedSymbol> = {};
  for (const [key, raw] of Object.entries(spec.symbols)) {
    const s: SymbolSpec = typeof raw === 'string' ? { quantity: raw } : raw;
    const q = getQuantity(s.quantity);
    if (!q)
      throw new EquationError(`${spec.id}: symbol "${key}" uses unknown quantity "${s.quantity}"`);
    symbols[key] = Object.freeze({
      key,
      quantity: s.quantity,
      latex: s.latex ?? q.symbol,
      name: s.name ?? q.name,
      signed: s.signed ?? false,
      q,
    });
  }
  const symbolKeys = Object.keys(symbols);

  const constants = (spec.constants ?? []).map((id) => {
    const c = getConstant(id);
    if (!c) throw new EquationError(`${spec.id}: unknown constant "${id}"`);
    return c;
  });
  const constantValues = Object.freeze(Object.fromEntries(constants.map((c) => [c.id, c.value])));

  const solverKeys = Object.keys(spec.solve);
  if (solverKeys.length === 0) throw new EquationError(`${spec.id}: needs at least one solver`);
  for (const k of solverKeys) {
    if (!symbols[k]) throw new EquationError(`${spec.id}: solver for unknown symbol "${k}"`);
  }
  if (spec.examples.length === 0)
    throw new EquationError(`${spec.id}: needs at least one worked example`);
  for (const ex of spec.examples) {
    for (const k of [...Object.keys(ex.given), ...Object.keys(ex.expect)]) {
      if (!symbols[k]) throw new EquationError(`${spec.id}: example uses unknown symbol "${k}"`);
    }
  }

  function hasClosedForm(target: string): boolean {
    return target in spec.solve;
  }

  function solveFor(target: string, given: Values, consts: Values = constantValues): number {
    const sym = symbols[target];
    if (!sym) throw new EquationError(`${spec.id}: unknown symbol "${target}"`);
    for (const k of symbolKeys) {
      if (k !== target && !(k in given))
        throw new EquationError(`${spec.id}: missing value for "${k}"`);
    }
    const direct = spec.solve[target];
    if (direct) return direct(given, consts);

    // Numerical fallback: invert any closed-form solver whose inputs include the target.
    const via = solverKeys[0]!;
    const goal = given[via]!;
    const residual = (x: number) => spec.solve[via]!({ ...given, [target]: x }, consts) - goal;
    const [lo, hi] = bracketRoot(residual, Math.sqrt(sym.q.typical[0] * sym.q.typical[1]), {
      positive: !sym.signed && sym.q.typical[0] > 0,
    });
    const { root, converged } = brent(residual, lo, hi, {
      tol: 1e-14 * Math.max(Math.abs(lo), Math.abs(hi)),
    });
    if (!converged)
      throw new EquationError(`${spec.id}: numerical solve for "${target}" did not converge`);
    return root;
  }

  const eq: Equation = Object.freeze({
    ...spec,
    symbols: Object.freeze(symbols),
    symbolKeys: Object.freeze(symbolKeys),
    constants: Object.freeze(constants),
    constantValues,
    solveFor,
    hasClosedForm,
  });
  return eq;
}
