/**
 * Engine contract v2 (docs/concept.md, "Engine contract v2"; ADR 0011). v2 adds declarations
 * around the v1 hot path: a v2 engine is still a valid v1 `Engine`, so hosts written for v1
 * run it unchanged.
 *
 * The manifest is plain data (strings, numbers, arrays and objects, no functions), so it can
 * be serialised to JSON, rendered by the gallery and read by hosts in other languages.
 */

import type { Engine, Observables } from './engine.js';
import type { Measures } from './measures.js';
import type { SnapshotLayout } from './snapshot-layout.js';

export type { Measures } from './measures.js';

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
   * The engine also reports a standard error for this observable, as the separate number
   * `<key>.se` in the same output, in the same unit (P2-D4, concept E8). Numbers, not
   * objects, so `measure` stays allocation-free.
   */
  readonly se?: boolean;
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
 *
 * `bound` holds at the engine's own timestep, anywhere in the envelope. It is in the
 * residual's SI unit, or, with `scale`, relative to the magnitude of that observable.
 */
export type LedgerTolerance =
  | { readonly class: 'rounding'; readonly bound: number; readonly scale?: string }
  | {
      readonly class: 'order';
      readonly order: number;
      readonly bound: number;
      readonly scale?: string;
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
}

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
}

/**
 * - `out-of-envelope`: a param or input is outside the verified envelope.
 * - `ledger-drift`: a ledger residual is past its tolerance.
 * - `heavy-substepping`: a step takes many internal substeps, so it is slow.
 * Engines may add their own codes.
 */
export type DiagnosticCode =
  'out-of-envelope' | 'ledger-drift' | 'heavy-substepping' | (string & {});

/** Something a host should know about the current run. */
export interface Diagnostic {
  readonly code: DiagnosticCode;
  readonly severity: 'info' | 'warning' | 'error';
  readonly message: string;
  /** The param, input or observable concerned, if one is. */
  readonly key?: string;
}

/**
 * A v1 engine with a manifest, live inputs and diagnostics (P2-D2). The v1 members keep
 * their meaning, so hosts written for v1 run a v2 engine unchanged.
 */
export interface EngineV2<
  P extends Record<string, number>,
  I extends Record<string, number>,
  S,
  O extends Observables = Observables,
> extends Engine<P, S, O> {
  readonly manifest: EngineManifest;
  /**
   * Apply live inputs to a running state, before a step. Never forces a fresh `init`, and
   * must not allocate. `params` are the run's current params; where an input has the same
   * key as a param (P2-D3), the input's value wins.
   */
  applyInputs?(state: S, inputs: I, params: P): void;
  /** Problems a host should know about: outside the envelope, ledger drift, heavy substepping. */
  diagnostics?(state: S, params: P): Diagnostic[];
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
 * The params and inputs outside the manifest's envelope, as `out-of-envelope` warnings. An
 * engine's `diagnostics` can start from this.
 */
export function envelopeDiagnostics(
  manifest: EngineManifest,
  params: Readonly<Record<string, number>>,
  inputs: Readonly<Record<string, number>> = {},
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
  return out;
}
