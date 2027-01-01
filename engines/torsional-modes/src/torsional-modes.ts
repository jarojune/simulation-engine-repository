/**
 * Torsional Modes: the natural frequencies and mode shapes of a shaft line in twist, the speeds
 * at which torques that come round with its turning meet them, and its response to those torques
 * (docs/phase-6-plan.md, step 4). Time means nothing to it: it is the repository's first engine
 * marked `steady` (ADR 0031).
 *
 * The line is the structured model (ADR 0027): rigid inertias in a row, joined by torsional
 * springs without inertia and by gears with rigid teeth, free at both ends. Inertia i turns at
 * gᵢ times the speed of the first, fixed by the gears between them. Its angle is written
 * θᵢ = gᵢ q, where q is the same for two inertias a gear joins. In those **referred** coordinates
 * the geared line is a plain row of discs, one for each rigid group:
 *
 *   M q″ + C q′ + K q = f,   M_G = Σ Jᵢ gᵢ²,   spring s of stiffness k adds k g_s² between its groups.
 *
 * M is diagonal, and every row of K sums to zero, so the line turns as a whole at no cost: the
 * rigid mode, at frequency 0. The kernel's `generalizedEigen` gives the others, one per spring.
 *
 * **Damping** is one ratio ζ for every mode. Each mode then answers a torque as a damped
 * oscillator of its own, and the response is their sum, exact for this model at any speed.
 *
 * **Orders.** An order is a torque that swings a fixed number of times in each turn of the
 * inertia it acts on, so at a running speed Ω of the first inertia its frequency is
 * order · |g| · Ω. A critical speed is where that equals a natural frequency.
 *
 * Modes are found once, in `init`: they depend on the line alone. A change of speed or damping
 * evaluates the response again, without allocating. Only +, −, ×, ÷ and √ are used, which IEEE 754
 * fixes, so every host gives the same bits.
 */

import {
  type Diagnostic,
  type EngineV2,
  type ParamSchema,
  StateReader,
  envelopeDiagnostics,
  generalizedEigen,
  packState,
} from '@simengr/kernel';
import type { ShaftLine } from './line.js';
import { MANIFEST } from './manifest.js';

export { MANIFEST } from './manifest.js';
export type { Gear, Inertia, Order, ShaftLine, Spring } from './line.js';

// --- Params, inputs, state --------------------------------------------------------------------

export interface TorsionalModesParams extends Record<string, number> {
  /** Running speed of the line's first inertia, rad/s; also an input. */
  speed: number;
  /** Damping ratio ζ of every mode. */
  dampingRatio: number;
  /** One end of the speeds the line is meant to run at, rad/s, and the other (in either order). */
  rangeLow: number;
  rangeHigh: number;
  /** How close to a critical speed is too close, as a fraction of it. */
  margin: number;
}

export interface TorsionalModesInputs extends Record<string, number> {
  speed: number;
}

export interface TorsionalModesObservables extends Record<string, number> {
  t: number;
  /** Lowest natural frequency above zero, rad/s. */
  firstFrequency: number;
  /** The critical speed closest to the running speed, as a fraction of itself, rad/s. */
  nearestCritical: number;
  /** |speed − nearestCritical| / nearestCritical. */
  separation: number;
  /** Pairs of an order and a mode whose critical speed is in the speed range, margin included. */
  criticalsInRange: number;
  /** The largest of the result `springTorques`, N·m. */
  peakTorque: number;
  /** Mean power the orders put in, W, and the damping takes out. */
  powerIn: number;
  powerLost: number;
  /** powerIn − powerLost, W: zero but for rounding. */
  powerBalance: number;
}

export interface TorsionalModesState {
  readonly model: ShaftLine;
  /** Inertias, springs (and modes: there is one per spring), and orders. */
  readonly ni: number;
  readonly ns: number;
  readonly no: number;
  /** Each inertia's speed over the first's, sign included, and its place along the line, 0 to 1. */
  readonly g: Float64Array;
  readonly position: Float64Array;
  /** ω² of each mode, 1/s²; 0 if the eigensolver cannot tell it from the rigid mode. */
  readonly lambda: Float64Array;
  /** The smallest difference in ω² the eigensolver can tell from rounding, 1/s². */
  readonly resolution: number;
  /** Angle of mode k at inertia i, [k · ni + i], rad for a mode of unit modal mass. */
  readonly phi: Float64Array;
  /** Twist of spring s in mode k, [k · ns + s], the same. */
  readonly twist: Float64Array;
  /** Where each order acts, and its cycles per turn of the first inertia, order · |g|. */
  readonly at: Int32Array;
  readonly slope: Float64Array;
  readonly torque: Float64Array;
  // What is in effect.
  t: number;
  speed: number;
  zeta: number;
  low: number;
  high: number;
  margin: number;
  // The response.
  /** Twist of spring s under order j, in phase with the torque and a quarter turn behind it, rad. */
  readonly re: Float64Array;
  readonly im: Float64Array;
  powerIn: number;
  powerLost: number;
  readonly out: {
    readonly speedRatios: Float64Array;
    readonly frequencies: Float64Array;
    readonly modeShapes: Float64Array;
    readonly criticalSpeeds: Float64Array;
    readonly orderFrequencies: Float64Array;
    readonly orderTorques: Float64Array;
    readonly springTorques: Float64Array;
    readonly springTwists: Float64Array;
  };
}

/** Highest running speed, rad/s: about 48,000 turns a minute. */
const MAX_SPEED = 5000;

export const params: ParamSchema<TorsionalModesParams> = {
  speed: {
    key: 'speed',
    quantity: 'angvel',
    min: 0,
    max: MAX_SPEED,
    default: 150,
    label: 'Running speed',
    symbol: '\\Omega',
    unit: 'rad/s',
  },
  dampingRatio: {
    key: 'dampingRatio',
    quantity: 'ratio',
    min: 0.001,
    max: 0.2,
    default: 0.01,
    scale: 'log',
    label: 'Damping ratio of every mode',
    symbol: '\\zeta',
  },
  rangeLow: {
    key: 'rangeLow',
    quantity: 'angvel',
    min: 0,
    max: MAX_SPEED,
    default: 100,
    label: 'Lowest operating speed',
    unit: 'rad/s',
  },
  rangeHigh: {
    key: 'rangeHigh',
    quantity: 'angvel',
    min: 0,
    max: MAX_SPEED,
    default: 200,
    label: 'Highest operating speed',
    unit: 'rad/s',
  },
  margin: {
    key: 'margin',
    quantity: 'ratio',
    min: 0,
    max: 0.5,
    default: 0.1,
    step: 0.01,
    label: 'Margin round a critical speed',
  },
};

// --- The line ---------------------------------------------------------------------------------

/** Why `checkLine` refuses a line: one code for each condition it checks. */
export type LineProblemCode =
  'duplicate-id' | 'unknown-inertia' | 'self-link' | 'loop' | 'branch' | 'disconnected';

/** One reason a line is refused, with the element at fault. */
export interface LineProblem {
  readonly code: LineProblemCode;
  /** JSON pointer to the element at fault, such as `/springs/2/to`. */
  readonly path: string;
  readonly message: string;
}

/**
 * Checks what a line's schema cannot, and returns every problem found; an empty list means the
 * line is accepted. A line is refused when:
 *
 * 1. `duplicate-id`: two inertias, two springs or gears, or two orders share an id;
 * 2. `unknown-inertia`: a spring, gear or order names an id that is no inertia;
 * 3. `self-link`: a spring or gear joins an inertia to itself;
 * 4. `loop`: a spring or gear joins two inertias that are already joined through others;
 * 5. `branch`: an inertia has more than two springs and gears;
 * 6. `disconnected`: an inertia is not joined to the first.
 *
 * 4 to 6 are checked only when 1 to 3 find nothing. What is left is one row of inertias.
 */
export function checkLine(model: ShaftLine): LineProblem[] {
  const problems: LineProblem[] = [];
  const refuse = (code: LineProblemCode, path: string, message: string) =>
    problems.push({ code, path, message: `torsional-modes: ${message}` });
  const unique = (ids: Set<string>, what: string, id: string, path: string) => {
    if (ids.has(id)) refuse('duplicate-id', path, `${what} id "${id}" is used twice`);
    ids.add(id);
  };
  const index = new Map<string, number>();
  const inertiaIds = new Set<string>();
  model.inertias.forEach((x, i) => {
    unique(inertiaIds, 'inertia', x.id, `/inertias/${i}/id`);
    if (!index.has(x.id)) index.set(x.id, i);
  });
  const known = (what: string, id: string, path: string) => {
    if (!index.has(id))
      refuse('unknown-inertia', path, `${what} names "${id}", which is not an inertia`);
  };
  const links = [
    ...model.springs.map((x, k) => ({ x, what: 'spring', path: `/springs/${k}` })),
    ...model.gears.map((x, k) => ({ x, what: 'gear', path: `/gears/${k}` })),
  ];
  const linkIds = new Set<string>();
  for (const { x, what, path } of links) {
    unique(linkIds, 'spring or gear', x.id, `${path}/id`);
    known(`${what} "${x.id}"`, x.from, `${path}/from`);
    known(`${what} "${x.id}"`, x.to, `${path}/to`);
    if (x.from === x.to) refuse('self-link', path, `${what} "${x.id}" joins "${x.from}" to itself`);
  }
  const orderIds = new Set<string>();
  model.orders.forEach((x, j) => {
    unique(orderIds, 'order', x.id, `/orders/${j}/id`);
    known(`order "${x.id}"`, x.at, `/orders/${j}/at`);
  });
  if (problems.length) return problems;

  const part = model.inertias.map((_, i) => i);
  const root = (i: number): number => (part[i] === i ? i : root(part[i]!));
  const joined = model.inertias.map(() => 0);
  for (const { x, what, path } of links) {
    const a = index.get(x.from)!;
    const b = index.get(x.to)!;
    joined[a]!++;
    joined[b]!++;
    if (root(a) === root(b))
      refuse(
        'loop',
        path,
        `${what} "${x.id}" joins "${x.from}" and "${x.to}", which are already joined`,
      );
    else part[root(b)] = root(a);
  }
  model.inertias.forEach((x, i) => {
    if (joined[i]! > 2)
      refuse(
        'branch',
        `/inertias/${i}`,
        `inertia "${x.id}" has ${joined[i]} springs and gears: the line branches there, and only straight lines are supported`,
      );
    if (root(i) !== root(0))
      refuse('disconnected', `/inertias/${i}`, `inertia "${x.id}" is not joined to the first`);
  });
  return problems;
}

/** Follows an accepted line from end to end: speed ratios, rigid groups and places. */
function follow(model: ShaftLine, index: ReadonlyMap<string, number>) {
  const ni = model.inertias.length;
  // Each inertia's neighbours, with the speed of the neighbour over its own, and whether rigid.
  const next: { to: number; ratio: number; rigid: boolean }[][] = model.inertias.map(() => []);
  const join = (from: string, to: string, ratio: number, rigid: boolean) => {
    const a = index.get(from)!;
    const b = index.get(to)!;
    next[a]!.push({ to: b, ratio: 1 / ratio, rigid });
    next[b]!.push({ to: a, ratio, rigid });
  };
  for (const x of model.springs) join(x.from, x.to, 1, false);
  for (const x of model.gears) join(x.from, x.to, x.ratio, true);

  const g = new Float64Array(ni);
  g[0] = 1;
  const visit = (from: number, came: number): void => {
    for (const { to, ratio } of next[from]!)
      if (to !== came) {
        g[to] = g[from]! * ratio;
        visit(to, from);
      }
  };
  visit(0, -1);

  const group = new Int32Array(ni);
  const position = new Float64Array(ni);
  let ng = 1;
  let at = next.findIndex((n) => n.length < 2); // the end that comes first in the model
  for (let came = -1, place = 0; ; place++) {
    position[at] = place / (ni - 1);
    const on = next[at]!.find((n) => n.to !== came);
    if (!on) break;
    if (!on.rigid) ng++;
    group[on.to] = ng - 1;
    came = at;
    at = on.to;
  }
  return { g, group, ng, position };
}

/**
 * The angle of group r less that of group r + 1 in a mode q, referred to the first inertia. It can be
 * had two ways: as the difference itself, or from the torque the spring must carry to swing all the
 * groups on one side of it, λ Σ M q. In a stiff spring the two angles are nearly equal and their
 * difference has few digits; in a soft one the torques nearly cancel instead. So this takes whichever
 * adds up the smaller torques, and a mode's rounding is never magnified by a stiffness.
 */
function referTwist(
  lambda: number,
  q: Float64Array,
  M: Float64Array,
  ng: number,
  r: number,
  stiffness: number,
): number {
  const side = (from: number, to: number) => {
    let sum = 0;
    let size = 0;
    for (let G = from; G < to; G++) {
      const torque = lambda * M[G * (ng + 1)]! * q[G]!;
      sum += torque;
      size += Math.abs(torque);
    }
    return { sum, size };
  };
  const before = side(0, r + 1);
  const after = side(r + 1, ng);
  const direct = stiffness * (Math.abs(q[r]!) + Math.abs(q[r + 1]!));
  if (direct <= before.size && direct <= after.size) return q[r]! - q[r + 1]!;
  return (before.size <= after.size ? before.sum : -after.sum) / stiffness;
}

function build(p: Readonly<TorsionalModesParams>, model: ShaftLine): TorsionalModesState {
  const problems = checkLine(model);
  if (problems.length) throw new Error(problems.map((x) => x.message).join('\n'));
  const index = new Map(model.inertias.map((x, i) => [x.id, i]));
  const { g, group, ng, position } = follow(model, index);
  const ni = model.inertias.length;
  const ns = model.springs.length;
  const no = model.orders.length;

  const M = new Float64Array(ng * ng);
  const K = new Float64Array(ng * ng);
  model.inertias.forEach((x, i) => {
    M[group[i]! * (ng + 1)]! += x.inertia * (g[i]! * g[i]!);
  });
  const ends = model.springs.map((x) => [index.get(x.from)!, index.get(x.to)!] as const);
  model.springs.forEach((x, s) => {
    const a = ends[s]![0];
    const A = group[a]!;
    const B = group[ends[s]![1]]!;
    const k = x.stiffness * (g[a]! * g[a]!);
    K[A * (ng + 1)]! += k;
    K[B * (ng + 1)]! += k;
    K[A * ng + B]! -= k;
    K[B * ng + A]! -= k;
  });
  // ng = ns + 1: the first mode is the rigid one.
  const { values, vectors, resolution } = generalizedEigen(K, M, ng);

  const lambda = values.slice(1);
  const phi = new Float64Array(ns * ni);
  const twist = new Float64Array(ns * ns);
  const modeShapes = new Float64Array(ns * ni);
  for (let k = 0; k < ns; k++) {
    const q = vectors.subarray((k + 1) * ng, (k + 2) * ng);
    let largest = 0;
    for (let i = 0; i < ni; i++) {
      phi[k * ni + i] = g[i]! * q[group[i]!]!;
      largest = Math.max(largest, Math.abs(phi[k * ni + i]!));
    }
    for (let i = 0; i < ni; i++) modeShapes[k * ni + i] = phi[k * ni + i]! / largest;
    ends.forEach(([a, b], s) => {
      // The groups are numbered along the line, so a spring joins group r to group r + 1.
      const r = Math.min(group[a]!, group[b]!);
      const referred = model.springs[s]!.stiffness * (g[a]! * g[a]!);
      const difference = referTwist(values[k + 1]!, q, M, ng, r, referred);
      twist[k * ns + s] = g[a]! * (group[a] === r ? difference : -difference);
    });
  }

  const at = Int32Array.from(model.orders, (x) => index.get(x.at)!);
  const slope = Float64Array.from(model.orders, (x, j) => x.order * Math.abs(g[at[j]!]!));
  const frequencies = lambda.map(Math.sqrt);
  const criticalSpeeds = new Float64Array(no * ns);
  for (let j = 0; j < no; j++)
    for (let k = 0; k < ns; k++) criticalSpeeds[j * ns + k] = frequencies[k]! / slope[j]!;

  return {
    model,
    ni,
    ns,
    no,
    g,
    position,
    lambda,
    resolution,
    phi,
    twist,
    at,
    slope,
    torque: Float64Array.from(model.orders, (x) => x.torque),
    t: 0,
    speed: p.speed,
    zeta: p.dampingRatio,
    low: Math.min(p.rangeLow, p.rangeHigh),
    high: Math.max(p.rangeLow, p.rangeHigh),
    margin: p.margin,
    re: new Float64Array(no * ns),
    im: new Float64Array(no * ns),
    powerIn: 0,
    powerLost: 0,
    out: {
      speedRatios: g,
      frequencies,
      modeShapes,
      criticalSpeeds,
      orderFrequencies: new Float64Array(no),
      orderTorques: new Float64Array(no * ns),
      springTorques: new Float64Array(ns),
      springTwists: new Float64Array(ns),
    },
  };
}

// --- The response -----------------------------------------------------------------------------

/**
 * The steady response to every order at the speed and damping in effect. Mode k, of unit modal
 * mass, under a torque of amplitude T at angle φ: (ω_k² − w² + 2iζω_k w) q = φ T. The rigid mode
 * also answers, but twists no spring, so it is left out.
 */
function evaluate(s: TorsionalModesState): void {
  const { ni, ns, no, lambda, phi, twist, re, im, out } = s;
  const { frequencies, orderFrequencies, orderTorques, springTorques, springTwists } = out;
  re.fill(0);
  im.fill(0);
  springTwists.fill(0);
  let powerIn = 0;
  let powerLost = 0;
  for (let j = 0; j < no; j++) {
    const w = s.slope[j]! * s.speed;
    const T = s.torque[j]!;
    orderFrequencies[j] = w;
    let lag = 0; // the quarter-turn-behind part of the angle where the torque acts
    for (let k = 0; k < ns; k++) {
      const wk = frequencies[k]!;
      if (wk === 0) continue; // not resolved: `diagnostics` reports it as an error
      const shape = phi[k * ni + s.at[j]!]!;
      const spring = lambda[k]! - w * w;
      const damper = 2 * s.zeta * wk * w;
      const d = spring * spring + damper * damper;
      const qr = (shape * T * spring) / d;
      const qi = (shape * T * damper) / d;
      for (let i = 0; i < ns; i++) {
        re[j * ns + i]! += twist[k * ns + i]! * qr;
        im[j * ns + i]! += twist[k * ns + i]! * qi;
      }
      lag += shape * qi;
      powerLost += s.zeta * wk * (w * w) * (qr * qr + qi * qi);
    }
    powerIn += 0.5 * T * w * lag;
  }
  for (let j = 0; j < no; j++)
    for (let i = 0; i < ns; i++) {
      const a = re[j * ns + i]!;
      const b = im[j * ns + i]!;
      const amplitude = Math.sqrt(a * a + b * b);
      orderTorques[j * ns + i] = s.model.springs[i]!.stiffness * amplitude;
      springTwists[i]! += amplitude;
    }
  for (let i = 0; i < ns; i++) springTorques[i] = s.model.springs[i]!.stiffness * springTwists[i]!;
  s.powerIn = powerIn;
  s.powerLost = powerLost;
}

/** How far the running speed is from critical speed c, as a fraction of c. */
const separationFrom = (s: TorsionalModesState, c: number) => Math.abs(s.speed - c) / c;

/** Whether the line meets critical speed c, or comes within the margin of it, in its speed range. */
const inRange = (s: TorsionalModesState, c: number) =>
  c > 0 && c * (1 - s.margin) <= s.high && c * (1 + s.margin) >= s.low;

/** The entry of `criticalSpeeds` nearest the running speed; the lowest of those equally near. */
function nearest(s: TorsionalModesState): number {
  const c = s.out.criticalSpeeds;
  let best = -1;
  for (let e = 0; e < c.length; e++) {
    if (c[e] === 0) continue; // a mode that is not resolved
    if (best < 0) best = e;
    const gain = separationFrom(s, c[best]!) - separationFrom(s, c[e]!);
    if (gain > 0 || (gain === 0 && c[e]! < c[best]!)) best = e;
  }
  return best;
}

function observe(s: TorsionalModesState): TorsionalModesObservables {
  const c = s.out.criticalSpeeds;
  const near = c[nearest(s)]!;
  let criticalsInRange = 0;
  for (let e = 0; e < c.length; e++) if (inRange(s, c[e]!)) criticalsInRange++;
  let peakTorque = 0;
  for (let i = 0; i < s.ns; i++) peakTorque = Math.max(peakTorque, s.out.springTorques[i]!);
  return {
    t: s.t,
    firstFrequency: s.out.frequencies[0]!,
    nearestCritical: near,
    separation: separationFrom(s, near),
    criticalsInRange,
    peakTorque,
    powerIn: s.powerIn,
    powerLost: s.powerLost,
    powerBalance: s.powerIn - s.powerLost,
  };
}

// --- Diagnostics ------------------------------------------------------------------------------

/**
 * The worst relative error in ω² the eigensolver may leave in the first mode before
 * `poorly-resolved-mode` is reported: half of it is the error in ω.
 */
export const RESOLUTION_LIMIT = 1e-6;

function diagnostics(s: TorsionalModesState, p: TorsionalModesParams): Diagnostic[] {
  const out = envelopeDiagnostics(MANIFEST, p, { speed: s.speed }, s.model);
  const { springs, orders } = s.model;
  let lost = 0;
  for (let k = 0; k < s.ns; k++) if (s.lambda[k] === 0) lost++;
  if (lost > 0)
    out.push({
      code: 'unresolved-mode',
      severity: 'error',
      key: 'firstFrequency',
      message: `the stiffnesses and inertias differ so much that ${lost} of ${springs.length} natural frequencies cannot be told from zero: they are reported as 0 and left out of the response. Join the inertias on the stiffest springs into one`,
    });
  else if (s.resolution > RESOLUTION_LIMIT * s.lambda[0]!)
    out.push({
      code: 'poorly-resolved-mode',
      severity: 'warning',
      key: 'firstFrequency',
      message: `the stiffnesses and inertias differ so much that rounding may move the first natural frequency by ${((50 * s.resolution) / s.lambda[0]!).toPrecision(2)} %. Join the inertias on the stiffest springs into one`,
    });

  const c = s.out.criticalSpeeds;
  const name = (e: number) =>
    `order "${orders[Math.floor(e / s.ns)]!.id}" and mode ${(e % s.ns) + 1}, at ${c[e]!.toPrecision(4)} rad/s`;
  const near = nearest(s);
  if (near >= 0 && separationFrom(s, c[near]!) <= s.margin)
    out.push({
      code: 'near-critical-speed',
      severity: 'warning',
      key: 'speed',
      message: `the running speed, ${s.speed.toPrecision(4)} rad/s, is within ${(100 * s.margin).toPrecision(3)} % of the critical speed of ${name(near)}`,
    });
  const met = Array.from(c.keys()).filter((e) => inRange(s, c[e]!));
  if (met.length)
    out.push({
      code: 'critical-speed-in-range',
      severity: 'info',
      key: 'criticalsInRange',
      message: `the operating range, ${s.low.toPrecision(4)} to ${s.high.toPrecision(4)} rad/s with its margin, meets ${met.length} critical speed${met.length === 1 ? '' : 's'}: ${met.slice(0, 5).map(name).join('; ')}${met.length > 5 ? '; …' : ''}`,
    });

  const ledger = MANIFEST.ledgers![0]!;
  const open = Math.abs(s.powerIn - s.powerLost);
  const bound = ledger.tolerance.bound * s.powerLost;
  if (open > bound)
    out.push({
      code: 'ledger-drift',
      severity: 'warning',
      key: ledger.residual,
      message: `the power the orders put in and the power lost differ by ${open.toPrecision(3)} W, past the bound of ${bound.toPrecision(3)} W`,
    });
  return out;
}

// --- The engine -------------------------------------------------------------------------------

/** Header fields of the manifest's snapshot layout. */
const SNAPSHOT_HEADER = 9;

/** The layout `save` writes. Give a changed layout a new number, so old data is refused. */
const SAVE_LAYOUT = 1;

export const torsionalModes: EngineV2<
  TorsionalModesParams,
  TorsionalModesInputs,
  TorsionalModesState,
  TorsionalModesObservables,
  ShaftLine
> = {
  id: 'torsional-modes',
  title: 'Torsional Modes',
  params,
  manifest: MANIFEST,

  init(p, _rng, model) {
    if (!model) throw new Error('torsional-modes: init needs a shaft line');
    const s = build(p, model);
    evaluate(s);
    return s;
  },

  timestep: () => 1,

  step(s, _p, dt) {
    evaluate(s);
    s.t += dt;
  },

  observe,
  results: (s) => s.out,

  reconfigure(s, _prev, next) {
    s.speed = next.speed;
    s.zeta = next.dampingRatio;
    s.low = Math.min(next.rangeLow, next.rangeHigh);
    s.high = Math.max(next.rangeLow, next.rangeHigh);
    s.margin = next.margin;
    evaluate(s);
    return true;
  },

  applyInputs(s, inputs) {
    if (inputs.speed === s.speed) return;
    s.speed = inputs.speed;
    evaluate(s);
  },

  snapshot(s) {
    const { ni, ns, no, out } = s;
    const buf = new Float32Array(SNAPSHOT_HEADER + 2 * ni + ns * ni + 3 * ns + ns + 2 * no);
    buf.set([s.t, ni, ns, no, s.speed, s.low, s.high, s.margin, s.zeta]);
    let o = SNAPSHOT_HEADER;
    for (let i = 0; i < ni; i++) {
      buf[o++] = s.position[i]!;
      buf[o++] = s.g[i]!;
    }
    buf.set(out.modeShapes, o);
    o += ns * ni;
    for (let i = 0; i < ns; i++) {
      const x = s.model.springs[i]!;
      buf[o++] = s.model.inertias.findIndex((y) => y.id === x.from);
      buf[o++] = s.model.inertias.findIndex((y) => y.id === x.to);
      buf[o++] = out.springTorques[i]!;
    }
    buf.set(out.frequencies, o);
    o += ns;
    for (let j = 0; j < no; j++) {
      buf[o++] = s.slope[j]!;
      buf[o++] = out.orderFrequencies[j]!;
    }
    return buf;
  },

  diagnostics,

  // Restorable state (P4-D3): the clock and the speed in effect, which an input may have set. The
  // modes and the response are worked out again.
  save: (s) => packState(SAVE_LAYOUT, [s.ni, s.ns, s.no, s.t, s.speed]),

  restore(data, p, model) {
    if (!model) throw new Error('torsional-modes: restore needs the run’s shaft line');
    const r = new StateReader(data, SAVE_LAYOUT, 'torsional-modes');
    const s = build(p, model);
    const sizes = [r.integer(0), r.integer(0), r.integer(0)];
    if (sizes[0] !== s.ni || sizes[1] !== s.ns || sizes[2] !== s.no)
      throw new Error(
        `torsional-modes: saved state has ${sizes.join(', ')} inertias, springs and orders, but the line has ${s.ni}, ${s.ns} and ${s.no}`,
      );
    s.t = r.number();
    s.speed = r.number();
    r.end();
    evaluate(s);
    return s;
  },
};
