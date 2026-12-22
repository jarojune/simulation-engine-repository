/**
 * Engine contract v2 (docs/concept.md, "Engine contract v2"; ADR 0011). v2 adds declarations
 * around the v1 hot path: a v2 engine is still a valid v1 `Engine`, so hosts written for v1
 * run it unchanged.
 *
 * The manifest is plain data (strings, numbers, arrays and objects, no functions), so it can
 * be serialised to JSON, rendered by the gallery and read by hosts in other languages.
 */

import type { Rng } from '../numerics/rng.js';
import type { Engine, Observables } from './engine.js';
import { type JsonSchema, type JsonValue, resolvePointer } from './json-schema.js';
import type { Measures } from './measures.js';
import type { SnapshotLayout } from './snapshot-layout.js';

export type { Measures } from './measures.js';
export type { JsonSchema, JsonValue } from './json-schema.js';

/**
 * - `instant`: a value of the current state, from `observe`.
 * - `interval`: a measurement between two observations, from `measure`.
 * - `cumulative`: a running total from `observe` (heat delivered, impulse), never averaged.
 *   These are the keys v1 lists in `Engine.cumulative`.
 */
export type ObservableKind = 'instant' | 'interval' | 'cumulative';

export type ObservableSpec = Measures & {
  /** The key in `observe` (or `measure`) output, in SI. */
  readonly key: string;
  readonly kind: ObservableKind;
  /**
   * Averages of this observable carry a block-averaged standard error, reported as the
   * separate number `<key>.se`, in the same unit (concept E8). The host's estimator computes
   * it from the time series (`Estimator` in @simengr/runtime), not the engine: a single
   * `observe` or `measure` has no standard error, so both return values only (P3-D3, amending
   * P2-D4). Only for `instant` and `interval` observables: cumulative totals are never averaged.
   */
  readonly se?: boolean;
  /**
   * The observable exists only while the param `key` has one of `values`; otherwise the output
   * omits it. Particle Lab's wall pressure needs walls: with periodic boundaries it is absent.
   */
  readonly relevantWhen?: { readonly key: string; readonly values: readonly number[] };
  /**
   * When the observable has no value although it is relevant, in words: then it is NaN. Piston
   * Lab's temperature of the right chamber is NaN while the gas is all in the left one. Hosts
   * read NaN as "no value" and leave it out of averages. Omitted: the value is always finite
   * where it is relevant, which the conformance suite checks.
   */
  readonly nanWhen?: string;
  /**
   * `false` when the key is the engine's own name and only shares an id with a registry
   * quantity: Monte Carlo's `m` is magnetisation per spin, not the particle mass `m`. Hosts then
   * do not match it to equations by key, and `checkManifest` does not require the quantity's
   * dimension. Omitted: a key that names a registry quantity measures that quantity.
   */
  readonly keyIsQuantity?: false;
  readonly label?: string;
  readonly description?: string;
};

/**
 * A number the host may change between steps without a fresh `init`: heater power, ambient
 * temperature, an external field.
 */
export type InputSpec = Measures & {
  readonly key: string;
  readonly min: number;
  readonly max: number;
  readonly default: number;
  readonly label?: string;
  readonly description?: string;
  /**
   * The parameter this input also exists as (P2-D3). While both exist, `applyInputs` with a
   * value followed by `step` must give bit-identical results to `reconfigure` to the same
   * value followed by `step`; the conformance suite checks it.
   */
  readonly param?: string;
};

/**
 * How closely a ledger must close.
 *
 * - `rounding`: the residual is zero up to floating-point rounding.
 * - `order`: the residual comes from the time integration and shrinks as dtᵒʳᵈᵉʳ.
 * - `solver`: the residual is what an iterative solve leaves when it stops at its convergence
 *   tolerance (P5-D6, ADR 0028): neither rounding nor a power of dt.
 *
 * `bound` holds at the engine's own timestep, anywhere in the envelope. It is in the
 * residual's SI unit, or, with `scale`, relative to the magnitude of that observable. For
 * class `solver` with `param`, `bound` is also multiplied by that param's value: the param is
 * the solver's convergence tolerance, so the residual allowed follows it.
 */
export type LedgerTolerance =
  | { readonly class: 'rounding'; readonly bound: number; readonly scale?: string }
  | {
      readonly class: 'order';
      readonly order: number;
      readonly bound: number;
      readonly scale?: string;
    }
  | {
      readonly class: 'solver';
      readonly bound: number;
      readonly scale?: string;
      /** The param that sets the solver's convergence tolerance, when the host may change it. */
      readonly param?: string;
    };

/**
 * A conserved total and the tallied flows that change it, e.g. the free cells' energy:
 * U − U₀ = Q_hot + Q_cold + Q_bnd. The engine reports the residual, total now minus total at
 * the start minus the flows, as an observable; the ledger closes when it stays within the
 * tolerance.
 */
export interface LedgerSpec {
  readonly id: string;
  /** The balance in words or symbols, for the datasheet: 'U − U₀ = Q_hot + Q_cold + Q_bnd'. */
  readonly equation: string;
  /** Observable holding the residual. */
  readonly residual: string;
  /** Cumulative observables tallying the flows that change the total. */
  readonly flows: readonly string[];
  readonly tolerance: LedgerTolerance;
  /**
   * A qualification of the tolerance that a host should show with the ledger, e.g. that its
   * order holds in one mode only: 'Order 2 with attraction off; with attraction on, the bound
   * alone applies.' Plain text, not empty.
   */
  readonly note?: string;
}

/** A range a claim was verified over, or the discrete values it was verified at. */
export type EnvelopeRange =
  { readonly min: number; readonly max: number } | { readonly values: readonly number[] };

/**
 * Where the verification claims hold. Often narrower than the param ranges: running outside
 * is allowed, but `diagnostics` flags it so a host can say the result is unverified.
 */
export interface Envelope {
  /** Params missing here are verified over their whole `ParamSpec` range. */
  readonly params?: Readonly<Record<string, EnvelopeRange>>;
  /** Inputs missing here are verified over their whole `InputSpec` range. */
  readonly inputs?: Readonly<Record<string, EnvelopeRange>>;
  /**
   * Ranges over numbers in the structured model (P5-D5, ADR 0027), keyed by JSON pointer, with
   * a segment `*` for every element (the diameter of every pipe: `/pipes`, `*`, `diameter`
   * joined by slashes). Numbers not named here are verified over what
   * the schema allows; what ranges cannot say (network size, no closed loops) goes in `notes`.
   */
  readonly model?: Readonly<Record<string, EnvelopeRange>>;
  /** Conditions that are not ranges, e.g. 'at most 50 substeps per step'. */
  readonly notes?: readonly string[];
}

/** Measured cost, for hosts budgeting a frame. Orders of magnitude, not a promise. */
export interface CostModel {
  /** What one unit of work is: 'step', 'cell × substep', 'particle × step'. */
  readonly per: string;
  /** Measured range for one unit, ns. */
  readonly ns: readonly [number, number];
  /** The machine and runtime it was measured on, e.g. 'Xeon 2.1 GHz, Node 22.23.5'. */
  readonly machine: string;
  /** ISO date of the measurement. */
  readonly measured: string;
  /** What else costs time: 'substeps grow with the most conductive material'. */
  readonly notes?: string;
}

/** A reference supporting the model, as a key into the shared bibliography. */
export interface Citation {
  readonly key: string;
  /** Where in the source: chapter, section, equation or table. */
  readonly locator?: string;
  /** What it supports: 'material properties', 'analytic solution for a Gaussian pulse'. */
  readonly supports?: string;
}

/**
 * A named starting point for demos, the gallery and tests: overrides of the default params.
 * The gallery shows an engine's presets, and the conformance suite runs each one.
 */
export interface Preset {
  /** Lower-case words joined by hyphens, unique within the engine: 'slab', 'block-in-air'. */
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  /** Overrides of the default params; each value must be one the param accepts as it is. */
  readonly params: Readonly<Record<string, number>>;
  /** The id of the example model to start from, for an engine with `modelInput`. Omitted: the first. */
  readonly model?: string;
}

/** A named model a host can start from (ADR 0027). */
export interface ModelExample {
  /** Lower-case words joined by hyphens, unique within the engine: 'two-reservoirs'. */
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  /** The model itself, valid against the schema. */
  readonly model: JsonValue;
}

/**
 * A structured model an engine takes beside its params (P5-D5, ADR 0027): a network, a
 * mechanism, a circuit. Plain JSON, checked against `schema` before `init`, and fixed for the
 * run: a different model is a new run.
 */
export interface ModelInputSpec {
  /** What a model is, in one line: 'A water network: junctions, reservoirs and pipes'. */
  readonly description: string;
  /** The JSON Schema the model must satisfy, in the subset `checkJsonSchema` accepts. */
  readonly schema: JsonSchema;
  /** Named example models; the first is the default, used when a host gives none. */
  readonly examples: readonly ModelExample[];
}

/**
 * One array of per-element results (P5-D5, ADR 0027): a number per element of the model, in
 * SI and in float64, such as the head at each junction.
 */
export type ResultSpec = Measures & {
  /** The key in `results` output: 'heads', 'flows'. */
  readonly key: string;
  /**
   * A JSON pointer to the array in the model whose elements these are, in the same order:
   * '/junctions'. Then the result has one number per element. Omitted: the engine sizes it
   * (by a param, say), and the length is the engine's to document.
   */
  readonly of?: string;
  readonly label?: string;
  readonly description?: string;
};

export interface EngineManifest {
  /** Same as `Engine.id`, e.g. 'heat-grid'. */
  readonly id: string;
  /** The engine package's version (semver). */
  readonly version: string;
  readonly contract: '2';
  /** The physics in one line: '2D finite-volume conduction, explicit, flux form'. */
  readonly model: string;
  readonly observables: readonly ObservableSpec[];
  readonly inputs?: readonly InputSpec[];
  readonly ledgers?: readonly LedgerSpec[];
  readonly snapshot?: SnapshotLayout;
  readonly envelope: Envelope;
  readonly cost: CostModel;
  readonly references: readonly Citation[];
  /** Named starting points (the gallery needs at least two). */
  readonly presets?: readonly Preset[];
  /**
   * The structured model the engine takes, if it takes one (P5-D5, ADR 0027). Not `model`,
   * which is the one-line description above.
   */
  readonly modelInput?: ModelInputSpec;
  /** Per-element results, if the engine has `results()` (P5-D5, ADR 0027). */
  readonly results?: readonly ResultSpec[];
  /**
   * What the timestep and the time observable `t` count, when that is not seconds of physical
   * time: 'sweep' for a Monte Carlo sweep of the lattice, 'hop attempt' for one exchange. A
   * host's `advance(n)` then means n of these. Omitted: seconds.
   */
  readonly timeUnit?: string;
  /**
   * Time means nothing to this engine (P6-D3, ADR 0031): a step evaluates it for the params,
   * inputs and model in effect, and repeating the step with those unchanged changes nothing but
   * `t`, bit for bit, whatever its `dt`. A host then takes one step after each change, offers no
   * play button, and averages nothing. Omitted: the engine runs in time.
   */
  readonly steady?: true;
}

/**
 * - `out-of-envelope`: a param or input is outside the verified envelope.
 * - `ledger-drift`: a ledger residual is past its tolerance.
 * - `heavy-substepping`: a step takes many internal substeps, so it is slow.
 * - `not-converged`: an iterative solve stopped before reaching its tolerance (ADR 0028).
 * Engines may add their own codes.
 */
export type DiagnosticCode =
  'out-of-envelope' | 'ledger-drift' | 'heavy-substepping' | 'not-converged' | (string & {});

/** Something a host should know about the current run. */
export interface Diagnostic {
  readonly code: DiagnosticCode;
  readonly severity: 'info' | 'warning' | 'error';
  readonly message: string;
  /**
   * The param, input or observable concerned, if one is; for a number in the model, its JSON
   * pointer.
   */
  readonly key?: string;
}

/**
 * A v1 engine with a manifest, live inputs and diagnostics (P2-D2). The v1 members keep
 * their meaning, so hosts written for v1 run a v2 engine unchanged.
 *
 * `snapshot` may reset buffers kept only for rendering (Particle Lab hands over the wall hits
 * since the last snapshot, then forgets them), but must not change anything `step`, `observe`
 * or `measure` computes: a host may take snapshots as often as it draws.
 */
export interface EngineV2<
  P extends Record<string, number>,
  I extends Record<string, number>,
  S,
  O extends Observables = Observables,
  M = JsonValue,
> extends Engine<P, S, O> {
  readonly manifest: EngineManifest;
  /**
   * As v1, plus the structured model for an engine that declares `modelInput` (ADR 0027): the
   * host has checked it against the schema, and it is frozen, so the engine may keep it. An
   * engine without `modelInput` is never given one.
   */
  init(params: P, rng: Rng, model?: M): S;
  /**
   * Per-element results, keyed as `manifest.results` declares them, in SI (ADR 0027). Must
   * not allocate or change the state: it returns the same record and arrays every call, kept
   * in the state and brought up to date by `step` (or by this call, in place).
   */
  results?(state: S): Readonly<Record<string, Float64Array>>;
  /**
   * Apply live inputs to a running state, before a step. Never forces a fresh `init`, and
   * must not allocate. `params` are the run's current params; where an input has the same
   * key as a param (P2-D3), the input's value wins. Applying the values already in effect
   * changes nothing, bit for bit, so a host may call it before every step.
   */
  applyInputs?(state: S, inputs: I, params: P): void;
  /** Problems a host should know about: outside the envelope, ledger drift, heavy substepping. */
  diagnostics?(state: S, params: P): Diagnostic[];
  /**
   * The run's state as numbers, so that a host can store it and `restore` it later (P4-D3).
   * The engine decides what its state is and how it is laid out (`packState` and `StateReader`
   * help); the generator's state is not part of it, since the host saves that beside it
   * (`rng.state()`). Everything `step`, `observe`, `measure` and `snapshot` read must come back
   * from it, including render buffers such as recent wall hits; scratch that `step` overwrites
   * before reading need not. Must not change the state. May allocate.
   */
  save?(state: S, params: P): Float64Array;
  /**
   * A state rebuilt from what `save` returned, under the params it was saved with. Stepping
   * it with the generator restored beside it gives the same numbers, bit for bit, as the run
   * that was saved: the conformance suite checks this at random steps. Throws if the data does
   * not match these params or this version's layout. The state does not share memory with
   * `data`. An engine has both `save` and `restore`, or neither. An engine with `modelInput`
   * is given the run's model too, which a host keeps beside the data (ADR 0027), and throws
   * if the data's sizes do not match it.
   */
  restore?(data: Float64Array, params: P, model?: M): S;
}

/** Whether an engine declares contract v2. */
export function isEngineV2<P extends Record<string, number>, S, O extends Observables>(
  engine: Engine<P, S, O>,
): engine is EngineV2<P, Record<string, number>, S, O> {
  const m = (engine as { manifest?: { contract?: unknown } }).manifest;
  return typeof m === 'object' && m !== null && m.contract === '2';
}

/** Default input values from a manifest. */
export function defaultInputs<I extends Record<string, number>>(manifest: EngineManifest): I {
  const out: Record<string, number> = {};
  for (const spec of manifest.inputs ?? []) out[spec.key] = spec.default;
  return out as I;
}

/** Clamp each input into its declared range; missing or non-finite values take the default. */
export function clampInputs<I extends Record<string, number>>(
  manifest: EngineManifest,
  values: Partial<I>,
): I {
  const out: Record<string, number> = {};
  for (const spec of manifest.inputs ?? []) {
    let v = values[spec.key as keyof I] as number | undefined;
    if (v === undefined || !Number.isFinite(v)) v = spec.default;
    out[spec.key] = Math.min(spec.max, Math.max(spec.min, v));
  }
  return out as I;
}

function inRange(r: EnvelopeRange, v: number): boolean {
  return 'values' in r ? r.values.includes(v) : v >= r.min && v <= r.max;
}

function describeRange(r: EnvelopeRange): string {
  return 'values' in r ? `one of ${r.values.join(', ')}` : `in [${r.min}, ${r.max}]`;
}

/**
 * The params, inputs and model numbers outside the manifest's envelope, as `out-of-envelope`
 * warnings. An engine's `diagnostics` can start from this. Allocates: call it from
 * `diagnostics`, not from `step`.
 */
export function envelopeDiagnostics(
  manifest: EngineManifest,
  params: Readonly<Record<string, number>>,
  inputs: Readonly<Record<string, number>> = {},
  model?: unknown,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  const check = (
    what: 'param' | 'input',
    ranges: Readonly<Record<string, EnvelopeRange>> | undefined,
    values: Readonly<Record<string, number>>,
  ) => {
    for (const [key, r] of Object.entries(ranges ?? {})) {
      const v = values[key];
      if (v === undefined || inRange(r, v)) continue;
      out.push({
        code: 'out-of-envelope',
        severity: 'warning',
        key,
        message: `${what} ${key} = ${v} is outside the verified envelope (${describeRange(r)}): results are unverified`,
      });
    }
  };
  check('param', manifest.envelope.params, params);
  check('input', manifest.envelope.inputs, inputs);
  if (model !== undefined)
    for (const [pointer, r] of Object.entries(manifest.envelope.model ?? {}))
      for (const hit of resolvePointer(model, pointer)) {
        const v = hit.value;
        if (typeof v !== 'number' || inRange(r, v)) continue;
        out.push({
          code: 'out-of-envelope',
          severity: 'warning',
          key: hit.pointer,
          message: `model ${hit.pointer} = ${v} is outside the verified envelope (${describeRange(r)}): results are unverified`,
        });
      }
  return out;
}
