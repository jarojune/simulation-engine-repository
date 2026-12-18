/**
 * A small JSON Schema checker, for the subset of JSON Schema (draft 2020-12) that engine
 * manifests use to describe a structured model (phase 5, P5-D5; ADR 0027). The packages may
 * not import a validator, and a manifest needs far less than the whole standard.
 *
 * The subset: `type` (one name or a list), `properties`, `required`, `additionalProperties`,
 * `items`, `minItems`, `maxItems`, `minimum`, `maximum`, `exclusiveMinimum`,
 * `exclusiveMaximum`, `minLength`, `maxLength`, `pattern`, `enum`, `const`, `anyOf`, and
 * `$ref` to `#/$defs/<name>`, with `$defs` and `$schema` at the root. `title`, `description`
 * and `$comment` are annotations. Any other keyword is refused by `checkJsonSchema`, so a
 * manifest cannot rely on a rule this checker would silently skip.
 *
 * Also JSON pointers (RFC 6901), with `*` standing for every element of an array or every
 * value of an object, for the envelope's ranges over a model and the results' lengths.
 */

/** A JSON value: what a structured model is. Numbers are finite. */
export type JsonValue =
  null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/** The JSON Schema subset `checkJsonSchema` accepts. */
export interface JsonSchema {
  readonly $schema?: string;
  readonly $defs?: Readonly<Record<string, JsonSchema>>;
  readonly $ref?: string;
  readonly $comment?: string;
  readonly title?: string;
  readonly description?: string;
  readonly type?: JsonTypeName | readonly JsonTypeName[];
  readonly properties?: Readonly<Record<string, JsonSchema>>;
  readonly required?: readonly string[];
  readonly additionalProperties?: boolean | JsonSchema;
  readonly items?: JsonSchema;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly exclusiveMinimum?: number;
  readonly exclusiveMaximum?: number;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: string;
  readonly enum?: readonly JsonValue[];
  readonly const?: JsonValue;
  readonly anyOf?: readonly JsonSchema[];
}

export type JsonTypeName =
  'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null';

const TYPES: readonly string[] = [
  'object',
  'array',
  'string',
  'number',
  'integer',
  'boolean',
  'null',
];
const ANNOTATIONS = new Set(['title', 'description', '$comment']);
const KEYWORDS = new Set([
  ...ANNOTATIONS,
  'type',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'minItems',
  'maxItems',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minLength',
  'maxLength',
  'pattern',
  'enum',
  'const',
  'anyOf',
  '$ref',
]);
const ROOT_ONLY = new Set(['$schema', '$defs']);
const REF = /^#\/\$defs\/([^/]+)$/;

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

const count = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= 0;

/**
 * Problems with a schema, each as one sentence: keywords outside the subset, values of the
 * wrong kind, `$ref`s to definitions that do not exist. Empty when `validateJson` can use it.
 */
export function checkJsonSchema(schema: unknown): string[] {
  const out: string[] = [];
  if (!isObject(schema)) return ['the schema is not an object'];
  const defs = schema.$defs;
  if (defs !== undefined && !isObject(defs)) out.push('$defs is not an object');
  const defNames = new Set(isObject(defs) ? Object.keys(defs) : []);
  if (schema.$schema !== undefined && typeof schema.$schema !== 'string')
    out.push('$schema is not a string');

  const walk = (s: unknown, at: string, root: boolean) => {
    const where = at || 'the root';
    if (!isObject(s)) {
      out.push(`${where}: a schema must be an object`);
      return;
    }
    for (const k of Object.keys(s))
      if (!KEYWORDS.has(k) && !(root && ROOT_ONLY.has(k)))
        out.push(
          `${where}: "${k}" is not in the JSON Schema subset the kernel checks${ROOT_ONLY.has(k) ? ' (only at the root)' : ''}`,
        );
    for (const k of ANNOTATIONS)
      if (s[k] !== undefined && typeof s[k] !== 'string')
        out.push(`${where}: ${k} is not a string`);
    if (s.$ref !== undefined) {
      const m = typeof s.$ref === 'string' ? REF.exec(s.$ref) : null;
      if (!m) out.push(`${where}: $ref must be "#/$defs/<name>"`);
      else if (!defNames.has(m[1]!))
        out.push(`${where}: $ref "${String(s.$ref)}" has no definition`);
    }
    if (s.type !== undefined) {
      const names = Array.isArray(s.type) ? s.type : [s.type];
      if (!names.length) out.push(`${where}: type lists no types`);
      for (const t of names)
        if (typeof t !== 'string' || !TYPES.includes(t))
          out.push(`${where}: type "${String(t)}" is not a JSON Schema type`);
    }
    if (s.properties !== undefined) {
      if (!isObject(s.properties)) out.push(`${where}: properties is not an object`);
      else
        for (const [k, sub] of Object.entries(s.properties))
          walk(sub, `${at}/properties/${k}`, false);
    }
    if (s.required !== undefined) {
      if (!Array.isArray(s.required) || s.required.some((r) => typeof r !== 'string'))
        out.push(`${where}: required is not a list of names`);
      else if (isObject(s.properties))
        for (const r of s.required as string[])
          if (!(r in s.properties)) out.push(`${where}: required "${r}" is not a property`);
    }
    if (s.additionalProperties !== undefined && typeof s.additionalProperties !== 'boolean')
      walk(s.additionalProperties, `${at}/additionalProperties`, false);
    if (s.items !== undefined) walk(s.items, `${at}/items`, false);
    if (s.anyOf !== undefined) {
      if (!Array.isArray(s.anyOf) || !s.anyOf.length) out.push(`${where}: anyOf lists no schemas`);
      else s.anyOf.forEach((sub, i) => walk(sub, `${at}/anyOf/${i}`, false));
    }
    for (const k of ['minItems', 'maxItems', 'minLength', 'maxLength'])
      if (s[k] !== undefined && !count(s[k])) out.push(`${where}: ${k} is not a whole number ≥ 0`);
    for (const k of ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum'])
      if (s[k] !== undefined && !(typeof s[k] === 'number' && Number.isFinite(s[k])))
        out.push(`${where}: ${k} is not a finite number`);
    if (s.pattern !== undefined) {
      if (typeof s.pattern !== 'string') out.push(`${where}: pattern is not a string`);
      else
        try {
          new RegExp(s.pattern, 'u');
        } catch {
          out.push(`${where}: pattern "${s.pattern}" is not a regular expression`);
        }
    }
    if (s.enum !== undefined && (!Array.isArray(s.enum) || !s.enum.length))
      out.push(`${where}: enum lists no values`);
  };

  walk(schema, '', true);
  if (isObject(defs)) for (const [k, sub] of Object.entries(defs)) walk(sub, `/$defs/${k}`, false);
  return out;
}

function typeOf(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number') return Number.isFinite(v) ? 'number' : 'non-finite number';
  return typeof v;
}

function matchesType(t: string, v: unknown): boolean {
  switch (t) {
    case 'integer':
      return typeof v === 'number' && Number.isInteger(v);
    case 'number':
      return typeof v === 'number' && Number.isFinite(v);
    default:
      return typeOf(v) === t;
  }
}

/** Two JSON values equal as JSON (object keys in any order). */
export function jsonEquals(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((x, i) => jsonEquals(x, b[i]));
  if (isObject(a) && isObject(b)) {
    const ka = Object.keys(a);
    return (
      ka.length === Object.keys(b).length &&
      ka.every((k) => Object.hasOwn(b, k) && jsonEquals(a[k], b[k]))
    );
  }
  return false;
}

/**
 * Where a value breaks a schema, each as one sentence that starts with the JSON pointer of the
 * value concerned. Empty when the value is valid. The schema must pass `checkJsonSchema`.
 * Values that are not JSON (undefined, functions, NaN, infinities) are never valid.
 */
export function validateJson(schema: JsonSchema, value: unknown): string[] {
  const out: string[] = [];
  const defs = schema.$defs ?? {};

  const check = (s: JsonSchema, v: unknown, at: string, sink: string[]) => {
    const where = at || '/';
    if (s.$ref !== undefined) {
      const sub = defs[REF.exec(s.$ref)?.[1] ?? ''];
      if (sub) check(sub, v, at, sink);
    }
    const kind = typeOf(v);
    if (!['null', 'boolean', 'number', 'string', 'array', 'object'].includes(kind)) {
      sink.push(`${where}: ${kind} is not a JSON value`);
      return;
    }
    if (s.type !== undefined) {
      const names = typeof s.type === 'string' ? [s.type] : s.type;
      if (!names.some((t) => matchesType(t, v))) {
        sink.push(`${where}: ${kind} where ${names.join(' or ')} belongs`);
        return;
      }
    }
    if (s.const !== undefined && !jsonEquals(s.const, v))
      sink.push(`${where}: must be ${JSON.stringify(s.const)}`);
    if (s.enum !== undefined && !s.enum.some((e) => jsonEquals(e, v)))
      sink.push(`${where}: must be one of ${s.enum.map((e) => JSON.stringify(e)).join(', ')}`);
    if (typeof v === 'number') {
      if (s.minimum !== undefined && !(v >= s.minimum))
        sink.push(`${where}: ${v} is below the minimum ${s.minimum}`);
      if (s.maximum !== undefined && !(v <= s.maximum))
        sink.push(`${where}: ${v} is above the maximum ${s.maximum}`);
      if (s.exclusiveMinimum !== undefined && !(v > s.exclusiveMinimum))
        sink.push(`${where}: ${v} is not above ${s.exclusiveMinimum}`);
      if (s.exclusiveMaximum !== undefined && !(v < s.exclusiveMaximum))
        sink.push(`${where}: ${v} is not below ${s.exclusiveMaximum}`);
    }
    if (typeof v === 'string') {
      const n = [...v].length;
      if (s.minLength !== undefined && n < s.minLength)
        sink.push(`${where}: shorter than ${s.minLength} characters`);
      if (s.maxLength !== undefined && n > s.maxLength)
        sink.push(`${where}: longer than ${s.maxLength} characters`);
      if (s.pattern !== undefined && !new RegExp(s.pattern, 'u').test(v))
        sink.push(`${where}: "${v}" does not match ${s.pattern}`);
    }
    if (Array.isArray(v)) {
      if (s.minItems !== undefined && v.length < s.minItems)
        sink.push(`${where}: fewer than ${s.minItems} items`);
      if (s.maxItems !== undefined && v.length > s.maxItems)
        sink.push(`${where}: more than ${s.maxItems} items`);
      if (s.items) v.forEach((x, i) => check(s.items!, x, `${at}/${i}`, sink));
    }
    if (isObject(v)) {
      for (const r of s.required ?? [])
        if (!Object.hasOwn(v, r)) sink.push(`${where}: "${r}" is missing`);
      for (const [k, x] of Object.entries(v)) {
        const path = `${at}/${escapePointer(k)}`;
        const sub = s.properties?.[k];
        if (sub) check(sub, x, path, sink);
        else if (s.additionalProperties === false) sink.push(`${path}: "${k}" is not allowed here`);
        else if (typeof s.additionalProperties === 'object')
          check(s.additionalProperties, x, path, sink);
      }
    }
    if (s.anyOf) {
      const failures = s.anyOf.map((sub) => {
        const own: string[] = [];
        check(sub, v, at, own);
        return own;
      });
      if (failures.every((f) => f.length))
        sink.push(`${where}: matches none of anyOf (first: ${failures[0]![0]})`);
    }
  };

  check(schema, value, '', out);
  return out;
}

/** A key as one segment of a JSON pointer. */
export function escapePointer(key: string): string {
  return key.replace(/~/g, '~0').replace(/\//g, '~1');
}

/** The segments of a JSON pointer ('' is the whole value), or undefined if it is not one. */
export function parsePointer(pointer: string): string[] | undefined {
  if (pointer === '') return [];
  if (!pointer.startsWith('/')) return undefined;
  return pointer
    .slice(1)
    .split('/')
    .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
}

/**
 * Every value a pointer reaches, with its concrete pointer. A segment `*` stands for every
 * element of an array or every value of an object (a key that is itself `*` cannot be named).
 * Paths that do not exist reach nothing.
 */
export function resolvePointer(
  value: unknown,
  pointer: string,
): { readonly pointer: string; readonly value: unknown }[] {
  const segments = parsePointer(pointer);
  if (!segments) return [];
  let found: { pointer: string; value: unknown }[] = [{ pointer: '', value }];
  for (const seg of segments) {
    const next: { pointer: string; value: unknown }[] = [];
    for (const { pointer: p, value: v } of found) {
      if (seg === '*') {
        if (Array.isArray(v)) v.forEach((x, i) => next.push({ pointer: `${p}/${i}`, value: x }));
        else if (isObject(v))
          for (const [k, x] of Object.entries(v))
            next.push({ pointer: `${p}/${escapePointer(k)}`, value: x });
      } else if (Array.isArray(v)) {
        if (/^(0|[1-9]\d*)$/.test(seg) && Number(seg) < v.length)
          next.push({ pointer: `${p}/${seg}`, value: v[Number(seg)] });
      } else if (isObject(v) && Object.hasOwn(v, seg))
        next.push({ pointer: `${p}/${escapePointer(seg)}`, value: v[seg] });
    }
    found = next;
  }
  return found;
}
