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
import { allEquations } from './registry';
import { type Equation, defineEquation } from './define';
import { sampleConsistent } from '../testing/contracts';
import { createRng } from '../numerics/rng';

const ce = new ComputeEngine();

/** LaTeX tokens: control words (\frac), control symbols (\,), or single characters. */
function tokenize(latex: string): string[] {
  return latex.match(/\\[A-Za-z]+|\\.|\S/g) ?? [];
}

/** Replace each symbol's token sequence (longest first) with a placeholder z_{i}. */
function substituteSymbols(eq: Equation): { latex: string; names: Map<string, string> } {
  const entries: [key: string, latex: string][] = [
    ...Object.values(eq.symbols).map((s) => [s.key, s.latex] as [string, string]),
    ...eq.constants.map((c) => [`const:${c.id}`, c.symbol] as [string, string]),
  ];
  entries.sort((a, b) => tokenize(b[1]).length - tokenize(a[1]).length);
  let tokens = tokenize(eq.latex);
  const names = new Map<string, string>();
  entries.forEach(([key, latex], i) => {
    const pattern = tokenize(latex);
    const placeholder = `z_{${i}}`;
    const out: string[] = [];
    for (let t = 0; t < tokens.length;) {
      if (pattern.every((p, k) => tokens[t + k] === p)) {
        out.push(placeholder);
        t += pattern.length;
      } else {
        out.push(tokens[t]!);
        t++;
      }
    }
    tokens = out;
    names.set(key, `z_${i}`);
  });
  return { latex: tokens.join(' '), names };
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
