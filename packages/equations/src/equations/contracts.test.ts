/**
 * Auto-generated contract tests: every registered equation gets examples, round-trip and
 * dimensional-covariance checks (architecture §8.1). Adding an equation adds its tests.
 */

import { describe, expect, it } from 'vitest';
import { allEquations, validateRegistry } from './index.js';
import { type Equation } from '@simengr/kernel';
import { checkDimensions, checkExamples, checkRoundTrip } from '@simengr/verify';
import { createRng } from '@simengr/kernel';
import * as unit1 from './unit1-kinetic.js';
import * as unit2 from './unit2-laws.js';
import * as unit5 from './unit5-radiation.js';
import * as hydraulics from './hydraulics.js';

describe('equation registry', () => {
  it('lists every exported equation', () => {
    const isEquation = (x: unknown): x is Equation =>
      typeof x === 'object' && x !== null && 'solveFor' in x;
    const exported = [unit1, unit2, unit5, hydraulics].flatMap((m) =>
      Object.values(m).filter(isEquation),
    );
    const listed = new Set(allEquations());
    expect(exported.length).toBeGreaterThan(0);
    for (const eq of exported) expect(listed.has(eq), eq.id).toBe(true);
  });

  it('has no dangling cross-references', () => {
    expect(validateRegistry()).toEqual([]);
  });

  it('derivation lineage has no cycles', () => {
    const eqs = new Map(allEquations().map((e) => [e.id, e]));
    const visiting = new Set<string>();
    const done = new Set<string>();
    const visit = (id: string): void => {
      if (done.has(id)) return;
      if (visiting.has(id)) throw new Error(`cycle through ${id}`);
      visiting.add(id);
      for (const d of eqs.get(id)?.derivedFrom ?? []) visit(d);
      visiting.delete(id);
      done.add(id);
    };
    for (const id of eqs.keys()) visit(id);
  });
});

for (const eq of allEquations()) {
  describe(`@eq:${eq.id} ${eq.name}`, () => {
    it('reproduces its worked examples', () => {
      expect(checkExamples(eq)).toEqual([]);
    });
    it('round-trips: solving for any symbol recovers it', () => {
      expect(checkRoundTrip(eq, createRng(hash(eq.id)))).toEqual([]);
    });
    it('is dimensionally consistent (unit-rescaling covariance)', () => {
      expect(checkDimensions(eq, createRng(hash(eq.id) ^ 0x5bd1e995))).toEqual([]);
    });
  });
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
