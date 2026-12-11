/**
 * LaTeX ↔ code agreement (architecture §8.1, check 4): the equation shown on the page is the
 * equation the code solves. Each equation's LaTeX is parsed by an independent evaluator
 * (CortexJS Compute Engine) and both sides are evaluated at random consistent assignments
 * produced by the TypeScript solvers.
 *
 * Registered symbols are swapped for opaque placeholders before parsing, so notation such as
 * \gamma (otherwise Euler's constant), N (a built-in function) or \Delta U (otherwise Δ × U)
 * means exactly what the registry says it means.
 */

import { describe, expect, it } from 'vitest';
import { ComputeEngine } from '@cortex-js/compute-engine';
import { allEquations } from './registry.js';
import { type Equation, defineEquation } from '@simengr/kernel';
import { rewriteSymbols } from './latex.js';
import { sampleConsistent } from '@simengr/verify';
import { createRng } from '@simengr/kernel';

const ce = new ComputeEngine();

/** Swap every symbol for an opaque placeholder z_{i}; return the LaTeX and key → name map. */
function substituteSymbols(eq: Equation): { latex: string; names: Map<string, string> } {
  const names = new Map<string, string>();
  const latex = rewriteSymbols(eq, (ref, i) => {
    names.set(ref.key, `z_${i}`);
    return `z_{${i}}`;
  });
  return { latex, names };
}

function latexAgrees(eq: Equation): void {
  const { latex, names } = substituteSymbols(eq);
  const expr = ce.parse(latex);
  const json = expr.json as unknown as unknown[];
  expect(Array.isArray(json) && json[0] === 'Equal', `parsed as ${JSON.stringify(json)}`).toBe(
    true,
  );
  const known = new Set(names.values());
  const rng = createRng(7);
  for (let trial = 0; trial < 10; trial++) {
    const vals = sampleConsistent(eq, rng);
    const subs: Record<string, number> = {};
    for (const [key, name] of names) {
      subs[name] = key.startsWith('const:') ? eq.constantValues[key.slice(6)]! : vals[key]!;
    }
    const side = (k: 1 | 2) => {
      const e = ce.box(json[k] as never);
      for (const u of e.unknowns)
        expect(known.has(u), `unexpected symbol ${u} in ${latex}`).toBe(true);
      return Number(e.subs(subs).N().re);
    };
    const lhs = side(1);
    const rhs = side(2);
    const scale = Math.max(Math.abs(lhs), Math.abs(rhs)) || 1;
    expect(Math.abs(lhs - rhs) / scale, `${eq.latex}: ${lhs} vs ${rhs}`).toBeLessThan(1e-9);
  }
}

describe('LaTeX ↔ code agreement', () => {
  for (const eq of allEquations()) {
    it(`@eq:${eq.id} the displayed LaTeX evaluates to the same relation as the solvers`, () => {
      latexAgrees(eq);
    });
  }

  it('catches LaTeX that disagrees with the code', () => {
    const good = allEquations().find((e) => e.id === 'ideal-gas-law')!;
    const wrongPower = defineEquation({ ...specOf(good), latex: 'PV = nRT^2' });
    const wrongFraction = defineEquation({ ...specOf(good), latex: 'PV = \\tfrac{1}{2} nRT' });
    expect(() => latexAgrees(wrongPower)).toThrow();
    expect(() => latexAgrees(wrongFraction)).toThrow();
  });
});

/** Rebuild a spec from a registered equation (for throwaway variants in tests). */
function specOf(eq: Equation) {
  return {
    ...eq,
    symbols: Object.fromEntries(
      Object.values(eq.symbols).map((s) => [
        s.key,
        { quantity: s.quantity, latex: s.latex, signed: s.signed },
      ]),
    ),
    constants: eq.constants.map((c) => c.id),
  };
}

describe('rewriteSymbols', () => {
  it('matches the longest symbol first and never re-matches inside a replacement', () => {
    const eq = allEquations().find((e) => e.id === 'kinetic-pressure')!;
    const out = rewriteSymbols(eq, (ref) => `[${ref.key}]`);
    expect(out.replace(/\s+/g, '')).toBe('[P][V]=\\tfrac{1}{3}[N][m][v2]');
  });
});
