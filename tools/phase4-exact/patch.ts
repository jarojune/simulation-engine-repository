/**
 * Phase 4, step 0 spike: put a candidate in place of `Math`'s approximated functions, so the
 * engines run on it unchanged. Loaded before the engines; `globalThis.EXACT` names the
 * candidate (`Math` leaves everything as it is). The engine bundle turns `a ** b` into
 * `Math.pow(a, b)`, so the exponent operator is replaced as well.
 */

import * as correct from './correct.js';
import * as fdlibm from './fdlibm.js';

const names = ['exp', 'expm1', 'log', 'log1p', 'sin', 'cos', 'pow', 'hypot'] as const;
const which = (globalThis as { EXACT?: string }).EXACT ?? process.env.EXACT;
const from = { fdlibm, correct }[which as 'fdlibm' | 'correct'];
if (from) {
  const M = Math as unknown as Record<string, unknown>;
  for (const n of names) {
    const own = from[n] as (x: number, y: number) => number;
    const native = Math.hypot;
    // `Math.hypot` takes any number of arguments; the candidates take two.
    M[n] =
      n === 'hypot' ? (...a: number[]) => (a.length === 2 ? own(a[0]!, a[1]!) : native(...a)) : own;
  }
}
