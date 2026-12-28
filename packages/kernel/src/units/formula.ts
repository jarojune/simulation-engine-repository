/**
 * Dimensional analysis of typed formulas (curriculum 0.1): "is v = √(k_B T / m) dimensionally
 * valid?". The same dimension algebra that checks every registry equation, applied to a
 * formula a learner types or picks.
 *
 * Grammar (plain text, not LaTeX):
 *   formula := expr '=' expr
 *   expr    := term (('+' | '-') term)*
 *   term    := unary (('*' | '·' | '/') unary)*
 *   unary   := '-' unary | power
 *   power   := atom ('^' unary)?          exponent: a pure number
 *   atom    := number | name | name '(' expr ')' | '(' expr ')'
 * Functions: sqrt, exp, ln, log, sin, cos, tan. Names are symbols from the table you pass,
 * or constants (k_B, N_A, R, h, c, …), or `pi`.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import * as exact from '../numerics/exact.js';
import {
  type Dimension,
  DIMENSIONLESS,
  dimDiv,
  dimEquals,
  dimMul,
  dimPow,
  formatDimension,
  isDimensionless,
} from './dimension.js';
import { getConstant } from '../constants/constants.js';
import { requireQuantity } from '../quantities/quantities.js';

export class FormulaError extends Error {
  override name = 'FormulaError';
}

type Token = { t: 'num'; v: number } | { t: 'name'; v: string } | { t: 'op'; v: string };

function tokenize(text: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (/\s/.test(c)) {
      i++;
    } else if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i.exec(text.slice(i))!;
      out.push({ t: 'num', v: Number(m[0]) });
      i += m[0].length;
    } else if (/[A-Za-z_Ͱ-Ͽ]/.test(c)) {
      const m = /^[A-Za-z_Ͱ-Ͽ][A-Za-z0-9_Ͱ-Ͽ]*/.exec(text.slice(i))!;
      out.push({ t: 'name', v: m[0] });
      i += m[0].length;
    } else if ('+-*/^()=·×−'.includes(c)) {
      out.push({ t: 'op', v: c === '·' || c === '×' ? '*' : c === '−' ? '-' : c });
      i++;
    } else if (c === '√') {
      out.push({ t: 'name', v: 'sqrt' });
      i++;
    } else {
      throw new FormulaError(`Unexpected character "${c}"`);
    }
  }
  return out;
}

/** A sub-expression's dimension, and its numeric value when it is a pure number. */
interface Val {
  dim: Dimension;
  num?: number;
}

const FUNCTIONS = new Set(['sqrt', 'exp', 'ln', 'log', 'sin', 'cos', 'tan']);

export type SymbolTable = Readonly<Record<string, Dimension>>;

class Parser {
  private i = 0;
  constructor(
    private readonly tokens: Token[],
    private readonly symbols: SymbolTable,
  ) {}

  private peek(): Token | undefined {
    return this.tokens[this.i];
  }
  private isOp(v: string): boolean {
    const t = this.peek();
    return t?.t === 'op' && t.v === v;
  }
  private expectOp(v: string): void {
    if (!this.isOp(v)) throw new FormulaError(`Expected "${v}"`);
    this.i++;
  }
  get done(): boolean {
    return this.i >= this.tokens.length;
  }

  expr(): Val {
    let a = this.term();
    while (this.isOp('+') || this.isOp('-')) {
      const op = (this.tokens[this.i++] as { v: string }).v;
      const b = this.term();
      if (!dimEquals(a.dim, b.dim))
        throw new FormulaError(
          `Cannot ${op === '+' ? 'add' : 'subtract'} ${describe(b.dim)} ${op === '+' ? 'to' : 'from'} ${describe(a.dim)}`,
        );
      a = {
        dim: a.dim,
        ...(a.num !== undefined && b.num !== undefined
          ? { num: op === '+' ? a.num + b.num : a.num - b.num }
          : {}),
      };
    }
    return a;
  }

  private term(): Val {
    let a = this.unary();
    while (this.isOp('*') || this.isOp('/')) {
      const op = (this.tokens[this.i++] as { v: string }).v;
      const b = this.unary();
      const num =
        a.num !== undefined && b.num !== undefined
          ? op === '*'
            ? a.num * b.num
            : a.num / b.num
          : undefined;
      a = {
        dim: op === '*' ? dimMul(a.dim, b.dim) : dimDiv(a.dim, b.dim),
        ...(num !== undefined ? { num } : {}),
      };
    }
    return a;
  }

  private unary(): Val {
    if (this.isOp('-')) {
      this.i++;
      const v = this.unary();
      return { dim: v.dim, ...(v.num !== undefined ? { num: -v.num } : {}) };
    }
    return this.power();
  }

  private power(): Val {
    const base = this.atom();
    if (!this.isOp('^')) return base;
    this.i++;
    const exp = this.unary();
    if (!isDimensionless(exp.dim)) throw new FormulaError('An exponent must be a pure number');
    if (exp.num === undefined) {
      if (!isDimensionless(base.dim))
        throw new FormulaError(
          `${describe(base.dim)} raised to a variable power has no fixed dimension`,
        );
      return { dim: DIMENSIONLESS };
    }
    return {
      dim: dimPow(base.dim, exp.num),
      ...(base.num !== undefined ? { num: exact.pow(base.num, exp.num) } : {}),
    };
  }

  private atom(): Val {
    const t = this.tokens[this.i++];
    if (!t) throw new FormulaError('The formula ends too soon');
    if (t.t === 'num') return { dim: DIMENSIONLESS, num: t.v };
    if (t.t === 'op') {
      if (t.v !== '(') throw new FormulaError(`Unexpected "${t.v}"`);
      const v = this.expr();
      this.expectOp(')');
      return v;
    }
    if (FUNCTIONS.has(t.v)) {
      this.expectOp('(');
      const arg = this.expr();
      this.expectOp(')');
      if (t.v === 'sqrt')
        return {
          dim: dimPow(arg.dim, 0.5),
          ...(arg.num !== undefined ? { num: Math.sqrt(arg.num) } : {}),
        };
      if (!isDimensionless(arg.dim))
        throw new FormulaError(
          `${t.v}() needs a pure number, but its argument is ${describe(arg.dim)}`,
        );
      return { dim: DIMENSIONLESS };
    }
    if (t.v === 'pi' || t.v === 'π') return { dim: DIMENSIONLESS, num: Math.PI };
    const sym = this.symbols[t.v];
    if (sym) return { dim: sym };
    const c = getConstant(t.v);
    if (c) return { dim: c.dimension };
    throw new FormulaError(`Unknown symbol "${t.v}"`);
  }
}

function describe(d: Dimension): string {
  return isDimensionless(d) ? 'a pure number' : `something in ${formatDimension(d)}`;
}

/** Dimension of an expression (no "="). Throws FormulaError if it is inconsistent. */
export function dimensionOf(expr: string, symbols: SymbolTable = {}): Dimension {
  const p = new Parser(tokenize(expr), symbols);
  const v = p.expr();
  if (!p.done) throw new FormulaError('Unexpected text after the expression');
  return v.dim;
}

export interface FormulaCheck {
  /** True if both sides are consistent and have the same dimension. */
  valid: boolean;
  /** Dimensions of each side (when they could be worked out). */
  lhs?: Dimension;
  rhs?: Dimension;
  /** Plain-language reason. */
  message: string;
}

/** Check a formula "lhs = rhs" for dimensional consistency. */
export function checkFormula(formula: string, symbols: SymbolTable = {}): FormulaCheck {
  const sides = formula.split('=');
  if (sides.length !== 2) return { valid: false, message: 'Write one "=" between two sides.' };
  let lhs: Dimension;
  let rhs: Dimension;
  try {
    lhs = dimensionOf(sides[0]!, symbols);
  } catch (e) {
    return { valid: false, message: `Left side: ${(e as Error).message}.` };
  }
  try {
    rhs = dimensionOf(sides[1]!, symbols);
  } catch (e) {
    return { valid: false, lhs, message: `Right side: ${(e as Error).message}.` };
  }
  if (dimEquals(lhs, rhs))
    return {
      valid: true,
      lhs,
      rhs,
      message: `Both sides are ${isDimensionless(lhs) ? 'pure numbers' : `in ${formatDimension(lhs)}`}.`,
    };
  return {
    valid: false,
    lhs,
    rhs,
    message: `The left side is in ${formatDimension(lhs)} but the right side is in ${formatDimension(rhs)}.`,
  };
}

/** Build a symbol table from quantity ids: { v: 'v', T: 'T', m: 'm' }. */
export function quantitySymbols(map: Readonly<Record<string, string>>): SymbolTable {
  return Object.fromEntries(
    Object.entries(map).map(([name, id]) => [name, requireQuantity(id).dimension]),
  );
}

export interface DimensionPuzzle {
  formula: string;
  /** Variable name → quantity id. */
  symbols: Readonly<Record<string, string>>;
  /** What each symbol means, for the learner. */
  legend: string;
  valid: boolean;
  /** Why, in a sentence (shown after answering). */
  explanation: string;
}

/**
 * The "is this formula dimensionally valid?" game (curriculum 0.1). Every verdict is checked
 * against `checkFormula` by a test, so the game cannot teach a wrong answer.
 */
export const DIMENSION_PUZZLES: readonly DimensionPuzzle[] = [
  {
    formula: 'v = sqrt(k_B * T / m)',
    symbols: { v: 'v', T: 'T', m: 'm' },
    legend: 'v speed, T temperature, m mass, k_B Boltzmann constant (J/K)',
    valid: true,
    explanation: 'k_B·T is an energy (kg·m²/s²); divided by a mass it is a speed squared.',
  },
  {
    formula: 'v = k_B * T / m',
    symbols: { v: 'v', T: 'T', m: 'm' },
    legend: 'v speed, T temperature, m mass, k_B Boltzmann constant (J/K)',
    valid: false,
    explanation: 'k_B·T/m is a speed squared (m²/s²), not a speed: a square root is missing.',
  },
  {
    formula: 'Ek = 1/2 * m * v^2',
    symbols: { Ek: 'Ek', m: 'm', v: 'v' },
    legend: 'E_k kinetic energy, m mass, v speed',
    valid: true,
    explanation: 'kg × (m/s)² = kg·m²/s², which is a joule.',
  },
  {
    formula: 'p = m * v^2',
    symbols: { p: 'p', m: 'm', v: 'v' },
    legend: 'p momentum, m mass, v speed',
    valid: false,
    explanation: 'Momentum is kg·m/s; m·v² is kg·m²/s², an energy.',
  },
  {
    formula: 'P * V = N * k_B * T',
    symbols: { P: 'P', V: 'V', N: 'N', T: 'T' },
    legend: 'P pressure, V volume, N number of particles, T temperature',
    valid: true,
    explanation: 'Pressure × volume is (N/m²)·m³ = N·m, an energy, and so is k_B·T.',
  },
  {
    formula: 'P = N * k_B * T / V^2',
    symbols: { P: 'P', V: 'V', N: 'N', T: 'T' },
    legend: 'P pressure, V volume, N number of particles, T temperature',
    valid: false,
    explanation: 'Energy per m⁶ is not a pressure; energy per m³ is.',
  },
  {
    formula: 'F = J / t',
    symbols: { F: 'F', J: 'J', t: 't' },
    legend: 'F force, J impulse (N·s), t time',
    valid: true,
    explanation: 'N·s divided by s is N.',
  },
  {
    formula: 'x = exp(-t)',
    symbols: { x: 'N', t: 't' },
    legend: 'x a count, t time',
    valid: false,
    explanation:
      'The exponent must be a pure number; a time in seconds is not. exp(−t/τ) would be.',
  },
  {
    formula: 'v = L / t + a * t',
    symbols: { v: 'v', L: 'L', t: 't', a: 'v2' },
    legend: 'v speed, L length, t time, a a speed squared (m²/s²)',
    valid: false,
    explanation: 'L/t is a speed but a·t is m²/s; you cannot add them.',
  },
  {
    formula: 'P = 2 * Ek / (3 * V) * N',
    symbols: { P: 'P', Ek: 'Ek', V: 'V', N: 'N' },
    legend: 'P pressure, E_k mean kinetic energy per particle, V volume, N number of particles',
    valid: true,
    explanation:
      'Energy per volume is a pressure (J/m³ = N/m²); numbers like 2/3 carry no dimension.',
  },
];
