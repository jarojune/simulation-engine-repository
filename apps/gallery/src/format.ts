/**
 * Formatting for datasheet values: units from quantity ids and dimensions, numbers, ranges
 * and ledger tolerances. Pure, so the tests can check it without building the site.
 */

import {
  dim,
  type EnvelopeRange,
  formatDimension,
  fromSI,
  toSI,
  getQuantity,
  type LedgerTolerance,
  type DimensionSpec,
  type ParamSpec,
} from '@simengr/kernel';

/**
 * A declared measure, or a param: a param's `unit` is a display unit, but a param never has a
 * `dimension`, so `unitOf` reads it only through its quantity.
 */
type MeasureLike = {
  readonly quantity?: string;
  readonly dimension?: DimensionSpec;
  readonly unit?: string;
};

/**
 * The SI unit of a declared measure: the quantity's unit, the unit the engine names, or the
 * dimension in base units.
 */
export function unitOf(m: MeasureLike | undefined): string {
  if (m?.quantity !== undefined) {
    const u = getQuantity(m.quantity)?.siUnit ?? '';
    return u === '1' ? '' : u; // a count or a ratio: no unit
  }
  if (m?.dimension !== undefined) {
    // The engine names the SI unit (J for an energy residual, W/m per metre of depth); the
    // dimension alone cannot, so it shows in base units otherwise.
    if (m.unit !== undefined) return m.unit === '1' ? '' : m.unit;
    const d = formatDimension(dim(m.dimension));
    return d === '1' ? '' : d;
  }
  return '';
}

/**
 * What a declared measure is: the registry quantity's name, or 'pure number'. Empty for an
 * engine-specific dimension, whose unit (in base units) says it all: a dimension alone cannot
 * name a quantity (J/m and N share one).
 */
export function measureOf(m: MeasureLike | undefined): string {
  if (m?.quantity !== undefined) return getQuantity(m.quantity)?.name ?? m.quantity;
  if (m?.dimension !== undefined && formatDimension(dim(m.dimension)) === '1') return 'pure number';
  return '';
}

const SUPERSCRIPT: Record<string, string> = {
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

/**
 * A number for a datasheet: at most six significant figures (373.15 stays 373.15), with a
 * power of ten written out (5.77 × 10⁻¹⁵) when it is very large or very small. Integers up to
 * 10⁶ stay as written.
 */
export function num(x: number): string {
  return unsignedNum(x).replace(/^-/, '−');
}

function unsignedNum(x: number): string {
  if (!Number.isFinite(x)) return String(x);
  if (x === 0) return '0';
  if (Number.isInteger(x) && Math.abs(x) < 1e6) return String(x);
  const a = Math.abs(x);
  if (a >= 1e-3 && a < 1e6) return String(Number(x.toPrecision(6)));
  const [m, e] = x.toExponential(2).split('e') as [string, string];
  const mant = String(Number(m));
  const exp = String(Number(e))
    .split('')
    .map((c) => SUPERSCRIPT[c] ?? c)
    .join('');
  return mant === '1' ? `10${exp}` : mant === '-1' ? `-10${exp}` : `${mant} × 10${exp}`;
}

/** A value with its unit, if it has one. */
export function withUnit(x: number, unit: string): string {
  return unit ? `${num(x)} ${unit}` : num(x);
}

export function rangeText(r: EnvelopeRange, unit = ''): string {
  if ('values' in r) return `one of ${r.values.map((v) => withUnit(v, unit)).join(', ')}`;
  return `${num(r.min)} to ${withUnit(r.max, unit)}`;
}

/**
 * A param's display unit and how to convert to it. Params are SI (D8); `unit` is the unit the
 * controls show, e.g. cm for a length in metres.
 */
function paramUnit(spec: ParamSpec | undefined): [string, (si: number) => number] {
  const si = unitOf(spec);
  // A pure number's unit is '1' (as the kernel writes it), which reads as no unit at all.
  if (!spec?.unit || spec.unit === si || (spec.unit === '1' && si === '')) return [si, (v) => v];
  const unit = spec.unit;
  return [unit, (v) => fromSI(v, unit)];
}

/** How a param value reads: an option's label, or the number in the param's display unit. */
export function paramValue(spec: ParamSpec | undefined, value: number): string {
  const option = spec?.options?.find((o) => o.value === value);
  if (option) return option.label;
  const [unit, to] = paramUnit(spec);
  return withUnit(to(value), unit);
}

/** A param range (its own, or an envelope's) in the param's display unit. */
export function paramRange(spec: ParamSpec | undefined, r: EnvelopeRange): string {
  const [unit, to] = paramUnit(spec);
  if ('values' in r) return rangeText({ values: r.values.map(to) }, unit);
  return rangeText({ min: to(r.min), max: to(r.max) }, unit);
}

/** A param's display unit. */
export const paramUnitText = (spec: ParamSpec | undefined) => paramUnit(spec)[0];

/** A param's display unit, and conversions between SI and it, for controls. */
export function paramDisplay(spec: ParamSpec | undefined): {
  readonly unit: string;
  readonly toDisplay: (si: number) => number;
  readonly fromDisplay: (shown: number) => number;
} {
  const [unit, toDisplay] = paramUnit(spec);
  const converts = spec?.unit !== undefined && unit === spec.unit && unit !== unitOf(spec);
  return { unit, toDisplay, fromDisplay: converts ? (v) => toSI(v, unit) : (v) => v };
}

/** A ledger tolerance in words, with the residual's unit. */
export function toleranceText(t: LedgerTolerance, residualUnit: string): string {
  if (t.class === 'solver') {
    const factors = [...(t.param ? [t.param] : []), ...(t.scale ? [`|${t.scale}|`] : [])];
    const limit = factors.length
      ? `${num(t.bound)} × ${factors.join(' × ')}`
      : withUnit(t.bound, residualUnit);
    return `solver tolerance: |residual| ≤ ${limit} when the solve stops`;
  }
  const bound = t.scale ? `${num(t.bound)} × |${t.scale}|` : withUnit(t.bound, residualUnit);
  if (t.class === 'rounding') return `rounding error: |residual| ≤ ${bound}`;
  return `order ${t.order} in the timestep: |residual| ≤ ${bound} at the engine’s own timestep`;
}
