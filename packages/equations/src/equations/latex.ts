/**
 * Token-level rewriting of an equation's LaTeX, symbol by symbol. Used to annotate symbols
 * for interactive display (tooltips, live values) and, in tests, to hand an independent
 * evaluator unambiguous placeholders (latex.test.ts).
 */

import type { Equation } from '@simengr/kernel';

/**
 * LaTeX tokens: control words (\frac), control symbols (\,), numbers (3.7, so that the spaces
 * `rewriteSymbols` joins tokens with cannot split a decimal), or single characters.
 */
export function tokenizeLatex(latex: string): string[] {
  return latex.match(/\\[A-Za-z]+|\\.|\d+(?:\.\d+)?|\S/g) ?? [];
}

export interface LatexSymbolRef {
  /** Symbol key, or `const:<id>` for a constant. */
  readonly key: string;
  readonly latex: string;
  readonly kind: 'symbol' | 'constant';
}

/** Every symbol and constant of an equation, longest LaTeX first (so ⟨v²⟩ wins over v). */
export function latexSymbols(eq: Equation): LatexSymbolRef[] {
  const refs: LatexSymbolRef[] = [
    ...Object.values(eq.symbols).map((s) => ({
      key: s.key,
      latex: s.latex,
      kind: 'symbol' as const,
    })),
    ...eq.constants.map((c) => ({
      key: `const:${c.id}`,
      latex: c.symbol,
      kind: 'constant' as const,
    })),
  ];
  return refs.sort((a, b) => tokenizeLatex(b.latex).length - tokenizeLatex(a.latex).length);
}

/**
 * Replace each occurrence of each symbol's token sequence with `replace(ref, index)`.
 * Replacements are opaque: later symbols never match inside an earlier replacement.
 */
export function rewriteSymbols(
  eq: Equation,
  replace: (ref: LatexSymbolRef, index: number) => string,
): string {
  type Tok = string | { out: string };
  let tokens: Tok[] = tokenizeLatex(eq.latex);
  latexSymbols(eq).forEach((ref, i) => {
    const pattern = tokenizeLatex(ref.latex);
    const out: Tok[] = [];
    for (let t = 0; t < tokens.length;) {
      if (pattern.every((p, k) => tokens[t + k] === p)) {
        out.push({ out: replace(ref, i) });
        t += pattern.length;
      } else {
        out.push(tokens[t]!);
        t++;
      }
    }
    tokens = out;
  });
  return tokens.map((t) => (typeof t === 'string' ? t : t.out)).join(' ');
}
