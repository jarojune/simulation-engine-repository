/**
 * Units: SI internally, display units at the edges (architecture §D8).
 *
 * A unit maps a value to SI by `si = value * factor + offset`. Only the temperature
 * scales °C and °F have an offset; they are "affine" units and may not appear inside
 * compound units like J/(kg·°C). For temperature *differences* use K.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import * as exact from '../numerics/exact.js';
import {
  type Dimension,
  DIM,
  dim,
  dimDiv,
  dimEquals,
  dimMul,
  dimPow,
  formatDimension,
} from './dimension.js';

export interface Unit {
  readonly symbol: string;
  readonly dimension: Dimension;
  /** Multiply by this to get SI. */
  readonly factor: number;
  /** Add this after multiplying to get SI (affine temperature scales only). */
  readonly offset: number;
}

function unit(symbol: string, dimension: Dimension, factor = 1, offset = 0): Unit {
  return { symbol, dimension, factor, offset };
}

/** Standard atmosphere and other exact defining values (SI Brochure, 9th ed.). */
const ATM = 101_325;
const CALORIE = 4.184; // thermochemical calorie
const ELECTRONVOLT = 1.602_176_634e-19; // exact: elementary charge × 1 V
const DALTON = 1.660_539_068_92e-27; // CODATA 2022 atomic mass constant

/** Units that accept SI prefixes (k, M, m, µ, …). */
const PREFIXABLE: readonly Unit[] = [
  unit('m', DIM.length),
  unit('g', DIM.mass, 1e-3),
  unit('s', DIM.time),
  unit('K', DIM.temperature),
  unit('mol', DIM.amount),
  unit('N', DIM.force),
  unit('Pa', DIM.pressure),
  unit('J', DIM.energy),
  unit('W', DIM.power),
  unit('L', DIM.volume, 1e-3),
  unit('bar', DIM.pressure, 1e5),
  unit('eV', DIM.energy, ELECTRONVOLT),
  unit('cal', DIM.energy, CALORIE),
  unit('Wh', DIM.energy, 3600),
  unit('A', dim({ A: 1 })),
  unit('T', DIM.magneticField),
];

/** Units that do not take prefixes. */
const PLAIN: readonly Unit[] = [
  unit('1', DIM.none),
  unit('%', DIM.none, 0.01),
  unit('bit', DIM.none),
  unit('min', DIM.time, 60),
  unit('h', DIM.time, 3600),
  unit('°C', DIM.temperature, 1, 273.15),
  unit('°F', DIM.temperature, 5 / 9, 273.15 - (32 * 5) / 9),
  unit('atm', DIM.pressure, ATM),
  unit('Torr', DIM.pressure, ATM / 760),
  unit('mmHg', DIM.pressure, 133.322_387_415),
  unit('psi', DIM.pressure, 6_894.757_293_168),
  unit('u', DIM.mass, DALTON),
  unit('Da', DIM.mass, DALTON),
  unit('Å', DIM.length, 1e-10),
  // US customary, exact by definition (international yard and pound, 1959)
  unit('in', DIM.length, 0.0254),
  unit('ft', DIM.length, 0.3048),
  unit('mi', DIM.length, 1609.344),
  unit('lb', DIM.mass, 0.453_592_37),
  unit('mph', DIM.speed, 1609.344 / 3600),
];

const PREFIXES: Readonly<Record<string, number>> = {
  T: 1e12,
  G: 1e9,
  M: 1e6,
  k: 1e3,
  h: 1e2,
  da: 1e1,
  d: 1e-1,
  c: 1e-2,
  m: 1e-3,
  µ: 1e-6,
  μ: 1e-6, // Greek mu (U+03BC) as well as micro sign (U+00B5)
  u: 1e-6,
  n: 1e-9,
  p: 1e-12,
  f: 1e-15,
  a: 1e-18,
  z: 1e-21,
};

const PLAIN_BY_SYMBOL = new Map(PLAIN.map((u) => [u.symbol, u]));
const PREFIXABLE_BY_SYMBOL = new Map(PREFIXABLE.map((u) => [u.symbol, u]));

/** Look up a single unit symbol, e.g. "kPa", "°C", "mL", "atm". */
export function lookupUnit(symbol: string): Unit | undefined {
  const exact = PLAIN_BY_SYMBOL.get(symbol) ?? PREFIXABLE_BY_SYMBOL.get(symbol);
  if (exact) return exact;
  for (const [prefix, f] of Object.entries(PREFIXES)) {
    if (!symbol.startsWith(prefix)) continue;
    const base = PREFIXABLE_BY_SYMBOL.get(symbol.slice(prefix.length));
    if (base) return unit(symbol, base.dimension, base.factor * f);
  }
  return undefined;
}

export class UnitError extends Error {
  override name = 'UnitError';
}

/**
 * Parse a unit expression such as "kPa", "m^3", "J/(mol·K)", "kg m^-1 s^-2", "W/m²".
 * Multiplication: "·", "*", "." or whitespace. Division: "/". Powers: "^n" or superscripts.
 */
export function parseUnit(expr: string): Unit {
  const src = normaliseSuperscripts(expr.trim());
  if (src === '' || src === '1') return unit('1', DIM.none);
  const affine = PLAIN_BY_SYMBOL.get(src);
  if (affine && affine.offset !== 0) return affine;

  let pos = 0;
  const peek = () => src[pos];
  const skipSpace = () => {
    while (pos < src.length && src[pos] === ' ') pos++;
  };

  function parseProduct(): Unit {
    let acc = parseFactor();
    for (;;) {
      const save = pos;
      skipSpace();
      const c = peek();
      if (c === '/') {
        pos++;
        skipSpace();
        acc = combine(acc, parseFactor(), -1);
      } else if (c === '*' || c === '·' || c === '.' || c === '⋅') {
        pos++;
        skipSpace();
        acc = combine(acc, parseFactor(), 1);
      } else if (c !== undefined && c !== ')' && pos > save) {
        // implicit multiplication by whitespace
        acc = combine(acc, parseFactor(), 1);
      } else {
        pos = save;
        return acc;
      }
    }
  }

  function parseFactor(): Unit {
    skipSpace();
    let base: Unit;
    if (peek() === '(') {
      pos++;
      base = parseProduct();
      skipSpace();
      if (peek() !== ')') throw new UnitError(`Expected ")" in unit "${expr}"`);
      pos++;
    } else {
      const m = /^[A-Za-zµμÅ°%]+/.exec(src.slice(pos));
      if (!m) throw new UnitError(`Unexpected "${src.slice(pos)}" in unit "${expr}"`);
      pos += m[0].length;
      const u = lookupUnit(m[0]);
      if (!u) throw new UnitError(`Unknown unit "${m[0]}"`);
      if (u.offset !== 0) {
        throw new UnitError(
          `"${u.symbol}" is an affine temperature scale and cannot be combined with other units; use K for temperature differences.`,
        );
      }
      base = u;
    }
    if (peek() === '^') {
      pos++;
      const m = /^\(?-?\d+(\.\d+)?\)?/.exec(src.slice(pos));
      if (!m) throw new UnitError(`Bad exponent in unit "${expr}"`);
      pos += m[0].length;
      const p = Number(m[0].replace(/[()]/g, ''));
      base = unit(base.symbol, dimPow(base.dimension, p), exact.pow(base.factor, p));
    }
    return base;
  }

  const result = parseProduct();
  skipSpace();
  if (pos !== src.length) throw new UnitError(`Could not parse unit "${expr}"`);
  return { ...result, symbol: expr.trim() };
}

function combine(a: Unit, b: Unit, sign: 1 | -1): Unit {
  return unit(
    '',
    sign === 1 ? dimMul(a.dimension, b.dimension) : dimDiv(a.dimension, b.dimension),
    sign === 1 ? a.factor * b.factor : a.factor / b.factor,
  );
}

function normaliseSuperscripts(s: string): string {
  const map: Record<string, string> = {
    '⁻': '-',
    '⁰': '0',
    '¹': '1',
    '²': '2',
    '³': '3',
    '⁴': '4',
    '⁵': '5',
    '⁶': '6',
    '⁷': '7',
    '⁸': '8',
    '⁹': '9',
  };
  return s.replace(
    /[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+/g,
    (run) =>
      '^' +
      run
        .split('')
        .map((c) => map[c])
        .join(''),
  );
}

function asUnit(u: Unit | string): Unit {
  return typeof u === 'string' ? parseUnit(u) : u;
}

/** Convert a value in `u` to SI. */
export function toSI(value: number, u: Unit | string): number {
  const unitObj = asUnit(u);
  return value * unitObj.factor + unitObj.offset;
}

/** Convert an SI value to `u`. */
export function fromSI(value: number, u: Unit | string): number {
  const unitObj = asUnit(u);
  return (value - unitObj.offset) / unitObj.factor;
}

/** Convert between two units of the same dimension. */
export function convert(value: number, from: Unit | string, to: Unit | string): number {
  const f = asUnit(from);
  const t = asUnit(to);
  if (!dimEquals(f.dimension, t.dimension)) {
    throw new UnitError(
      `Cannot convert ${f.symbol} (${formatDimension(f.dimension)}) to ${t.symbol} (${formatDimension(t.dimension)})`,
    );
  }
  return fromSI(toSI(value, f), t);
}

export interface ParsedQuantity {
  /** Value in SI. */
  readonly si: number;
  readonly value: number;
  readonly unit: Unit;
}

/**
 * Parse a number with an optional unit, e.g. "233 kPa", "2.33 bar", "1.2e5 Pa", "27 °C",
 * "300K", "8.314 J/(mol·K)". Used for checking learners' answers.
 */
export function parseQuantity(text: string, expected?: Dimension): ParsedQuantity {
  const m =
    /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)\s*(?:[×x]\s*10\^?([-+]?\d+))?\s*(.*?)\s*$/.exec(
      text.replace(/−/g, '-'),
    );
  if (!m) throw new UnitError(`Could not read a number from "${text}"`);
  let value = Number(m[1]);
  if (m[2] !== undefined) value *= exact.pow(10, Number(m[2]));
  const u = parseUnit(m[3] ?? '');
  if (expected && !dimEquals(u.dimension, expected)) {
    throw new UnitError(
      `Expected a quantity with dimension ${formatDimension(expected)}, got ${formatDimension(u.dimension)}`,
    );
  }
  return { si: toSI(value, u), value, unit: u };
}
