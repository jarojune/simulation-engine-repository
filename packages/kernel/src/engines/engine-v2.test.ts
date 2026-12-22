import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Rng } from '../numerics/rng.js';
import { createRng } from '../numerics/rng.js';
import { checkManifest } from './check-manifest.js';
import { type Engine, type ParamSchema, defaultParams } from './engine.js';
import {
  type EngineManifest,
  type EngineV2,
  clampInputs,
  defaultInputs,
  envelopeDiagnostics,
  isEngineV2,
} from './engine-v2.js';
import { decodeSnapshot } from './snapshot-layout.js';

// A small v2 engine for the tests: one lumped body cooling towards its surroundings
// (Newton's law), with the ambient temperature as both a param and a live input (P2-D3).

interface CoolingParams extends Record<string, number> {
  T0: number;
  Tamb: number;
  C: number;
  hA: number;
}
interface CoolingInputs extends Record<string, number> {
  Tamb: number;
}
interface CoolingState {
  T: number;
  Tamb: number;
  t: number;
  Q: number;
  U0: number;
  C: number;
}

const params: ParamSchema<CoolingParams> = {
  T0: { key: 'T0', quantity: 'T', min: 200, max: 1000, default: 400 },
  Tamb: { key: 'Tamb', quantity: 'T', min: 200, max: 1000, default: 300 },
  C: { key: 'C', min: 1, max: 1e6, default: 1000, scale: 'log' },
  hA: { key: 'hA', min: 0.01, max: 100, default: 1, scale: 'log' },
};

const manifest: EngineManifest = {
  id: 'cooling',
  version: '0.1.0',
  contract: '2',
  model: "Lumped body, Newton's law of cooling, explicit Euler",
  observables: [
    { key: 't', quantity: 't', kind: 'instant' },
    { key: 'T', quantity: 'T', kind: 'instant' },
    { key: 'Q', dimension: { kg: 1, m: 2, s: -2 }, kind: 'cumulative', label: 'Heat received' },
    { key: 'balance', dimension: { kg: 1, m: 2, s: -2 }, kind: 'instant' },
    { key: 'U0', dimension: { kg: 1, m: 2, s: -2 }, kind: 'instant' },
  ],
  inputs: [{ key: 'Tamb', quantity: 'T', min: 200, max: 1000, default: 300, param: 'Tamb' }],
  ledgers: [
    {
      id: 'energy',
      equation: 'C(T − T₀) = Q',
      residual: 'balance',
      flows: ['Q'],
      tolerance: { class: 'rounding', bound: 1e-12, scale: 'U0' },
    },
  ],
  snapshot: { type: 'float32', header: [{ key: 'T', quantity: 'T' }, { key: 'Tamb' }] },
  envelope: { params: { hA: { min: 0.01, max: 10 } }, inputs: { Tamb: { min: 250, max: 400 } } },
  cost: { per: 'step', ns: [5, 20], machine: 'any', measured: '2026-12-11' },
  references: [{ key: 'incropera-2007', locator: '§5.2', supports: 'lumped capacitance' }],
  presets: [
    { id: 'coffee', label: 'A cup of coffee', params: { T0: 353.15, Tamb: 293.15 } },
    { id: 'hot-iron', label: 'Hot iron in air', params: { T0: 900, C: 5000 } },
  ],
};

const cooling: EngineV2<CoolingParams, CoolingInputs, CoolingState> = {
  id: 'cooling',
  title: 'Cooling',
  params,
  manifest,
  init: (p) => ({ T: p.T0, Tamb: p.Tamb, t: 0, Q: 0, U0: p.C * p.T0, C: p.C }),
  timestep: (p) => (0.1 * p.C) / p.hA,
  step(s, p, dt) {
    const q = p.hA * (s.Tamb - s.T) * dt;
    s.T += q / s.C;
    s.Q += q;
    s.t += dt;
  },
  observe: (s) => ({
    t: s.t,
    T: s.T,
    Q: s.Q,
    balance: s.C * s.T - s.U0 - s.Q,
    U0: s.U0,
  }),
  reconfigure(s, prev, next) {
    if (prev.T0 !== next.T0 || prev.C !== next.C) return false;
    s.Tamb = next.Tamb;
    return true;
  },
  applyInputs(s, inputs) {
    s.Tamb = inputs.Tamb;
  },
  diagnostics: (s, p) => envelopeDiagnostics(manifest, p, { Tamb: s.Tamb }),
  cumulative: ['Q'],
  snapshot: (s) => Float32Array.of(s.T, s.Tamb),
};

/** A copy of the cooling engine with some members replaced (for the broken cases). */
function variant(
  change: Partial<Omit<EngineV2<CoolingParams, CoolingInputs, CoolingState>, 'manifest'>> & {
    manifest?: Partial<EngineManifest>;
  },
): EngineV2<CoolingParams, CoolingInputs, CoolingState> {
  return { ...cooling, ...change, manifest: { ...manifest, ...change.manifest } };
}

describe('contract v2 types', () => {
  it('a v2 engine is a v1 engine (P2-D2)', () => {
    expectTypeOf(cooling).toExtend<Engine<CoolingParams, CoolingState>>();
    const v1: Engine<CoolingParams, CoolingState> = cooling;
    const p = defaultParams(v1.params);
    const rng: Rng = createRng(1);
    const s = v1.init(p, rng);
    v1.step(s, p, v1.timestep(p), rng);
    expect(v1.observe(s, p).T).toBeLessThan(400);
  });

  it('isEngineV2 tells v2 engines from v1 ones', () => {
    const { manifest: _m, applyInputs: _a, diagnostics: _d, ...v1 } = cooling;
    expect(isEngineV2(cooling)).toBe(true);
    expect(isEngineV2(v1)).toBe(false);
  });

  it('applyInputs then step matches reconfigure then step, bit for bit (the P2-D3 rule)', () => {
    const p = defaultParams(params);
    const rng = createRng(1);
    const a = cooling.init(p, rng);
    const b = cooling.init(p, rng);
    const dt = cooling.timestep(p);
    for (let i = 0; i < 50; i++) {
      const Tamb = 250 + 3 * i;
      cooling.applyInputs!(a, { Tamb }, p);
      cooling.reconfigure!(b, p, { ...p, Tamb }, rng);
      cooling.step(a, p, dt, rng);
      cooling.step(b, p, dt, rng);
    }
    expect(cooling.observe(a, p)).toEqual(cooling.observe(b, p));
  });

  it('the cooling engine snapshot decodes against its layout', () => {
    const s = cooling.init(defaultParams(params), createRng(1));
    expect(decodeSnapshot(manifest.snapshot!, cooling.snapshot!(s)).header).toEqual({
      T: 400,
      Tamb: 300,
    });
  });
});

describe('inputs and envelope', () => {
  it('defaultInputs and clampInputs follow the declared ranges', () => {
    expect(defaultInputs(manifest)).toEqual({ Tamb: 300 });
    expect(clampInputs(manifest, { Tamb: 5000 })).toEqual({ Tamb: 1000 });
    expect(clampInputs(manifest, { Tamb: Number.NaN })).toEqual({ Tamb: 300 });
    expect(clampInputs(manifest, {})).toEqual({ Tamb: 300 });
  });

  it('flags params and inputs outside the envelope, and nothing inside it', () => {
    const p = defaultParams(params);
    expect(envelopeDiagnostics(manifest, p, { Tamb: 300 })).toEqual([]);
    const d = envelopeDiagnostics(manifest, { ...p, hA: 50 }, { Tamb: 500 });
    expect(d.map((x) => [x.code, x.severity, x.key])).toEqual([
      ['out-of-envelope', 'warning', 'hA'],
      ['out-of-envelope', 'warning', 'Tamb'],
    ]);
    expect(d[0]!.message).toBe(
      'param hA = 50 is outside the verified envelope (in [0.01, 10]): results are unverified',
    );
  });

  it('discrete envelopes list their values', () => {
    const m: EngineManifest = { ...manifest, envelope: { params: { C: { values: [10, 100] } } } };
    expect(envelopeDiagnostics(m, { C: 100 })).toEqual([]);
    expect(envelopeDiagnostics(m, { C: 50 })[0]!.message).toMatch(/one of 10, 100/);
  });
});

describe('checkManifest', () => {
  it('passes a consistent engine', () => {
    expect(checkManifest(cooling)).toEqual([]);
  });

  // Each broken engine must give exactly the problem named.
  const cases: [string, ReturnType<typeof variant>, string][] = [
    [
      'id mismatch',
      variant({ manifest: { id: 'heating' } }),
      'manifest id "heating" differs from engine id "cooling"',
    ],
    ['version', variant({ manifest: { version: '1.0' } }), 'version "1.0" is not semver'],
    ['empty model', variant({ manifest: { model: ' ' } }), 'model is empty'],
    [
      'duplicate observable',
      variant({
        manifest: {
          observables: [...manifest.observables, { key: 'T', quantity: 'T', kind: 'instant' }],
        },
      }),
      'observable "T" is declared twice',
    ],
    [
      'unknown quantity',
      variant({
        manifest: {
          observables: [...manifest.observables, { key: 'x', quantity: 'nope', kind: 'instant' }],
        },
      }),
      'observable "x": unknown quantity "nope"',
    ],
    [
      'bad dimension',
      variant({
        manifest: {
          observables: [
            ...manifest.observables,
            { key: 'x', dimension: { furlong: 1 } as never, kind: 'instant' },
          ],
        },
      }),
      'observable "x": dimension has "furlong: 1"',
    ],
    [
      'separate .se key',
      variant({
        manifest: {
          observables: [...manifest.observables, { key: 'T.se', quantity: 'T', kind: 'instant' }],
        },
      }),
      'observable "T.se": declare standard errors with se: true on "T"',
    ],
    [
      'interval without measure',
      variant({
        manifest: {
          observables: [...manifest.observables, { key: 'P', quantity: 'P', kind: 'interval' }],
        },
      }),
      'observable "P" is an interval measurement, but the engine has no measure()',
    ],
    [
      'cumulative not in v1 list',
      variant({ cumulative: [] }),
      'observable "Q" is cumulative, but not in engine.cumulative',
    ],
    [
      'v1 cumulative undeclared',
      variant({ cumulative: ['Q', 'W'] }),
      'engine.cumulative lists "W", which is not a declared observable',
    ],
    [
      'v1 cumulative of another kind',
      variant({ cumulative: ['Q', 'T'] }),
      'engine.cumulative lists "T", but its kind is "instant"',
    ],
    [
      'input default out of range',
      variant({
        manifest: { inputs: [{ key: 'Tamb', quantity: 'T', min: 200, max: 1000, default: 100 }] },
      }),
      'input "Tamb": default 100 is not in [200, 1000]',
    ],
    [
      'input mirrors a missing param',
      variant({
        manifest: {
          inputs: [
            { key: 'Tamb', quantity: 'T', min: 200, max: 1000, default: 300, param: 'Tair' },
          ],
        },
      }),
      'input "Tamb" mirrors param "Tair", which the engine does not have',
    ],
    [
      'inputs without applyInputs',
      variant({ applyInputs: undefined }),
      'inputs are declared, but there is no applyInputs()',
    ],
    [
      'applyInputs without inputs',
      variant({ manifest: { inputs: [], envelope: {} } }),
      'applyInputs() exists, but no inputs are declared',
    ],
    [
      'ledger residual undeclared',
      variant({ manifest: { ledgers: [{ ...manifest.ledgers![0]!, residual: 'dU' }] } }),
      'ledger "energy": residual "dU" is not a declared observable',
    ],
    [
      'ledger flow not cumulative',
      variant({ manifest: { ledgers: [{ ...manifest.ledgers![0]!, flows: ['T'] }] } }),
      'ledger "energy": flow "T" is not cumulative',
    ],
    [
      'ledger bound',
      variant({
        manifest: {
          ledgers: [{ ...manifest.ledgers![0]!, tolerance: { class: 'rounding', bound: 0 } }],
        },
      }),
      'ledger "energy": bound 0 is not positive',
    ],
    [
      'ledger order',
      variant({
        manifest: {
          ledgers: [
            { ...manifest.ledgers![0]!, tolerance: { class: 'order', order: 0, bound: 1 } },
          ],
        },
      }),
      'ledger "energy": order 0 is not positive',
    ],
    [
      'ledger scale undeclared',
      variant({
        manifest: {
          ledgers: [
            { ...manifest.ledgers![0]!, tolerance: { class: 'rounding', bound: 1, scale: 'U' } },
          ],
        },
      }),
      'ledger "energy": scale "U" is not a declared observable',
    ],
    [
      'malformed snapshot layout',
      variant({
        manifest: { snapshot: { type: 'float32', header: [{ key: 'T' }, { key: 'T' }] } },
      }),
      'snapshot layout: duplicate key "T"',
    ],
    [
      'layout without snapshot()',
      variant({ snapshot: undefined }),
      'a snapshot layout is declared, but there is no snapshot()',
    ],
    [
      'snapshot() without layout',
      variant({ manifest: { snapshot: undefined } }),
      'snapshot() exists, but no snapshot layout is declared',
    ],
    [
      'envelope names a missing param',
      variant({ manifest: { envelope: { params: { size: { min: 0, max: 1 } } } } }),
      'envelope: param "size" does not exist',
    ],
    [
      'envelope wider than the param',
      variant({ manifest: { envelope: { params: { hA: { min: 0.01, max: 1000 } } } } }),
      'envelope param "hA": 1000 is outside the declared range [0.01, 100]',
    ],
    [
      'envelope range inverted',
      variant({ manifest: { envelope: { params: { hA: { min: 10, max: 1 } } } } }),
      'envelope param "hA": min 10 is above max 1',
    ],
    [
      'envelope with no values',
      variant({ manifest: { envelope: { params: { hA: { values: [] } } } } }),
      'envelope param "hA": no values',
    ],
    [
      'envelope names an undeclared input',
      variant({ manifest: { envelope: { inputs: { power: { min: 0, max: 1 } } } } }),
      'envelope: input "power" is not declared',
    ],
    [
      'cost range',
      variant({ manifest: { cost: { ...manifest.cost, ns: [20, 5] } } }),
      'cost: ns range [20, 5] is not positive and increasing',
    ],
    [
      'cost date',
      variant({ manifest: { cost: { ...manifest.cost, measured: 'December' } } }),
      'cost: measured "December" is not a date',
    ],
    [
      'observable key names a quantity of another dimension',
      variant({
        manifest: {
          observables: [
            ...manifest.observables.filter((o) => o.key !== 'T'),
            { key: 'T', dimension: { m: 1 }, kind: 'instant' },
          ],
        },
      }),
      'observable "T": its key names the quantity "T" (K), but it declares m',
    ],
    [
      'input of another dimension than the param it mirrors',
      variant({
        manifest: {
          inputs: [
            { key: 'Tamb', dimension: { s: 1 }, min: 200, max: 1000, default: 300, param: 'Tamb' },
          ],
        },
      }),
      'input "Tamb": it mirrors param "Tamb", which is a "T" (K), but it declares s',
    ],
    [
      'reference cited twice',
      variant({ manifest: { references: [...manifest.references, { key: 'incropera-2007' }] } }),
      'reference "incropera-2007" is cited twice',
    ],
    [
      'preset declared twice',
      variant({ manifest: { presets: [manifest.presets![0]!, manifest.presets![0]!] } }),
      'preset "coffee" is declared twice',
    ],
    [
      'preset id not in hyphenated lower case',
      variant({ manifest: { presets: [{ ...manifest.presets![0]!, id: 'Hot Coffee' }] } }),
      'preset "Hot Coffee": id is not lower-case words joined by hyphens',
    ],
    [
      'preset with an empty label',
      variant({ manifest: { presets: [{ ...manifest.presets![0]!, label: '' }] } }),
      'preset "coffee": label is empty',
    ],
    [
      'preset with an unknown param',
      variant({ manifest: { presets: [{ id: 'x', label: 'X', params: { mass: 1 } }] } }),
      'preset "x": param "mass" does not exist',
    ],
    [
      'preset with a value the param would clamp',
      variant({ manifest: { presets: [{ id: 'x', label: 'X', params: { T0: 1500 } }] } }),
      'preset "x": param "T0" = 1500 is not a value it accepts (it would become 1000)',
    ],
    [
      'standard error on a cumulative observable (P3-D3)',
      variant({
        manifest: {
          observables: manifest.observables.map((o) => (o.key === 'Q' ? { ...o, se: true } : o)),
        },
      }),
      'observable "Q" is cumulative, so it is never averaged and has no standard error',
    ],
    [
      'relevantWhen names an unknown param',
      variant({
        manifest: {
          observables: [
            ...manifest.observables,
            {
              key: 'Tw',
              quantity: 'T',
              kind: 'instant',
              relevantWhen: { key: 'walls', values: [1] },
            },
          ],
        },
      }),
      'observable "Tw" is relevant when param "walls", which the engine does not have',
    ],
    [
      'relevantWhen lists no values',
      variant({
        manifest: {
          observables: [
            ...manifest.observables,
            { key: 'Tw', quantity: 'T', kind: 'instant', relevantWhen: { key: 'C', values: [] } },
          ],
        },
      }),
      'observable "Tw": relevantWhen lists no values',
    ],
    [
      'relevantWhen value outside the param range',
      variant({
        manifest: {
          observables: [
            ...manifest.observables,
            {
              key: 'Tw',
              quantity: 'T',
              kind: 'instant',
              relevantWhen: { key: 'hA', values: [0.5, 200] },
            },
          ],
        },
      }),
      'observable "Tw": relevantWhen value 200 is outside param "hA"\'s range [0.01, 100]',
    ],
    [
      'keyIsQuantity false on a key no quantity has',
      variant({
        manifest: {
          observables: [
            ...manifest.observables,
            { key: 'mag', dimension: {}, kind: 'instant', keyIsQuantity: false },
          ],
        },
      }),
      'observable "mag": keyIsQuantity is false, but no registry quantity has this key',
    ],
    ['empty timeUnit', variant({ manifest: { timeUnit: ' ' } }), 'timeUnit is empty'],
    [
      'empty nanWhen',
      variant({
        manifest: {
          observables: [
            ...manifest.observables,
            { key: 'Tw', quantity: 'T', kind: 'instant', nanWhen: '' },
          ],
        },
      }),
      'observable "Tw": nanWhen is empty',
    ],
    [
      'empty ledger note',
      variant({ manifest: { ledgers: [{ ...manifest.ledgers![0]!, note: ' ' }] } }),
      `ledger "${manifest.ledgers![0]!.id}": note is empty`,
    ],
    ...(
      [
        ['an unknown unit', 'J/furlong', 'unit "J/furlong" is not a unit the kernel knows'],
        ['a unit of another dimension', 'N', 'unit "N" is m·kg·s⁻², but it declares m²·kg·s⁻²'],
        ['a scaled unit', 'kJ', 'unit "kJ" is not SI: the value is SI, so name its SI unit'],
      ] as const
    ).map(
      ([what, unit, why]) =>
        [
          `display unit: ${what}`,
          variant({
            manifest: {
              observables: [
                ...manifest.observables,
                { key: 'dU', dimension: { kg: 1, m: 2, s: -2 }, unit, kind: 'instant' },
              ],
            },
          }),
          `observable "dU": ${why}`,
        ] as [string, ReturnType<typeof variant>, string],
    ),
    [
      'display unit with a quantity',
      variant({
        manifest: {
          observables: [
            ...manifest.observables,
            // The type forbids it; a manifest read from JSON can still have it.
            { key: 'E', quantity: 'E', unit: 'J', kind: 'instant' } as never,
          ],
        },
      }),
      'observable "E": unit "J" given with quantity "E", which names its own',
    ],
    [
      'save without restore',
      variant({ save: (s) => Float64Array.of(1, s.T) }),
      'save() exists, but there is no restore()',
    ],
    [
      'restore without save',
      variant({
        restore: (_d, p) => ({ T: p.T0, Tamb: p.Tamb, t: 0, Q: 0, U0: p.C * p.T0, C: p.C }),
      }),
      'restore() exists, but there is no save()',
    ],
  ];

  it.each(cases)('finds exactly the problem: %s', (_name, engine, problem) => {
    expect(checkManifest(engine)).toEqual([problem]);
  });

  it('a steady engine: accepts one, and refuses what needs time to pass (ADR 0031)', () => {
    const steady = (over: Partial<EngineManifest>) => {
      const { cumulative: _c, measure: _m, ...rest } = cooling;
      return checkManifest({
        ...rest,
        manifest: {
          ...manifest,
          steady: true,
          observables: [{ key: 'T', quantity: 'T', kind: 'instant' }],
          ledgers: [],
          ...over,
        },
      } as typeof cooling);
    };
    expect(steady({})).toEqual([]);
    expect(steady({ steady: false as unknown as true })).toEqual([
      'steady is not true: omit it for an engine that runs in time',
    ]);
    expect(steady({ timeUnit: 'sweep' })).toEqual([
      'steady: timeUnit names a unit of time it does not have',
    ]);
    expect(
      steady({ observables: [{ key: 'T', quantity: 'T', kind: 'instant', se: true }] }),
    ).toEqual(['steady: observable "T" has se, but there is nothing to average']);
    expect(steady({ observables: [{ key: 'Q', quantity: 'Q', kind: 'cumulative' }] })).toContain(
      'steady: observable "Q" is cumulative, which needs time to pass',
    );
    expect(
      steady({
        ledgers: [
          {
            id: 'x',
            equation: 'x = 0',
            residual: 'T',
            flows: [],
            tolerance: { class: 'order', order: 2, bound: 1 },
          },
        ],
      }),
    ).toEqual(['steady: ledger "x" is of class order, but no timestep sets its residual']);
  });

  it('accepts the phase 3 additions when they are consistent', () => {
    const engine = variant({
      manifest: {
        timeUnit: 'sweep',
        observables: [
          ...manifest.observables.map((o) => (o.key === 'T' ? { ...o, se: true } : o)),
          // Monte Carlo's m: magnetisation per spin, which shares its key with the particle mass.
          { key: 'm', dimension: {}, kind: 'instant', keyIsQuantity: false, se: true },
          { key: 'Tw', quantity: 'T', kind: 'instant', relevantWhen: { key: 'hA', values: [1] } },
          { key: 'Tp', quantity: 'T', kind: 'instant', nanWhen: 'there is no partition' },
        ],
        ledgers: [{ ...manifest.ledgers![0]!, note: 'Order 2 in one mode only.' }],
        // Units that name a dimension's SI unit, per metre of depth as Heat Grid's are.
        inputs: [
          ...(manifest.inputs ?? []),
          {
            key: 'flow',
            dimension: { kg: 1, m: 1, s: -3 },
            unit: 'W/m',
            min: 0,
            max: 1,
            default: 0,
          },
        ],
      },
    });
    const withUnits = {
      ...engine,
      manifest: {
        ...engine.manifest,
        observables: [
          ...engine.manifest.observables,
          { key: 'dU', dimension: { kg: 1, m: 2, s: -2 }, unit: 'J', kind: 'instant' as const },
          {
            key: 'Sgen',
            dimension: { kg: 1, m: 1, s: -3, K: -1 },
            unit: 'W/(m·K)',
            kind: 'instant' as const,
          },
          {
            key: 'impulse',
            dimension: { kg: 1, m: 1, s: -1 },
            unit: 'N·s',
            kind: 'instant' as const,
          },
        ],
      },
    };
    expect(checkManifest(engine)).toEqual([]);
    expect(checkManifest(withUnits)).toEqual([]);
  });

  it('without keyIsQuantity: false, a key that names a quantity must measure it', () => {
    const engine = variant({
      manifest: {
        observables: [...manifest.observables, { key: 'm', dimension: {}, kind: 'instant' }],
      },
    });
    expect(checkManifest(engine)).toEqual([
      'observable "m": its key names the quantity "m" (kg), but it declares 1',
    ]);
  });
});
