/**
 * The equation registry: every equation on the site, listed explicitly.
 *
 * Equations are collected from their modules by reference rather than registering themselves
 * on import, so bundlers cannot tree-shake them away and there is no global mutable state.
 * To add an equation: define it in a unit module and add it to that module's ordered list.
 * A test fails if an exported equation is missing from the lists.
 */

import { type Equation, EquationError } from '@simengr/kernel';
import { UNIT0_EQUATIONS } from './unit0-mechanics.js';
import { UNIT1_EQUATIONS } from './unit1-kinetic.js';
import { UNIT2_EQUATIONS } from './unit2-laws.js';
import { UNIT3_EQUATIONS } from './unit3-statmech.js';
import { UNIT4_EQUATIONS } from './unit4-potentials.js';
import { UNIT5_EQUATIONS } from './unit5-radiation.js';
import { UNIT6_EQUATIONS } from './unit6-frontiers.js';
import { HYDRAULICS_EQUATIONS } from './hydraulics.js';

/** Every equation, in curriculum order, then the pipe hydraulics of phase 5 (toolkit, unit 0). */
const ALL: readonly Equation[] = [
  ...UNIT0_EQUATIONS,
  ...UNIT1_EQUATIONS,
  ...UNIT2_EQUATIONS,
  ...UNIT3_EQUATIONS,
  ...UNIT4_EQUATIONS,
  ...UNIT5_EQUATIONS,
  ...UNIT6_EQUATIONS,
  ...HYDRAULICS_EQUATIONS,
];

const byId = new Map<string, Equation>();
for (const eq of ALL) {
  if (byId.has(eq.id)) throw new EquationError(`Duplicate equation id "${eq.id}"`);
  byId.set(eq.id, eq);
}

export function getEquation(id: string): Equation | undefined {
  return byId.get(id);
}

export function requireEquation(id: string): Equation {
  const eq = byId.get(id);
  if (!eq) throw new EquationError(`Unknown equation "${id}"`);
  return eq;
}

export function allEquations(): Equation[] {
  return [...ALL];
}

/** Cross-references between equations: every derivedFrom id must exist and not be the equation itself. */
export function validateRegistry(): string[] {
  const problems: string[] = [];
  for (const eq of ALL) {
    for (const d of eq.derivedFrom ?? []) {
      if (!byId.has(d)) problems.push(`${eq.id}: derivedFrom references unknown equation "${d}"`);
      if (d === eq.id) problems.push(`${eq.id}: derivedFrom references itself`);
    }
  }
  return problems;
}
