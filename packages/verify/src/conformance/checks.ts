/**
 * The conformance checks (docs/phase-2-plan.md, step 2). Each returns its problems as
 * sentences, empty when the engine passes, so the checks can be tested against engines that
 * break them; `conformance()` wraps each in a Vitest test.
 */

import {
  clampInputs,
  clampParams,
  createRng,
  decodeSnapshot,
  defaultParams,
  exact,
  resultLengths,
  rngFromState,
} from '@simengr/kernel';
import type {
  JsonValue,
  LedgerSpec,
  ObservableSpec,
  Observables,
  ParamSpec,
  Rng,
} from '@simengr/kernel';
import { firstDifference, traceCase } from './golden.js';
import {
  type AnyEngine,
  type AnyEngineV2,
  type RunCase,
  type RunEvent,
  type RunInterrupt,
  type Values,
  initRun,
  observe,
  results,
  runModel,
  simulate,
  startInputs,
} from './run.js';
import {
  type ModelGenerator,
  sampleInputs,
  sampleModel,
  sampleParamChange,
  sampleParams,
} from './sample.js';

export interface RandomRuns {
  /** Seed of the generator that draws params, and the base of each run's seed. */
  readonly seed: number;
  /** How many random runs. */
  readonly runs: number;
  /** Steps per run (per phase, where a check has phases). */
  readonly steps: number;
  /**
   * Valid random models, for an engine that takes one (ADR 0027): each run draws from these
   * half the time, and from the example models otherwise. Omitted: the examples only.
   */
  readonly models?: ModelGenerator;
}

/** One problem per message, with where it first happened. */
class Problems {
  private readonly first = new Map<string, string>();
  add(message: string, where?: string): void {
    if (!this.first.has(message)) this.first.set(message, where ?? '');
  }
  list(): string[] {
    return [...this.first].map(([m, w]) => (w ? `${m} (first at ${w})` : m));
  }
}

const fmt = (v: Values) => JSON.stringify(v);

/** Where a random run was, for messages: its model too, when it has one. */
const fmtModel = (model: JsonValue | undefined) =>
  model === undefined ? '' : `, model ${JSON.stringify(model).slice(0, 200)}`;

/** A random run's model, checked and frozen, as a host would give it to `init`. */
function drawModel(engine: AnyEngine, rng: Rng, opts: RandomRuns): JsonValue | undefined {
  return runModel(engine, sampleModel(engine, rng, opts.models));
}

/** How far apart two values may be, relative to max(1, |a|, |b|); 0 means bit for bit. */
function close(a: number | undefined, b: number | undefined, rel: number): boolean {
  if (Object.is(a, b)) return true;
  if (rel === 0 || a === undefined || b === undefined) return false;
  return Math.abs(a - b) <= rel * Math.max(1, Math.abs(a), Math.abs(b));
}

/** One float32 rounding, relative: snapshots of values that differ by rounding may differ by it. */
const FLOAT32_EPSILON = exact.pow(2, -23);

/**
 * The first observable that differs between two runs, or a snapshot difference. With `rel`,
 * values may differ by that much relative (snapshot elements by one float32 rounding more);
 * without, they must be bit-identical. `ignore` names observables to leave out, and
 * `ignoreHeader` snapshot elements by index.
 */
function difference(
  engine: AnyEngine,
  a: { state: unknown; params: Values },
  b: { state: unknown; params: Values },
  rel = 0,
  ignore: ReadonlySet<string> = new Set(),
  ignoreHeader: ReadonlySet<number> = new Set(),
): string | undefined {
  const oa = observe(engine, a.state, a.params);
  const ob = observe(engine, b.state, b.params);
  for (const k of new Set([...Object.keys(oa), ...Object.keys(ob)]))
    if (!ignore.has(k) && !close(oa[k], ob[k], rel))
      return `observable "${k}" is ${oa[k]} against ${ob[k]}`;
  const sa = engine.snapshot?.(a.state);
  const sb = engine.snapshot?.(b.state);
  if (sa && sb) {
    if (sa.length !== sb.length) return `snapshot lengths ${sa.length} and ${sb.length}`;
    const relSnap = rel === 0 ? 0 : rel + FLOAT32_EPSILON;
    for (let i = 0; i < sa.length; i++)
      if (!ignoreHeader.has(i) && !close(sa[i], sb[i], relSnap))
        return `snapshot element ${i} is ${sa[i]} against ${sb[i]}`;
  }
  return resultsDifference(results(engine, a.state), results(engine, b.state), rel);
}

/** The first element where two sets of per-element results differ (ADR 0027), or undefined. */
function resultsDifference(
  ra: Readonly<Record<string, Float64Array>> | undefined,
  rb: Readonly<Record<string, Float64Array>> | undefined,
  rel = 0,
): string | undefined {
  if (!ra || !rb) return undefined;
  for (const k of new Set([...Object.keys(ra), ...Object.keys(rb)])) {
    const xa = ra[k];
    const xb = rb[k];
    if (!xa || !xb || xa.length !== xb.length)
      return `result "${k}" has ${xa?.length ?? 'no'} elements against ${xb?.length ?? 'no'}`;
    for (let i = 0; i < xa.length; i++)
      if (!close(xa[i], xb[i], rel)) return `result "${k}"[${i}] is ${xa[i]} against ${xb[i]}`;
  }
  return undefined;
}

/** How closely a param that recounts a running total must undo a change (`recounts`). */
export const RECOUNT_TOLERANCE = 1e-12;

/** What the params check leaves out of its round trips, each named by the engine with a reason. */
export interface RoundTripExemptions {
  /**
   * Params whose in-place change sets part of the state on purpose, so that changing them back
   * does not restore the run (Particle Lab's `T` rescales the velocities to the new
   * temperature). Their round trip is not compared; `reconfigure` must still keep the state
   * both ways.
   */
  readonly sets?: readonly string[];
  /**
   * Observables that every in-place change restarts on purpose (Particle Lab's mean squared
   * displacement, measured from the last change). The round trips compare every other one.
   */
  readonly resets?: readonly string[];
}

interface Live {
  state: unknown;
  readonly rng: Rng;
}

function start(
  engine: AnyEngine,
  params: Values,
  seed: number,
  model: JsonValue | undefined = runModel(engine),
): Live {
  const rng = createRng(seed >>> 0);
  return { state: initRun(engine, params, rng, model), rng };
}

function advance(engine: AnyEngine, run: Live, params: Values, dt: number, n: number): void {
  for (let i = 0; i < n; i++) engine.step(run.state, params, dt, run.rng);
}

/**
 * Determinism on one thread: each case run twice, with another run in between, gives
 * identical traces. Catches unseeded randomness and state kept outside `state`.
 */
export function checkDeterminism(
  engine: AnyEngine,
  cases: readonly RunCase[],
  seed: number,
): string[] {
  const out: string[] = [];
  cases.forEach((c, i) => {
    const first = traceCase(engine, c, seed);
    traceCase(engine, cases[(i + 1) % cases.length]!, seed + 1);
    const step = firstDifference(first, traceCase(engine, c, seed));
    if (step !== undefined)
      out.push(`case "${c.name}", seed ${seed}: a second run first differs at step ${step}`);
  });
  return out;
}

/** Whether an observable applies under these params (`relevantWhen`). */
function relevant(o: ObservableSpec, params: Values): boolean {
  return !o.relevantWhen || o.relevantWhen.values.includes(params[o.relevantWhen.key]!);
}

/**
 * Observables against their declarations, at every checkpoint of every case: each declared
 * key present exactly when it is relevant (`relevantWhen`), no undeclared key, every value
 * finite, or NaN where the observable declares when it has no value (`nanWhen`). `measure` likewise for the interval observables, between consecutive checkpoints
 * with the same params: a host does not compare observables across a param change, which may
 * change what they mean. Neither returns `<key>.se`: the host's estimator does (P3-D3).
 */
export function checkObservables(
  engine: AnyEngineV2,
  cases: readonly RunCase[],
  seed: number,
): string[] {
  const problems = new Problems();
  const specs = engine.manifest.observables;
  const byKey = new Map(specs.map((o) => [o.key, o]));
  const fromObserve = specs.filter((o) => o.kind !== 'interval');
  const fromMeasure = specs.filter((o) => o.kind === 'interval');
  const check = (
    fn: string,
    got: Observables,
    want: readonly ObservableSpec[],
    params: Values,
    where: string,
  ) => {
    const wanted = new Set<string>();
    for (const o of want) {
      if (!relevant(o, params)) continue;
      wanted.add(o.key);
      if (!(o.key in got)) problems.add(`${fn} lacks the declared observable "${o.key}"`, where);
    }
    for (const [k, v] of Object.entries(got)) {
      const spec = byKey.get(k);
      if (wanted.has(k)) {
        if (!Number.isFinite(v) && !(Number.isNaN(v) && spec!.nanWhen))
          problems.add(`${fn} returns ${v} for "${k}"`, where);
      } else if (spec && want.includes(spec)) {
        const r = spec.relevantWhen!;
        problems.add(
          `${fn} returns "${k}", which is relevant only when "${r.key}" is ${r.values.join(' or ')}, and it is ${params[r.key]}`,
          where,
        );
      } else
        problems.add(
          k.endsWith('.se')
            ? `${fn} returns "${k}": standard errors come from the host's estimator, not the engine (P3-D3)`
            : `${fn} returns "${k}", which is not declared`,
          where,
        );
    }
  };
  for (const c of cases) {
    let prev: { obs: Observables; params: Values; epoch: number } | undefined;
    simulate(engine, c, seed, ({ step, epoch, state, params }) => {
      const where = `"${c.name}", step ${step}`;
      const o = observe(engine, state, params);
      check('observe()', o, fromObserve, params, where);
      if (engine.measure && prev && prev.params === params && prev.epoch === epoch)
        check('measure()', engine.measure(prev.obs, o), fromMeasure, params, where);
      prev = { obs: o, params, epoch };
    });
  }
  return problems.list();
}

/**
 * Taking a snapshot changes nothing a host computes: each case run with a snapshot taken at
 * every checkpoint gives bit-identical observables to the same run without. A snapshot may
 * reset buffers kept only for drawing, such as the gases' wall hits (ADR 0011, phase 3).
 */
export function checkSnapshotNeutrality(
  engine: AnyEngine,
  cases: readonly RunCase[],
  seed: number,
): string[] {
  if (!engine.snapshot) return [];
  const problems = new Problems();
  for (const c of cases) {
    const plain: Observables[] = [];
    simulate(engine, c, seed, ({ state, params }) => plain.push(observe(engine, state, params)));
    let i = 0;
    simulate(engine, c, seed, ({ step, state, params }) => {
      engine.snapshot!(state);
      const o = observe(engine, state, params);
      const p = plain[i++]!;
      for (const k of new Set([...Object.keys(p), ...Object.keys(o)]))
        if (!Object.is(p[k], o[k])) {
          problems.add(
            `taking snapshots changes the run: observable "${k}" is ${o[k]} against ${p[k]} without them`,
            `"${c.name}", step ${step}`,
          );
          break;
        }
    });
  }
  return problems.list();
}

/** Every snapshot decodes against the declared layout, and its header values are finite. */
export function checkSnapshots(
  engine: AnyEngineV2,
  cases: readonly RunCase[],
  seed: number,
): string[] {
  const layout = engine.manifest.snapshot;
  if (!layout || !engine.snapshot) return [];
  const problems = new Problems();
  for (const c of cases)
    simulate(engine, c, seed, ({ step, state }) => {
      const where = `"${c.name}", step ${step}`;
      try {
        const d = decodeSnapshot(layout, engine.snapshot!(state));
        for (const [k, v] of Object.entries(d.header))
          if (!Number.isFinite(v)) problems.add(`snapshot header field "${k}" is ${v}`, where);
      } catch (err) {
        problems.add(`snapshot does not match its layout: ${(err as Error).message}`, where);
      }
    });
  return problems.list();
}

/**
 * Params: the defaults are valid values, clamping is idempotent, and a param that
 * `reconfigure` changes in place, changed there and back, leaves the run exactly as it was.
 *
 * `recounts` lists params whose in-place change recounts a running total from scratch. The
 * recount is exact, while the total it replaces carries the rounding of the sum that built it,
 * so changed there and back such a param leaves the run as it was to `RECOUNT_TOLERANCE`
 * relative, not bit for bit: Monte Carlo's energy when the field or the coupling changes.
 */
export function checkParams(
  engine: AnyEngine,
  opts: RandomRuns,
  recounts: readonly string[] = [],
  exempt: RoundTripExemptions = {},
): string[] {
  const problems = new Problems();
  const specs = engine.params as Readonly<Record<string, ParamSpec>>;
  const keys = Object.keys(specs);
  for (const k of recounts)
    if (!specs[k]) problems.add(`recounts lists "${k}", which is not a param`);
  const sets = exempt.sets ?? [];
  for (const k of sets) {
    if (!specs[k]) problems.add(`sets lists "${k}", which is not a param`);
    if (recounts.includes(k)) problems.add(`"${k}" is listed both in sets and in recounts`);
  }
  const defaults = defaultParams(engine.params) as Values;
  const resets = new Set(exempt.resets ?? []);
  if (resets.size) {
    const first = start(engine, defaults, opts.seed);
    const known = observe(engine, first.state, defaults);
    for (const k of resets)
      if (!(k in known)) problems.add(`resets lists "${k}", which is not an observable`);
  }
  const clamped = clampParams(engine.params, defaults) as Values;
  for (const k of keys)
    if (!Object.is(defaults[k], clamped[k]))
      problems.add(
        `param "${k}": the default ${defaults[k]} is not a valid value (clamping makes it ${clamped[k]})`,
      );

  const rng = createRng(opts.seed >>> 0);
  for (let r = 0; r < opts.runs; r++) {
    const raw: Record<string, number> = {};
    for (const k of keys) {
      const { min, max } = specs[k]!;
      const span = max - min || 1;
      raw[k] = rng.next() < 0.1 ? Number.NaN : rng.uniform(min - span, max + span);
    }
    const once = clampParams(engine.params, raw) as Values;
    const twice = clampParams(engine.params, once) as Values;
    for (const k of keys)
      if (!Object.is(once[k], twice[k]))
        problems.add(
          `param "${k}": clamping ${raw[k]} gives ${once[k]}, and clamping again gives ${twice[k]}`,
        );
  }

  if (!engine.reconfigure) return problems.list();
  for (let r = 0; r < Math.max(opts.runs, keys.length); r++) {
    const key = keys[r % keys.length]!;
    const p = sampleParams(engine, rng);
    const q = sampleParamChange(engine, rng, p, key);
    if (q === p) continue;
    const model = drawModel(engine, rng, opts);
    const seed = opts.seed + r;
    const a = start(engine, p, seed, model);
    const b = start(engine, p, seed, model);
    const dt = engine.timestep(p);
    advance(engine, a, p, dt, opts.steps);
    advance(engine, b, p, dt, opts.steps);
    if (!engine.reconfigure(b.state, p, q, b.rng)) continue; // a fresh init: nothing to compare
    if (!engine.reconfigure(b.state, q, p, b.rng)) {
      problems.add(
        `reconfigure keeps the state when "${key}" goes from ${p[key]} to ${q[key]}, but not back`,
      );
      continue;
    }
    if (sets.includes(key)) continue;
    advance(engine, a, p, dt, opts.steps);
    advance(engine, b, p, dt, opts.steps);
    const rel = recounts.includes(key) ? RECOUNT_TOLERANCE : 0;
    const diff = difference(
      engine,
      { state: a.state, params: p },
      { state: b.state, params: p },
      rel,
      resets,
    );
    if (diff)
      problems.add(
        `changing "${key}" in place and back changes the run${rel ? `, beyond ${rel} relative` : ''}: ${diff}`,
        `${p[key]} → ${q[key]} → ${p[key]}, seed ${seed}, params ${fmt(p)}${fmtModel(model)}`,
      );
  }
  return problems.list();
}

/**
 * Inputs against reconfigure (P2-D3): for each input that mirrors a param, `applyInputs` with a
 * new value then `step` is bit-identical to `reconfigure` to that value then `step`. The param
 * must not change the timestep, since a host recomputes it for params but not for inputs. And
 * applying unchanged inputs before every step changes nothing.
 */
export function checkInputs(engine: AnyEngineV2, opts: RandomRuns): string[] {
  const problems = new Problems();
  const apply = engine.applyInputs;
  if (!apply) return [];
  const rng = createRng(opts.seed >>> 0);
  const mirrored = (engine.manifest.inputs ?? []).filter((i) => i.param !== undefined);
  for (const spec of mirrored) {
    const param = spec.param!;
    for (let r = 0; r < opts.runs; r++) {
      const p = sampleParams(engine, rng);
      const q = sampleParamChange(engine, rng, p, param);
      const v = q[param]!;
      if (q === p) continue;
      const inputs0 = startInputs(engine, p);
      const inputs1 = clampInputs(engine.manifest, { ...inputs0, [spec.key]: v });
      if (inputs1[spec.key] !== v) continue; // the param allows values the input does not
      const model = drawModel(engine, rng, opts);
      const seed = opts.seed + r;
      const [a, b, c, d] = [0, 1, 2, 3].map(() => start(engine, p, seed, model)) as [
        Live,
        Live,
        Live,
        Live,
      ];
      const dtP = engine.timestep(p);
      for (const run of [a, b, c, d]) advance(engine, run, p, dtP, opts.steps);
      const where = `${param} ${p[param]} → ${v}, seed ${seed}, params ${fmt(p)}${fmtModel(model)}`;
      if (!(engine.reconfigure?.(b.state, p, q, b.rng) ?? false)) {
        problems.add(
          `input "${spec.key}" mirrors param "${param}", but reconfigure re-initialises when it changes`,
          where,
        );
        continue;
      }
      const dtQ = engine.timestep(q);
      if (!Object.is(dtP, dtQ)) {
        problems.add(
          `input "${spec.key}" mirrors param "${param}", but changing it changes the timestep, which a host does not recompute for an input`,
          `${where}, dt ${dtP} → ${dtQ}`,
        );
        continue;
      }
      for (let i = 0; i < opts.steps; i++) {
        apply.call(engine, a.state, inputs1, p);
        engine.step(a.state, p, dtP, a.rng);
        engine.step(b.state, q, dtP, b.rng);
        apply.call(engine, c.state, inputs0, p);
        engine.step(c.state, p, dtP, c.rng);
        engine.step(d.state, p, dtP, d.rng);
      }
      const diff = difference(engine, { state: a.state, params: p }, { state: b.state, params: q });
      if (diff)
        problems.add(
          `applyInputs then step differs from reconfigure then step for "${spec.key}": ${diff}`,
          where,
        );
      const same = difference(engine, { state: c.state, params: p }, { state: d.state, params: p });
      if (same)
        problems.add(`applying unchanged inputs before each step changes the run: ${same}`, where);
    }
  }
  return problems.list();
}

/**
 * `applyInputs` is idempotent: applying the inputs in effect again changes nothing. Over random
 * runs, two copies get the same random inputs, then other ones halfway; one has them applied
 * before every step, as a host does, the other only when they change. The two must stay
 * bit-identical. thermo-explore's Monte Carlo fails this: its `setConditions` recomputes the
 * energy from scratch, which changes its last bits (docs/spikes/phase3-contract-review.md).
 */
export function checkIdempotentInputs(engine: AnyEngineV2, opts: RandomRuns): string[] {
  const apply = engine.applyInputs;
  if (!apply || !engine.manifest.inputs?.length) return [];
  const problems = new Problems();
  const rng = createRng(opts.seed >>> 0);
  for (let r = 0; r < opts.runs; r++) {
    const seed = opts.seed + r;
    const p = sampleParams(engine, rng);
    const x = sampleInputs(engine, rng);
    const y = sampleInputs(engine, rng);
    const model = drawModel(engine, rng, opts);
    const a = start(engine, p, seed, model);
    const b = start(engine, p, seed, model);
    const dt = engine.timestep(p);
    for (let i = 0; i < 2 * opts.steps; i++) {
      const inputs = i < opts.steps ? x : y;
      apply.call(engine, a.state, inputs, p);
      if (i === 0 || i === opts.steps) apply.call(engine, b.state, inputs, p);
      engine.step(a.state, p, dt, a.rng);
      engine.step(b.state, p, dt, b.rng);
    }
    const diff = difference(engine, { state: a.state, params: p }, { state: b.state, params: p });
    if (diff)
      problems.add(
        `applying the inputs in effect again before each step changes the run: ${diff}`,
        `seed ${seed}, params ${fmt(p)}, inputs ${fmt(x)} then ${fmt(y)}${fmtModel(model)}`,
      );
  }
  return problems.list();
}

interface LedgerRun {
  /** Worst |residual| / allowed over the checkpoints, per ledger, with where. */
  readonly worst: Map<string, { ratio: number; residual: number; step: number }>;
  /** |residual| and its allowed size after the last step, per ledger. */
  readonly last: Map<string, { residual: number; allowed: number }>;
}

/**
 * How large a ledger's residual may be: its bound, relative to the `scale` observable if it
 * names one, and for class `solver`, times the convergence tolerance param if it names one.
 */
export function allowedResidual(
  tolerance: LedgerSpec['tolerance'],
  observables: Observables,
  params: Values,
): number {
  let allowed = tolerance.bound;
  if (tolerance.scale) allowed *= Math.abs(observables[tolerance.scale]!);
  if (tolerance.class === 'solver' && tolerance.param) allowed *= params[tolerance.param]!;
  return allowed;
}

function runLedgers(
  engine: AnyEngineV2,
  params: Values,
  inputs: Values | undefined,
  seed: number,
  dt: number,
  steps: number,
  model: JsonValue | undefined,
): LedgerRun {
  const ledgers = engine.manifest.ledgers ?? [];
  const run = start(engine, params, seed, model);
  const worst = new Map<string, { ratio: number; residual: number; step: number }>();
  const last = new Map<string, { residual: number; allowed: number }>();
  const every = Math.max(1, Math.floor(steps / 10));
  for (let i = 1; i <= steps; i++) {
    if (inputs) engine.applyInputs!.call(engine, run.state, inputs, params);
    engine.step(run.state, params, dt, run.rng);
    if (i % every !== 0 && i !== steps) continue;
    const o = observe(engine, run.state, params);
    for (const l of ledgers) {
      const residual = Math.abs(o[l.residual]!);
      const allowed = allowedResidual(l.tolerance, o, params);
      const ratio = residual === 0 ? 0 : residual / allowed;
      if (!(ratio <= (worst.get(l.id)?.ratio ?? -1)) || Number.isNaN(ratio))
        worst.set(l.id, { ratio: Number.isNaN(ratio) ? Infinity : ratio, residual, step: i });
      if (i === steps) last.set(l.id, { residual, allowed });
    }
  }
  return { worst, last };
}

/**
 * Ledgers close over random runs inside the envelope: every residual stays within its bound at
 * every checkpoint. For a ledger of class `order`, halving the timestep also shrinks the
 * residual by about 2ᵒʳᵈᵉʳ (checked on the first three runs).
 */
export function checkLedgers(engine: AnyEngineV2, opts: RandomRuns): string[] {
  const ledgers = engine.manifest.ledgers ?? [];
  if (!ledgers.length) return [];
  const problems = new Problems();
  const rng = createRng(opts.seed >>> 0);
  const hasInputs = !!engine.applyInputs && !!engine.manifest.inputs?.length;
  for (let r = 0; r < opts.runs; r++) {
    const seed = opts.seed + r;
    const p = sampleParams(engine, rng);
    const inputs = hasInputs ? sampleInputs(engine, rng) : undefined;
    const model = drawModel(engine, rng, opts);
    const where = `seed ${seed}, params ${fmt(p)}${inputs ? `, inputs ${fmt(inputs)}` : ''}${fmtModel(model)}`;
    const dt = engine.timestep(p);
    const full = runLedgers(engine, p, inputs, seed, dt, opts.steps, model);
    for (const l of ledgers) {
      const w = full.worst.get(l.id)!;
      if (w.ratio > 1)
        problems.add(
          `ledger "${l.id}" does not close: |${l.residual}| reached ${w.residual.toExponential(3)}, ${w.ratio.toPrecision(3)} times its bound`,
          `${where}, step ${w.step}`,
        );
    }
    if (r >= 3) continue;
    const orderLedgers = ledgers.filter((l) => l.tolerance.class === 'order');
    if (!orderLedgers.length) continue;
    const half = runLedgers(engine, p, inputs, seed, dt / 2, 2 * opts.steps, model);
    for (const l of orderLedgers) {
      const t = l.tolerance as { order: number; bound: number };
      const { residual: r1, allowed } = full.last.get(l.id)!;
      const r2 = half.last.get(l.id)!.residual;
      // Only meaningful when the residual is well above rounding.
      if (r1 > 1e-3 * allowed && r2 > r1 * exact.pow(2, -t.order) * 1.5)
        problems.add(
          `ledger "${l.id}" does not shrink as dt^${t.order}: |${l.residual}| is ${r1.toExponential(3)} at dt and ${r2.toExponential(3)} at dt/2`,
          where,
        );
    }
  }
  return problems.list();
}

/** The first element where two saved states differ (NaN equal to NaN), or undefined. */
function firstSavedDifference(a: Float64Array, b: Float64Array): string | undefined {
  if (a.length !== b.length) return `${a.length} numbers against ${b.length}`;
  for (let i = 0; i < a.length; i++)
    if (!Object.is(a[i], b[i])) return `element ${i} is ${a[i]} against ${b[i]}`;
  return undefined;
}

/**
 * Save and restore (P4-D3): a run saved before some step, restored into a fresh state with its
 * generator restored beside it, and run on, gives the same observables at every later
 * checkpoint and the same snapshot at the end, bit for bit, as the run that never stopped.
 * Also: saving changes nothing (a run that saves and carries on with its own state is the
 * same run), the restored state shares no memory with the data, and saving it again gives the
 * same numbers.
 *
 * It runs each case, saved at a random step, and `opts.runs` random runs inside the envelope
 * with random inputs set at the start and changed at a random step, and one param changed in
 * place at another, so that the state saved has been through `applyInputs` and `reconfigure`.
 */
export function checkSaveRestore(
  engine: AnyEngineV2,
  cases: readonly RunCase[],
  opts: RandomRuns,
): string[] {
  const save = engine.save;
  const restore = engine.restore;
  if (!save || !restore) return [];
  const problems = new Problems();
  const rng = createRng(opts.seed >>> 0);
  const keys = Object.keys(engine.params as Record<string, ParamSpec>);
  const hasInputs = !!engine.applyInputs && !!engine.manifest.inputs?.length;

  const runs: { c: RunCase; seed: number }[] = cases.map((c) => ({ c, seed: opts.seed }));
  for (let r = 0; r < opts.runs; r++) {
    const p = sampleParams(engine, rng);
    const events: RunEvent[] = [];
    if (hasInputs) {
      events.push({ at: 0, inputs: sampleInputs(engine, rng) });
      events.push({ at: rng.int(opts.steps), inputs: sampleInputs(engine, rng) });
    }
    if (engine.reconfigure && keys.length) {
      const key = keys[rng.int(keys.length)]!;
      const q = sampleParamChange(engine, rng, p, key);
      events.push({ at: rng.int(opts.steps), params: { [key]: q[key]! } });
    }
    const model = sampleModel(engine, rng, opts.models);
    const c: RunCase = {
      name: `random run ${r}, params ${fmt(p)}${fmtModel(model)}`,
      params: p,
      steps: opts.steps,
      every: Math.max(1, Math.floor(opts.steps / 4)),
      events,
      ...(model === undefined ? {} : { model }),
    };
    runs.push({ c, seed: opts.seed + r });
  }

  for (const { c, seed } of runs) {
    const at = rng.int(c.steps);
    const where = `"${c.name}", seed ${seed}, saved before step ${at}`;
    const trace = (interrupt?: RunInterrupt) => {
      const obs: { step: number; o: Observables }[] = [];
      const end = simulate(
        engine,
        c,
        seed,
        ({ step, state, params }) => obs.push({ step, o: observe(engine, state, params) }),
        interrupt,
      );
      // Taken once: a snapshot may hand over render buffers and forget them.
      return { obs, snapshot: engine.snapshot?.(end.state), results: results(engine, end.state) };
    };
    const compare = (
      a: ReturnType<typeof trace>,
      b: ReturnType<typeof trace>,
      what: string,
    ): boolean => {
      for (let i = 0; i < a.obs.length; i++) {
        const x = a.obs[i]!;
        const y = b.obs[i]!;
        if (x.step <= at) continue;
        for (const k of new Set([...Object.keys(x.o), ...Object.keys(y.o)]))
          if (!Object.is(x.o[k], y.o[k])) {
            problems.add(
              `${what}: observable "${k}" is ${y.o[k]} against ${x.o[k]} without`,
              `${where}, checkpoint at step ${x.step}`,
            );
            return false;
          }
      }
      const sa = a.snapshot;
      const sb = b.snapshot;
      if (sa && sb) {
        const diff =
          sa.length !== sb.length
            ? `snapshot lengths ${sb.length} and ${sa.length} without`
            : sa.findIndex((v, i) => !Object.is(v, sb[i]));
        if (typeof diff === 'string' || diff >= 0) {
          problems.add(
            `${what}: ${typeof diff === 'string' ? diff : `snapshot element ${diff} is ${sb[diff]} against ${sa[diff]} without`} at the end`,
            where,
          );
          return false;
        }
      }
      const rd = resultsDifference(b.results, a.results);
      if (rd) {
        problems.add(`${what}: ${rd} without at the end`, where);
        return false;
      }
      return true;
    };

    let swapped: Values | undefined;
    const straight = trace();
    const restored = trace({
      at,
      replace(state, params, liveRng, model) {
        swapped = params;
        const data = save.call(engine, state, params);
        const copy = Float64Array.from(data);
        const back = (d: Float64Array) =>
          model === undefined
            ? restore.call(engine, d, params)
            : restore.call(engine, d, params, model);
        let probe: unknown, fresh: unknown;
        try {
          probe = back(data);
          fresh = back(Float64Array.from(copy));
        } catch (err) {
          problems.add(`restore throws on what save returned: ${(err as Error).message}`, where);
          return { state, rng: liveRng };
        }
        // A state that shares memory with the data changes with it.
        data.fill(Number.NaN);
        const again = firstSavedDifference(copy, save.call(engine, probe, params));
        if (again)
          problems.add(
            `saving a restored state gives other numbers (or it shares memory with the data): ${again}`,
            where,
          );
        return { state: fresh, rng: rngFromState(liveRng.state()) };
      },
    });
    if (swapped === undefined) continue;
    if (!compare(straight, restored, 'a restored run differs from the run it was saved from'))
      continue;
    const saved = trace({
      at,
      replace(state, params, liveRng) {
        save.call(engine, state, params);
        return { state, rng: liveRng };
      },
    });
    compare(straight, saved, 'saving changes the run');
  }
  return problems.list();
}

/**
 * Per-element results against their declarations (ADR 0027), at every checkpoint of every
 * case: `results` returns exactly the declared keys, each a Float64Array with one finite number
 * per element of the model array its `of` names, and the same record and arrays every call
 * while the run keeps its state (so it does not allocate). Calling it changes nothing:
 * observables, snapshots and the results themselves match, bit for bit, a run that never
 * called it until the checkpoint.
 */
export function checkResults(
  engine: AnyEngineV2,
  cases: readonly RunCase[],
  seed: number,
): string[] {
  const fn = engine.results;
  if (!fn) return [];
  const problems = new Problems();
  const specs = engine.manifest.results ?? [];
  for (const c of cases) {
    let held: { epoch: number; record: object; arrays: Map<string, Float64Array> } | undefined;
    const plain: { o: Observables; r: Record<string, Float64Array> | undefined }[] = [];
    simulate(engine, c, seed, ({ state, params }) =>
      plain.push({ o: observe(engine, state, params), r: results(engine, state) }),
    );
    let i = 0;
    simulate(engine, c, seed, ({ step, epoch, state, params, model }) => {
      const where = `"${c.name}", step ${step}`;
      const got = fn.call(engine, state);
      const again = fn.call(engine, state);
      const lengths = resultLengths(engine.manifest, model);
      for (const spec of specs) {
        const a = got[spec.key];
        if (!(a instanceof Float64Array)) {
          problems.add(
            `results() lacks the declared result "${spec.key}" as a Float64Array`,
            where,
          );
          continue;
        }
        const want = lengths[spec.key];
        if (want !== undefined && a.length !== want)
          problems.add(
            `result "${spec.key}" has ${a.length} numbers, but the model's ${spec.of} has ${want} elements`,
            where,
          );
        const bad = a.findIndex((v) => !Number.isFinite(v));
        if (bad >= 0) problems.add(`result "${spec.key}"[${bad}] is ${a[bad]}`, where);
      }
      for (const k of Object.keys(got))
        if (!specs.some((r) => r.key === k))
          problems.add(`results() returns "${k}", which is not declared`, where);
      if (again !== got || Object.keys(got).some((k) => again[k] !== got[k]))
        problems.add(
          'results() returns a new record or new arrays on each call: it allocates',
          where,
        );
      if (held && held.epoch === epoch) {
        if (held.record !== got || [...held.arrays].some(([k, a]) => got[k] !== a))
          problems.add(
            'results() returns other arrays as the run goes on: they should be sized in init and kept',
            where,
          );
      } else held = { epoch, record: got, arrays: new Map(Object.entries(got)) };
      const p = plain[i++]!;
      const o = observe(engine, state, params);
      for (const k of new Set([...Object.keys(p.o), ...Object.keys(o)]))
        if (!Object.is(p.o[k], o[k])) {
          problems.add(
            `calling results() changes the run: observable "${k}" is ${o[k]} against ${p.o[k]} without`,
            where,
          );
          break;
        }
      const rd = resultsDifference(results(engine, state), p.r);
      if (rd) problems.add(`calling results() changes the run: ${rd} without`, where);
    });
  }
  return problems.list();
}

/**
 * Each example model starts a run (ADR 0027): `init` takes it, and the run steps with finite
 * observables. (A model that breaks the schema never reaches `init`: `simulate` refuses it, as
 * a host does.)
 */
export function checkModels(engine: AnyEngineV2, steps: number, seed: number): string[] {
  const spec = engine.manifest.modelInput;
  if (!spec) return [];
  const problems = new Problems();
  for (const ex of spec.examples) {
    const where = `example model "${ex.id}"`;
    try {
      simulate(
        engine,
        { name: ex.id, params: {}, steps, every: steps, model: ex.model },
        seed,
        ({ state, params }) => {
          for (const [k, v] of Object.entries(observe(engine, state, params)))
            if (
              !Number.isFinite(v) &&
              !engine.manifest.observables.find((o) => o.key === k)?.nanWhen
            )
              problems.add(`observable "${k}" is ${v} after ${steps} steps`, where);
        },
      );
    } catch (err) {
      problems.add(`a run fails: ${(err as Error).message}`, where);
    }
  }
  return problems.list();
}

/**
 * A steady engine (ADR 0031): once a step has evaluated it for some inputs, stepping again with
 * those inputs changes nothing but `t`, bit for bit, and neither does the length of the step.
 * Two runs take the same inputs; one steps once, the other goes on stepping, by the engine's
 * timestep and by half of it in turn. Then both change to new inputs, and again. No step may
 * draw from the generator: its result would be one of many.
 */
export function checkSteady(engine: AnyEngineV2, opts: RandomRuns): string[] {
  if (!engine.manifest.steady) return [];
  const problems = new Problems();
  const rng = createRng(opts.seed >>> 0);
  const time = new Set(['t']);
  const header = engine.manifest.snapshot?.header ?? [];
  const timeInHeader = new Set(header.flatMap((f, i) => (f.key === 't' ? [i] : [])));
  for (let r = 0; r < opts.runs; r++) {
    const seed = opts.seed + r;
    const p = sampleParams(engine, rng);
    const inputs = [sampleInputs(engine, rng), sampleInputs(engine, rng)];
    const model = drawModel(engine, rng, opts);
    const once = start(engine, p, seed, model);
    const often = start(engine, p, seed, model);
    const drawn = JSON.stringify(once.rng.state());
    const dt = engine.timestep(p);
    for (const x of inputs) {
      const step = (run: Live, by: number) => {
        engine.applyInputs?.(run.state, x, p);
        engine.step(run.state, p, by, run.rng);
      };
      step(once, dt);
      step(often, dt);
      for (let i = 0; i < opts.steps; i++) step(often, i % 2 ? dt : dt / 2);
      step(often, dt / 2); // so that the last step is a half one, whatever opts.steps is
      const where = `seed ${seed}, params ${fmt(p)}, inputs ${fmt(x)}${fmtModel(model)}`;
      const diff = difference(
        engine,
        { state: often.state, params: p },
        { state: once.state, params: p },
        0,
        time,
        timeInHeader,
      );
      if (diff) problems.add(`steady: repeating a step changes the result: ${diff}`, where);
      if (JSON.stringify(often.rng.state()) !== drawn)
        problems.add('steady: a step draws from the random generator', where);
    }
  }
  return problems.list();
}
