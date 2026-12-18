import { describe, expect, it } from 'vitest';
import { createRng } from '../numerics/rng.js';
import { checkManifest } from './check-manifest.js';
import { type Observables, type ParamSchema, defaultParams } from './engine.js';
import { type EngineManifest, type EngineV2, envelopeDiagnostics } from './engine-v2.js';
import {
  type JsonSchema,
  checkJsonSchema,
  jsonEquals,
  parsePointer,
  resolvePointer,
  validateJson,
} from './json-schema.js';
import { checkModel, defaultModel, exampleModel, prepareModel, resultLengths } from './model.js';

// A small engine with a structured model (ADR 0027): tanks that drain at a rate set by a
// param, each from its own starting level. Results: the level in each tank.

const schema: JsonSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  required: ['tanks'],
  additionalProperties: false,
  properties: {
    tanks: { type: 'array', minItems: 1, maxItems: 100, items: { $ref: '#/$defs/tank' } },
    note: { type: 'string', maxLength: 40 },
  },
  $defs: {
    tank: {
      type: 'object',
      required: ['id', 'level'],
      additionalProperties: false,
      properties: {
        id: { type: 'string', pattern: '^[A-Za-z0-9_-]+$' },
        level: { type: 'number', minimum: 0, maximum: 100 },
        kind: { enum: ['open', 'closed'] },
      },
    },
  },
};

interface TankParams extends Record<string, number> {
  rate: number;
  tol: number;
}
interface Tanks {
  tanks: { id: string; level: number }[];
}
interface TankState {
  levels: Float64Array;
  out: Readonly<Record<string, Float64Array>>;
  t: number;
}

const params: ParamSchema<TankParams> = {
  rate: { key: 'rate', min: 0, max: 1, default: 0.1 },
  tol: { key: 'tol', min: 1e-12, max: 1e-3, default: 1e-8, scale: 'log' },
};

const manifest: EngineManifest = {
  id: 'tanks',
  version: '0.1.0',
  contract: '2',
  model: 'Tanks draining exponentially, each on its own',
  observables: [
    { key: 't', quantity: 't', kind: 'instant' },
    { key: 'residual', dimension: { m: 1 }, kind: 'instant' },
  ],
  ledgers: [
    {
      id: 'solve',
      equation: 'level − exact = 0',
      residual: 'residual',
      flows: [],
      tolerance: { class: 'solver', bound: 10, param: 'tol' },
    },
  ],
  envelope: { model: { '/tanks/*/level': { min: 0, max: 50 } } },
  cost: { per: 'tank × step', ns: [1, 10], machine: 'any', measured: '2026-12-18' },
  references: [],
  presets: [
    { id: 'one', label: 'One tank', params: {}, model: 'one-tank' },
    { id: 'two', label: 'Two tanks', params: { rate: 0.5 }, model: 'two-tanks' },
  ],
  modelInput: {
    description: 'A list of tanks, each with its starting level',
    schema,
    examples: [
      { id: 'one-tank', label: 'One tank', model: { tanks: [{ id: 'a', level: 10 }] } },
      {
        id: 'two-tanks',
        label: 'Two tanks',
        model: {
          tanks: [
            { id: 'a', level: 10 },
            { id: 'b', level: 20, kind: 'closed' },
          ],
        },
      },
    ],
  },
  results: [{ key: 'levels', of: '/tanks', dimension: { m: 1 }, label: 'Level' }],
};

const tanks: EngineV2<TankParams, Record<string, number>, TankState, Observables, Tanks> = {
  id: 'tanks',
  title: 'Tanks',
  params,
  manifest,
  init(_p, _rng, model) {
    const levels = Float64Array.from(model!.tanks, (t) => t.level);
    return { levels, out: { levels }, t: 0 };
  },
  timestep: () => 0.1,
  step(s, p, dt) {
    for (let i = 0; i < s.levels.length; i++) s.levels[i]! *= 1 - p.rate * dt;
    s.t += dt;
  },
  observe: (s) => ({ t: s.t, residual: 0 }),
  results: (s) => s.out,
};

describe('checkJsonSchema', () => {
  it('accepts the subset', () => {
    expect(checkJsonSchema(schema)).toEqual([]);
    expect(checkJsonSchema({ anyOf: [{ type: 'number' }, { const: 'x' }] })).toEqual([]);
  });

  it('refuses keywords outside the subset, wrong values and broken references', () => {
    expect(checkJsonSchema(3)).toEqual(['the schema is not an object']);
    expect(
      checkJsonSchema({
        type: 'object',
        properties: { a: { type: 'float' }, b: { oneOf: [] }, c: { $ref: '#/$defs/none' } },
        required: ['a', 'z'],
        items: { $defs: {} },
        minItems: -1,
        maximum: Number.NaN,
        pattern: '(',
        enum: [],
      }),
    ).toEqual([
      '/properties/a: type "float" is not a JSON Schema type',
      '/properties/b: "oneOf" is not in the JSON Schema subset the kernel checks',
      '/properties/c: $ref "#/$defs/none" has no definition',
      'the root: required "z" is not a property',
      '/items: "$defs" is not in the JSON Schema subset the kernel checks (only at the root)',
      'the root: minItems is not a whole number ≥ 0',
      'the root: maximum is not a finite number',
      'the root: pattern "(" is not a regular expression',
      'the root: enum lists no values',
    ]);
  });
});

describe('validateJson', () => {
  it('passes valid values', () => {
    for (const ex of manifest.modelInput!.examples)
      expect(validateJson(schema, ex.model)).toEqual([]);
  });

  it('reports each problem at its JSON pointer', () => {
    expect(
      validateJson(schema, {
        tanks: [{ id: 'a b', level: 200 }, { level: -1, kind: 'leaky', extra: 1 }, 'x'],
        note: 'n'.repeat(41),
        other: true,
      }),
    ).toEqual([
      '/tanks/0/id: "a b" does not match ^[A-Za-z0-9_-]+$',
      '/tanks/0/level: 200 is above the maximum 100',
      '/tanks/1: "id" is missing',
      '/tanks/1/level: -1 is below the minimum 0',
      '/tanks/1/kind: must be one of "open", "closed"',
      '/tanks/1/extra: "extra" is not allowed here',
      '/tanks/2: string where object belongs',
      '/note: longer than 40 characters',
      '/other: "other" is not allowed here',
    ]);
    expect(validateJson(schema, { tanks: [] })).toEqual(['/tanks: fewer than 1 items']);
  });

  it('refuses what is not JSON', () => {
    expect(validateJson({}, Number.NaN)).toEqual(['/: non-finite number is not a JSON value']);
    expect(validateJson({ type: 'number' }, Infinity)).toEqual([
      '/: non-finite number is not a JSON value',
    ]);
    expect(validateJson({}, undefined)).toEqual(['/: undefined is not a JSON value']);
    expect(validateJson({ type: 'integer' }, 1.5)).toEqual(['/: number where integer belongs']);
  });

  it('anyOf passes when one branch does', () => {
    const s: JsonSchema = { anyOf: [{ type: 'number', minimum: 0 }, { const: 'auto' }] };
    expect(validateJson(s, 3)).toEqual([]);
    expect(validateJson(s, 'auto')).toEqual([]);
    expect(validateJson(s, -1)).toEqual([
      '/: matches none of anyOf (first: /: -1 is below the minimum 0)',
    ]);
  });

  it('jsonEquals ignores key order', () => {
    expect(jsonEquals({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
    expect(jsonEquals({ a: 1 }, { a: 1, b: 2 })).toBe(false);
  });
});

describe('JSON pointers', () => {
  const doc = { tanks: [{ level: 1 }, { level: 2 }], 'a/b': { '~': 3 } };

  it('parses and resolves, with * for every element', () => {
    expect(parsePointer('')).toEqual([]);
    expect(parsePointer('tanks')).toBeUndefined();
    expect(parsePointer('/a~1b/~0')).toEqual(['a/b', '~']);
    expect(resolvePointer(doc, '/tanks/*/level')).toEqual([
      { pointer: '/tanks/0/level', value: 1 },
      { pointer: '/tanks/1/level', value: 2 },
    ]);
    expect(resolvePointer(doc, '/a~1b/~0')).toEqual([{ pointer: '/a~1b/~0', value: 3 }]);
    expect(resolvePointer(doc, '/tanks/2')).toEqual([]);
    expect(resolvePointer(doc, '/tanks/01')).toEqual([]);
  });
});

describe('models', () => {
  it('picks, checks and freezes the model a run starts from', () => {
    expect(defaultModel(manifest)).toBe(manifest.modelInput!.examples[0]!.model);
    expect(exampleModel(manifest, 'two-tanks')?.label).toBe('Two tanks');
    const given = { tanks: [{ id: 'x', level: 3 }] };
    const m = prepareModel(manifest, given) as unknown as Tanks;
    expect(m).toEqual(given);
    expect(m).not.toBe(given);
    expect(Object.isFrozen(m) && Object.isFrozen(m.tanks[0])).toBe(true);
    expect(prepareModel(manifest)).toEqual(defaultModel(manifest));
    expect(() => prepareModel(manifest, { tanks: [] })).toThrow(
      'tanks: the model does not match its schema: /tanks: fewer than 1 items',
    );
    expect(checkModel(manifest, { tanks: [{ id: 'q' }] })).toEqual([
      '/tanks/0: "level" is missing',
    ]);
  });

  it('an engine without modelInput takes no model', () => {
    const { modelInput: _, ...plain } = manifest;
    expect(prepareModel(plain)).toBeUndefined();
    expect(() => prepareModel(plain, {})).toThrow('tanks takes no model, but one was given');
  });

  it('sizes results from the model', () => {
    expect(resultLengths(manifest, defaultModel(manifest))).toEqual({ levels: 1 });
    expect(resultLengths(manifest, exampleModel(manifest, 'two-tanks')!.model)).toEqual({
      levels: 2,
    });
  });

  it('the engine gets the model and returns the same results every call', () => {
    const p = defaultParams(params);
    const rng = createRng(1);
    const s = tanks.init(p, rng, prepareModel(manifest) as unknown as Tanks);
    const r = tanks.results!(s);
    tanks.step(s, p, 0.1, rng);
    expect(tanks.results!(s)).toBe(r);
    expect(r.levels![0]).toBeCloseTo(9.9, 12);
  });

  it('flags model numbers outside the envelope', () => {
    const model = {
      tanks: [
        { id: 'a', level: 10 },
        { id: 'b', level: 60 },
      ],
    };
    expect(envelopeDiagnostics(manifest, defaultParams(params), {}, model)).toEqual([
      {
        code: 'out-of-envelope',
        severity: 'warning',
        key: '/tanks/1/level',
        message:
          'model /tanks/1/level = 60 is outside the verified envelope (in [0, 50]): results are unverified',
      },
    ]);
  });
});

describe('checkManifest: models, results and the solver ledger class', () => {
  type Change = Partial<EngineManifest>;
  const variant = (change: Change, engine: Partial<typeof tanks> = {}) =>
    checkManifest({ ...tanks, ...engine, manifest: { ...manifest, ...change } });
  const mi = manifest.modelInput!;

  it('passes a consistent engine', () => {
    expect(checkManifest(tanks)).toEqual([]);
  });

  it('checks the schema and the example models', () => {
    expect(
      variant({
        modelInput: {
          description: ' ',
          schema: {
            ...schema,
            properties: { ...schema.properties, x: { format: 'uri' } },
          } as never,
          examples: [],
        },
        presets: [],
      }),
    ).toEqual([
      'modelInput: description is empty',
      'modelInput schema: /properties/x: "format" is not in the JSON Schema subset the kernel checks',
      'modelInput: no example models (the first is the default)',
      'envelope model "/tanks/*/level" reaches no number in any example model',
    ]);
    expect(
      variant({
        modelInput: {
          ...mi,
          examples: [
            mi.examples[0]!,
            { id: 'one-tank', label: '', model: { tanks: [{ id: 'a', level: -1 }] } },
            { id: 'Bad Id', label: 'x', model: mi.examples[0]!.model },
          ],
        },
        presets: [],
      }),
    ).toEqual([
      'example model "one-tank" is declared twice',
      'example model "one-tank": label is empty',
      'example model "one-tank" does not match the schema: /tanks/0/level: -1 is below the minimum 0',
      'example model "Bad Id": id is not lower-case words joined by hyphens',
    ]);
  });

  it('checks presets, envelope pointers and results against the model', () => {
    expect(
      variant({
        presets: [{ id: 'p', label: 'P', params: {}, model: 'three-tanks' }],
        envelope: {
          model: { 'tanks/level': { min: 0, max: 1 }, '/tanks/*/area': { min: 0, max: 1 } },
        },
        results: [
          { key: 'levels', of: '/tanks', dimension: { m: 1 } },
          { key: 'levels', of: '/pumps', dimension: { m: 1 } },
          { key: 'flows', of: '/tanks/*', quantity: 'nope' },
        ],
      }),
    ).toEqual([
      'envelope model "tanks/level": not a JSON pointer',
      'envelope model "/tanks/*/area" reaches no number in any example model',
      'result "levels" is declared twice',
      'result "levels": of "/pumps" is not an array in example model "one-tank"',
      'result "levels": of "/pumps" is not an array in example model "two-tanks"',
      'result "flows": unknown quantity "nope"',
      'result "flows": of "/tanks/*" is not a JSON pointer to one array',
      'preset "p": model "three-tanks" is not an example model',
    ]);
  });

  it('a model is only for an engine that takes one, and results go with results()', () => {
    const { modelInput: _, ...plain } = manifest;
    expect(checkManifest({ ...tanks, results: undefined, manifest: plain })).toEqual([
      'envelope model "/tanks/*/level": the engine takes no model',
      'result "levels" is sized by the model at "/tanks", but the engine takes no model',
      'results are declared, but there is no results()',
      'preset "one" names model "one-tank", but the engine takes no model',
      'preset "two" names model "two-tanks", but the engine takes no model',
    ]);
    expect(variant({ results: [] })).toEqual(['results() exists, but no results are declared']);
  });

  it('a solver ledger names a positive tolerance param that exists', () => {
    const ledger = manifest.ledgers![0]!;
    expect(
      variant({
        ledgers: [{ ...ledger, tolerance: { class: 'solver', bound: 1, param: 'tolx' } }],
      }),
    ).toEqual(['ledger "solve": tolerance param "tolx" does not exist']);
    expect(
      variant({
        ledgers: [{ ...ledger, tolerance: { class: 'solver', bound: 1, param: 'rate' } }],
      }),
    ).toEqual([
      'ledger "solve": tolerance param "rate" can be 0, but a convergence tolerance is positive',
    ]);
    expect(
      variant({ ledgers: [{ ...ledger, tolerance: { class: 'solver', bound: 1e-6 } }] }),
    ).toEqual([]);
  });
});
