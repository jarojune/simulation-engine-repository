/**
 * What the tests share: running a line, and following one from its description instead of the
 * engine's arrays. Dev-only: the build leaves this file out.
 */

import { createRng, defaultParams, prepareModel } from '@simengr/kernel';
import { testSeed } from '@simengr/verify/seeds';
import { EXAMPLES } from './examples.js';
import type { ShaftLine } from './line.js';
import {
  type TorsionalModesParams,
  type TorsionalModesState,
  torsionalModes,
} from './torsional-modes.js';

export function setup(model: ShaftLine, over: Partial<TorsionalModesParams> = {}) {
  const p = { ...defaultParams(torsionalModes.params), ...over } as TorsionalModesParams;
  const rng = createRng(testSeed(1));
  const line = prepareModel(torsionalModes.manifest, model) as unknown as ShaftLine;
  return { p, rng, s: torsionalModes.init(p, rng, line) };
}

export const run = (model: ShaftLine, over: Partial<TorsionalModesParams> = {}) =>
  setup(model, over).s;

/** Moves a running line to another speed, as a host does. */
export function setSpeed(s: TorsionalModesState, speed: number): void {
  torsionalModes.applyInputs!(s, { speed }, {} as TorsionalModesParams);
}

export const example = (id: string): ShaftLine => EXAMPLES.find((e) => e.id === id)!.model;

/** One joint of a line, walked from end to end: `a` is the inertia already reached. */
export interface Joint {
  readonly a: number;
  readonly b: number;
  /** A spring's place in the model and its stiffness, or null for a gear. */
  readonly spring: { readonly index: number; readonly k: number; readonly sign: 1 | -1 } | null;
  /** Speed of b over speed of a. */
  readonly ratio: number;
}

/** The joints of a line in order from one end, found by searching the lists of the model. */
export function walk(line: ShaftLine): { readonly first: number; readonly joints: Joint[] } {
  const index = (id: string) => line.inertias.findIndex((x) => x.id === id);
  const links = [...line.springs, ...line.gears];
  const first = line.inertias.findIndex(
    (x) => links.filter((l) => l.from === x.id || l.to === x.id).length === 1,
  );
  const joints: Joint[] = [];
  const used = new Set<unknown>();
  for (let a = first; joints.length < links.length;) {
    const id = line.inertias[a]!.id;
    const l = links.find((x) => !used.has(x) && (x.from === id || x.to === id))!;
    used.add(l);
    const forward = l.from === id;
    const b = index(forward ? l.to : l.from);
    if ('stiffness' in l) {
      const spring = { index: line.springs.indexOf(l), k: l.stiffness } as const;
      joints.push({ a, b, spring: { ...spring, sign: forward ? 1 : -1 }, ratio: 1 });
    } else joints.push({ a, b, spring: null, ratio: forward ? 1 / l.ratio : l.ratio });
    a = b;
  }
  return { first, joints };
}
