/**
 * What a page's live demo shows, worked out from the engine alone (P3-D11): controls from its
 * params and inputs, its presets, button actions, readouts of its observables, the
 * observables its strip charts follow, and the snapshot arrays that are grids. Nothing here is
 * specific to an engine, and nothing touches the DOM, so the tests check it in Node.
 */

import {
  type EngineV2,
  exampleModel,
  isRelevant,
  type JsonValue,
  type ObservableSpec,
  type ParamSpec,
  type Preset,
} from '@simengr/kernel';
import { paramDisplay, unitOf } from '../format.ts';
import { type Campbell, campbellOf } from './campbell.ts';
import { type Network, networkOf } from './network.ts';
import { type Span, spanOf } from './span.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any engine, whatever its type parameters
export type DemoEngine = EngineV2<any, any, any, any, any>;

export type Values = Record<string, number>;

/** One control: a select for a param with options, otherwise a number in its display unit. */
export interface Control {
  readonly key: string;
  readonly label: string;
  /** 'param' changes go through `setParams`; 'input' changes through `setInputs`, live. */
  readonly target: 'param' | 'input';
  readonly options?: readonly { readonly value: number; readonly label: string }[];
  /** Range and step in the display unit. */
  readonly min: number;
  readonly max: number;
  readonly step: number | 'any';
  readonly unit: string;
  readonly toDisplay: (si: number) => number;
  readonly fromDisplay: (shown: number) => number;
  /** For a param: whether it matters for the others' current values. */
  readonly relevant: (params: Readonly<Values>) => boolean;
}

export interface Readout {
  readonly key: string;
  readonly label: string;
  readonly unit: string;
  readonly kind: ObservableSpec['kind'];
  /** The demo shows a running mean with its standard error (declared `se: true`). */
  readonly se: boolean;
}

/** A snapshot array laid out as a grid: `width × height` single numbers, row by row. */
export interface Grid {
  readonly key: string;
  readonly width: string;
  readonly height: string;
  readonly description?: string;
}

export interface DemoSpec {
  readonly id: string;
  readonly title: string;
  /** What one step is, for the speed control: 'step', or the manifest's `timeUnit`. */
  readonly stepName: string;
  /**
   * The engine is steady (ADR 0031): the demo steps it once after each change, and shows no play
   * button, speed, time or strip charts.
   */
  readonly steady: boolean;
  readonly presets: readonly Preset[];
  readonly params: readonly Control[];
  readonly inputs: readonly Control[];
  /** Actions that take no arguments, as buttons. */
  readonly actions: readonly { readonly name: string; readonly label: string }[];
  readonly readouts: readonly Readout[];
  /** Observables the strip charts follow, at most `MAX_CHARTS`; none for a steady engine. */
  readonly charts: readonly Readout[];
  readonly grids: readonly Grid[];
  /** The network in the snapshot, if it holds one (network.ts). */
  readonly network: Network | null;
  /** The span in the snapshot, if it holds one (span.ts). */
  readonly span: Span | null;
  /** The Campbell diagram in the snapshot, if it holds one (campbell.ts). */
  readonly campbell: Campbell | null;
}

/** Strip charts per page: one per observable, since their units differ. */
export const MAX_CHARTS = 4;

/** "equalSpeeds" → "Equal speeds". */
export function actionLabel(name: string): string {
  const words = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * The model a preset runs on (ADR 0027): the example it names, or the first; undefined for an
 * engine that takes none.
 */
export function presetModel(engine: DemoEngine, preset: Preset | undefined): JsonValue | undefined {
  const { manifest } = engine;
  const named = preset?.model === undefined ? undefined : exampleModel(manifest, preset.model);
  return (named ?? manifest.modelInput?.examples[0])?.model;
}

function paramControl(key: string, spec: ParamSpec): Control {
  const { unit, toDisplay, fromDisplay } = paramDisplay(spec);
  const lo = toDisplay(spec.min);
  const hi = toDisplay(spec.max);
  return {
    key,
    label: spec.label ?? key,
    target: 'param',
    ...(spec.options && { options: spec.options.map((o) => ({ ...o })) }),
    min: Math.min(lo, hi),
    max: Math.max(lo, hi),
    step: spec.integer ? 1 : spec.step !== undefined ? toDisplay(spec.step) - toDisplay(0) : 'any',
    unit,
    toDisplay,
    fromDisplay,
    relevant: (params) => isRelevant(spec, params),
  };
}

export function demoSpec(engine: DemoEngine): DemoSpec {
  const m = engine.manifest;
  const params = engine.params as Readonly<Record<string, ParamSpec>>;
  const inputs = m.inputs ?? [];
  // A param that an input mirrors is set live through the input instead.
  const mirrored = new Set(inputs.map((i) => i.param).filter((k) => k !== undefined));

  const inputControls: Control[] = inputs.map((i) => {
    const param = i.param !== undefined ? params[i.param] : undefined;
    // An input that sets a param reads in the param's display unit, as on the datasheet.
    if (param && param.quantity === i.quantity)
      return { ...paramControl(i.key, { ...param, min: i.min, max: i.max }), target: 'input' };
    return {
      key: i.key,
      label: i.label ?? i.key,
      target: 'input',
      min: i.min,
      max: i.max,
      step: 'any',
      unit: unitOf(i),
      toDisplay: (v) => v,
      fromDisplay: (v) => v,
      relevant: () => true,
    };
  });

  const readouts: Readout[] = m.observables
    .filter((o) => o.key !== 't')
    .map((o) => ({
      key: o.key,
      label: o.label ?? o.key,
      unit: unitOf(o),
      kind: o.kind,
      se: o.se === true,
    }));
  const span = spanOf(m);
  // A drawn span moves, so its deflection and velocity are followed before the averages.
  const moving = readouts.filter((r) => span?.motion.some((f) => f.key === r.key));
  const withSe = [...moving, ...readouts.filter((r) => r.se && !moving.includes(r))];
  const steady = m.steady === true;
  const charts = steady
    ? []
    : (withSe.length ? withSe : readouts.filter((r) => r.kind !== 'cumulative')).slice(
        0,
        MAX_CHARTS,
      );

  const campbell = campbellOf(m);
  const grids: Grid[] = (m.snapshot?.arrays ?? [])
    .filter((a) => !campbell?.arrays.includes(a.key))
    .filter((a) => Array.isArray(a.count) && a.count.length === 2 && (a.fields?.length ?? 1) === 1)
    .map((a) => {
      const [width, height] = a.count as readonly [string, string];
      return { key: a.key, width, height, ...(a.description && { description: a.description }) };
    });

  return {
    id: engine.id,
    title: engine.title,
    stepName: m.timeUnit ?? 'step',
    steady,
    presets: m.presets ?? [],
    params: Object.entries(params)
      .filter(([k]) => !mirrored.has(k))
      .map(([k, spec]) => paramControl(k, spec)),
    inputs: inputControls,
    // An action that declares no `args` parameter takes none: a button. Heat Grid's paint
    // takes a brush's cell and is left to thermo-explore's own view.
    actions: Object.entries(engine.actions ?? {})
      .filter(([, fn]) => (fn as (...a: unknown[]) => unknown).length < 4)
      .map(([name]) => ({ name, label: actionLabel(name) })),
    readouts,
    charts,
    grids,
    network: networkOf(m),
    span,
    campbell,
  };
}

/** A live value for a readout: `digits` significant figures (4), a power of ten when far from 1. */
export function short(x: number | undefined, digits = 4): string {
  if (x === undefined || Number.isNaN(x)) return '—';
  if (!Number.isFinite(x)) return x > 0 ? '∞' : '−∞';
  if (x === 0) return '0';
  const a = Math.abs(x);
  const s =
    a >= 1e-3 && a < 1e5
      ? String(Number(x.toPrecision(digits)))
      : (() => {
          const [mant, e] = x.toExponential(digits - 1).split('e') as [string, string];
          return `${Number(mant)} × 10${toSuperscript(String(Number(e)))}`;
        })();
  return s.replace(/^-/, '−');
}

const SUPERSCRIPT: Readonly<Record<string, string>> = {
  '-': '⁻',
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
};
const toSuperscript = (s: string) =>
  s
    .split('')
    .map((c) => SUPERSCRIPT[c] ?? c)
    .join('');
