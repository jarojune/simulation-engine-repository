/**
 * Static checks of a v2 engine's manifest against itself and the engine's v1 members: what can
 * be checked without running the engine. The conformance suite in @simengr/verify runs these
 * first, then checks the declarations against behaviour.
 */

import { getQuantity } from '../quantities/quantities.js';
import { BASE_UNITS, type Dimension, dim, dimEquals, formatDimension } from '../units/dimension.js';
import { parseUnit, type Unit } from '../units/units.js';
import { clampParams, defaultParams } from './engine.js';
import type { ParamSpec } from './engine.js';
import type { EngineV2, EnvelopeRange } from './engine-v2.js';
import { checkJsonSchema, parsePointer, resolvePointer, validateJson } from './json-schema.js';
import type { Measures } from './measures.js';
import { checkSnapshotLayout } from './snapshot-layout.js';

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const PRESET_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Problems with an engine's manifest, each as one sentence. Empty when the manifest is
 * consistent.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any engine, whatever its type parameters
export function checkManifest(engine: EngineV2<any, any, any, any, any>): string[] {
  const out: string[] = [];
  const m = engine.manifest;
  const params = engine.params as Readonly<Record<string, ParamSpec>>;

  if (m.id !== engine.id) out.push(`manifest id "${m.id}" differs from engine id "${engine.id}"`);
  if (m.contract !== '2') out.push(`contract is "${String(m.contract)}", not "2"`);
  if (!SEMVER.test(m.version)) out.push(`version "${m.version}" is not semver`);
  if (!m.model.trim()) out.push('model is empty');
  if (m.timeUnit !== undefined && !m.timeUnit.trim()) out.push('timeUnit is empty');

  // Steady engines (ADR 0031): nothing they declare may need time to pass.
  if (m.steady !== undefined) {
    if (m.steady !== true) out.push('steady is not true: omit it for an engine that runs in time');
    if (m.timeUnit !== undefined)
      out.push('steady: timeUnit names a unit of time it does not have');
    for (const o of m.observables) {
      if (o.kind !== 'instant')
        out.push(`steady: observable "${o.key}" is ${o.kind}, which needs time to pass`);
      if (o.se) out.push(`steady: observable "${o.key}" has se, but there is nothing to average`);
    }
    for (const l of m.ledgers ?? [])
      if (l.tolerance.class === 'order')
        out.push(`steady: ledger "${l.id}" is of class order, but no timestep sets its residual`);
  }

  const measures = (where: string, x: Measures) => {
    if (x.quantity !== undefined) {
      if (!getQuantity(x.quantity)) out.push(`${where}: unknown quantity "${x.quantity}"`);
    } else if (x.dimension !== undefined) {
      for (const [b, e] of Object.entries(x.dimension))
        if (!(BASE_UNITS as readonly string[]).includes(b) || !Number.isFinite(e))
          out.push(`${where}: dimension has "${b}: ${e}"`);
    } else out.push(`${where}: declares neither a quantity nor a dimension`);
    if (x.unit !== undefined) unitNames(where, x);
  };

  /** A unit names the SI unit of the declared dimension: the right dimension, no scale. */
  const unitNames = (where: string, x: Measures) => {
    const name = x.unit!;
    if (x.quantity !== undefined) {
      out.push(`${where}: unit "${name}" given with quantity "${x.quantity}", which names its own`);
      return;
    }
    let u: Unit;
    try {
      u = parseUnit(name);
    } catch {
      out.push(`${where}: unit "${name}" is not a unit the kernel knows`);
      return;
    }
    const want = dimOf(x);
    if (want && !dimEquals(u.dimension, want))
      out.push(
        `${where}: unit "${name}" is ${formatDimension(u.dimension)}, but it declares ${formatDimension(want)}`,
      );
    else if (u.factor !== 1 || u.offset !== 0)
      out.push(`${where}: unit "${name}" is not SI: the value is SI, so name its SI unit`);
  };

  /** The dimension a declaration implies, when it names a known quantity or a valid dimension. */
  const dimOf = (x: Measures): Dimension | undefined => {
    if (x.quantity !== undefined) return getQuantity(x.quantity)?.dimension;
    if (x.dimension === undefined) return undefined;
    const valid = Object.entries(x.dimension).every(
      ([b, e]) => (BASE_UNITS as readonly string[]).includes(b) && Number.isFinite(e),
    );
    return valid ? dim(x.dimension) : undefined;
  };
  /** Units against dimensions: a declaration must agree with a quantity it is tied to. */
  const sameDimension = (where: string, x: Measures, quantityId: string, why: string) => {
    const want = getQuantity(quantityId)?.dimension;
    const got = dimOf(x);
    if (want && got && !dimEquals(want, got))
      out.push(
        `${where}: ${why} "${quantityId}" (${formatDimension(want)}), but it declares ${formatDimension(got)}`,
      );
  };

  // Observables.
  const obs = new Map(m.observables.map((o) => [o.key, o]));
  const seenObs = new Set<string>();
  for (const o of m.observables) {
    const where = `observable "${o.key}"`;
    if (seenObs.has(o.key)) out.push(`${where} is declared twice`);
    seenObs.add(o.key);
    if (o.key.endsWith('.se'))
      out.push(`${where}: declare standard errors with se: true on "${o.key.slice(0, -3)}"`);
    measures(where, o);
    if (o.keyIsQuantity === false) {
      if (!getQuantity(o.key))
        out.push(`${where}: keyIsQuantity is false, but no registry quantity has this key`);
    } else sameDimension(where, o, o.key, 'its key names the quantity');
    if (o.kind === 'interval' && !engine.measure)
      out.push(`${where} is an interval measurement, but the engine has no measure()`);
    if (o.se && o.kind === 'cumulative')
      out.push(`${where} is cumulative, so it is never averaged and has no standard error`);
    if (o.nanWhen !== undefined && !o.nanWhen.trim()) out.push(`${where}: nanWhen is empty`);
    if (o.relevantWhen) {
      const spec = params[o.relevantWhen.key];
      if (!spec)
        out.push(
          `${where} is relevant when param "${o.relevantWhen.key}", which the engine does not have`,
        );
      else if (o.relevantWhen.values.length === 0)
        out.push(`${where}: relevantWhen lists no values`);
      else
        for (const v of o.relevantWhen.values)
          if (!(v >= spec.min && v <= spec.max))
            out.push(
              `${where}: relevantWhen value ${v} is outside param "${o.relevantWhen.key}"'s range [${spec.min}, ${spec.max}]`,
            );
    }
  }
  const cumulative = new Set(engine.cumulative ?? []);
  for (const o of m.observables) {
    if (o.kind === 'cumulative' && !cumulative.has(o.key))
      out.push(`observable "${o.key}" is cumulative, but not in engine.cumulative`);
  }
  for (const k of cumulative) {
    const o = obs.get(k);
    if (!o) out.push(`engine.cumulative lists "${k}", which is not a declared observable`);
    else if (o.kind !== 'cumulative')
      out.push(`engine.cumulative lists "${k}", but its kind is "${o.kind}"`);
  }

  // Inputs.
  const inputs = new Map((m.inputs ?? []).map((i) => [i.key, i]));
  const seenIn = new Set<string>();
  for (const i of m.inputs ?? []) {
    const where = `input "${i.key}"`;
    if (seenIn.has(i.key)) out.push(`${where} is declared twice`);
    seenIn.add(i.key);
    measures(where, i);
    if (!(i.min <= i.default && i.default <= i.max))
      out.push(`${where}: default ${i.default} is not in [${i.min}, ${i.max}]`);
    if (i.param !== undefined) {
      const spec = params[i.param];
      if (!spec) out.push(`${where} mirrors param "${i.param}", which the engine does not have`);
      else if (spec.quantity !== undefined)
        sameDimension(where, i, spec.quantity, `it mirrors param "${i.param}", which is a`);
    }
  }
  if (inputs.size && !engine.applyInputs)
    out.push('inputs are declared, but there is no applyInputs()');
  if (!inputs.size && engine.applyInputs)
    out.push('applyInputs() exists, but no inputs are declared');

  // Restorable state (P4-D3): both members or neither.
  if (engine.save && !engine.restore) out.push('save() exists, but there is no restore()');
  if (engine.restore && !engine.save) out.push('restore() exists, but there is no save()');

  // Ledgers.
  const seenLedger = new Set<string>();
  for (const l of m.ledgers ?? []) {
    const where = `ledger "${l.id}"`;
    if (seenLedger.has(l.id)) out.push(`${where} is declared twice`);
    seenLedger.add(l.id);
    if (!obs.has(l.residual))
      out.push(`${where}: residual "${l.residual}" is not a declared observable`);
    for (const f of l.flows) {
      const o = obs.get(f);
      if (!o) out.push(`${where}: flow "${f}" is not a declared observable`);
      else if (o.kind !== 'cumulative') out.push(`${where}: flow "${f}" is not cumulative`);
    }
    const t = l.tolerance;
    if (!(t.bound > 0)) out.push(`${where}: bound ${t.bound} is not positive`);
    if (t.class === 'order' && !(t.order > 0))
      out.push(`${where}: order ${t.order} is not positive`);
    if (t.class === 'solver' && t.param !== undefined) {
      const spec = params[t.param];
      if (!spec) out.push(`${where}: tolerance param "${t.param}" does not exist`);
      else if (!(spec.min > 0))
        out.push(
          `${where}: tolerance param "${t.param}" can be ${spec.min}, but a convergence tolerance is positive`,
        );
    }
    if (t.scale !== undefined && !obs.has(t.scale))
      out.push(`${where}: scale "${t.scale}" is not a declared observable`);
    if (l.note !== undefined && !l.note.trim()) out.push(`${where}: note is empty`);
  }

  // Snapshot.
  if (m.snapshot) {
    for (const p of checkSnapshotLayout(m.snapshot)) out.push(`snapshot layout: ${p}`);
    for (const f of m.snapshot.header)
      if (f.quantity !== undefined || f.dimension !== undefined)
        measures(`snapshot field "${f.key}"`, f as Measures);
    if (!engine.snapshot) out.push('a snapshot layout is declared, but there is no snapshot()');
  } else if (engine.snapshot) out.push('snapshot() exists, but no snapshot layout is declared');

  // Envelope.
  const range = (where: string, r: EnvelopeRange, lo: number, hi: number) => {
    const vals = 'values' in r ? r.values : [r.min, r.max];
    if ('min' in r && !(r.min <= r.max)) out.push(`${where}: min ${r.min} is above max ${r.max}`);
    if ('values' in r && vals.length === 0) out.push(`${where}: no values`);
    for (const v of vals)
      if (!(v >= lo && v <= hi))
        out.push(`${where}: ${v} is outside the declared range [${lo}, ${hi}]`);
  };
  for (const [k, r] of Object.entries(m.envelope.params ?? {})) {
    const spec = params[k];
    if (!spec) out.push(`envelope: param "${k}" does not exist`);
    else range(`envelope param "${k}"`, r, spec.min, spec.max);
  }
  for (const [k, r] of Object.entries(m.envelope.inputs ?? {})) {
    const spec = inputs.get(k);
    if (!spec) out.push(`envelope: input "${k}" is not declared`);
    else range(`envelope input "${k}"`, r, spec.min, spec.max);
  }

  // Structured model (ADR 0027).
  const mi = m.modelInput;
  const examples = mi?.examples ?? [];
  if (mi) {
    if (!mi.description.trim()) out.push('modelInput: description is empty');
    const schemaProblems = checkJsonSchema(mi.schema);
    for (const p of schemaProblems) out.push(`modelInput schema: ${p}`);
    if (!examples.length) out.push('modelInput: no example models (the first is the default)');
    const seenEx = new Set<string>();
    for (const ex of examples) {
      const where = `example model "${ex.id}"`;
      if (seenEx.has(ex.id)) out.push(`${where} is declared twice`);
      seenEx.add(ex.id);
      if (!PRESET_ID.test(ex.id))
        out.push(`${where}: id is not lower-case words joined by hyphens`);
      if (!ex.label.trim()) out.push(`${where}: label is empty`);
      if (!schemaProblems.length)
        for (const p of validateJson(mi.schema, ex.model).slice(0, 5))
          out.push(`${where} does not match the schema: ${p}`);
    }
  }
  for (const [pointer, r] of Object.entries(m.envelope.model ?? {})) {
    const where = `envelope model "${pointer}"`;
    if (!mi) {
      out.push(`${where}: the engine takes no model`);
      continue;
    }
    if (!parsePointer(pointer)) {
      out.push(`${where}: not a JSON pointer`);
      continue;
    }
    range(where, r, -Infinity, Infinity);
    if (
      !examples.some((ex) =>
        resolvePointer(ex.model, pointer).some((h) => typeof h.value === 'number'),
      )
    )
      out.push(`${where} reaches no number in any example model`);
  }

  // Per-element results (ADR 0027).
  const results = m.results ?? [];
  const seenResult = new Set<string>();
  for (const r of results) {
    const where = `result "${r.key}"`;
    if (seenResult.has(r.key)) out.push(`${where} is declared twice`);
    seenResult.add(r.key);
    measures(where, r);
    if (r.label !== undefined && !r.label.trim()) out.push(`${where}: label is empty`);
    if (r.of === undefined) continue;
    if (!mi) out.push(`${where} is sized by the model at "${r.of}", but the engine takes no model`);
    else if (!parsePointer(r.of) || r.of.split('/').includes('*'))
      out.push(`${where}: of "${r.of}" is not a JSON pointer to one array`);
    else
      for (const ex of examples) {
        const hit = resolvePointer(ex.model, r.of);
        if (hit.length !== 1 || !Array.isArray(hit[0]!.value))
          out.push(`${where}: of "${r.of}" is not an array in example model "${ex.id}"`);
      }
  }
  if (results.length && !engine.results)
    out.push('results are declared, but there is no results()');
  if (!results.length && engine.results) out.push('results() exists, but no results are declared');

  // Cost and references.
  const [lo, hi] = m.cost.ns;
  if (!(lo > 0 && lo <= hi))
    out.push(`cost: ns range [${lo}, ${hi}] is not positive and increasing`);
  if (!m.cost.per.trim()) out.push('cost: per is empty');
  if (!ISO_DATE.test(m.cost.measured))
    out.push(`cost: measured "${m.cost.measured}" is not a date`);
  const seenRef = new Set<string>();
  for (const c of m.references) {
    if (seenRef.has(c.key)) out.push(`reference "${c.key}" is cited twice`);
    seenRef.add(c.key);
  }

  // Presets.
  const seenPreset = new Set<string>();
  for (const pr of m.presets ?? []) {
    const where = `preset "${pr.id}"`;
    if (seenPreset.has(pr.id)) out.push(`${where} is declared twice`);
    seenPreset.add(pr.id);
    if (!PRESET_ID.test(pr.id)) out.push(`${where}: id is not lower-case words joined by hyphens`);
    if (!pr.label.trim()) out.push(`${where}: label is empty`);
    if (pr.model !== undefined) {
      if (!mi) out.push(`${where} names model "${pr.model}", but the engine takes no model`);
      else if (!examples.some((ex) => ex.id === pr.model))
        out.push(`${where}: model "${pr.model}" is not an example model`);
    }
    for (const [k, v] of Object.entries(pr.params)) {
      if (!params[k]) {
        out.push(`${where}: param "${k}" does not exist`);
        continue;
      }
      const clamped = clampParams(params, { ...defaultParams(params), [k]: v })[k];
      if (!Object.is(clamped, v))
        out.push(
          `${where}: param "${k}" = ${v} is not a value it accepts (it would become ${clamped})`,
        );
    }
  }

  return out;
}
