/**
 * The "Use it" snippets, generated from the engine and its manifest. The tests type-check and
 * run every generated snippet against the real packages, so a page never shows code that does
 * not work.
 */

import type { EngineV2, ObservableSpec, ParamSpec, Preset } from '@simengr/kernel';
import { clampParams, createRng, defaultParams, isRelevant, prepareModel } from '@simengr/kernel';
import { unitOf } from './format.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any engine, whatever its type parameters
type AnyEngineV2 = EngineV2<any, any, any, any>;

export interface Snippets {
  readonly install: string;
  /** Run a preset directly, on the calling thread. */
  readonly direct: string;
  /** Run it in a Web Worker with @simengr/runtime: the worker module, and the page. */
  readonly worker: { readonly module: string; readonly page: string };
  /** A batch sweep with @simengr/runtime's `sweep`, printed as CSV. */
  readonly batch: string;
  /** The same through the `simengr` command, and a session of its JSON protocol. */
  readonly protocol: {
    /** The sweep as a spec file, `sweep.json`. */
    readonly spec: string;
    /** The shell commands: the sweep, and replaying a downloaded run record. */
    readonly commands: string;
    /** Requests to `simengr serve`, one JSON object per line. */
    readonly session: string;
  };
}

/** Steps of a sweep's warm-up and run, and of the protocol session: few, so a snippet runs
 * in moments. */
export const SWEEP_WARMUP = 200;
export const SWEEP_STEPS = 1000;
export const SWEEP_SEEDS = [1, 2, 3] as const;
export const SESSION_STEPS = 500;

/**
 * The param a sweep snippet varies: the first physical quantity the preset uses, continuous,
 * not zero and with room for three values; or null for an engine with none, whose sweep varies
 * the seed alone. Its values are the preset's, and half and twice it on a log scale, or ±20 %
 * on a linear one, clamped and rounded to three significant figures.
 */
export function sweepParam(
  engine: AnyEngineV2,
  preset: Preset,
): { readonly key: string; readonly values: readonly number[] } | null {
  const schema = engine.params as Readonly<Record<string, ParamSpec>>;
  const params = clampParams(schema, {
    ...defaultParams(schema),
    ...preset.params,
  }) as Record<string, number>;
  for (const spec of Object.values(schema)) {
    const v = params[spec.key]!;
    if (!spec.quantity || spec.options || spec.integer || v === 0 || !isRelevant(spec, params))
      continue;
    const factors = spec.scale === 'log' ? [0.5, 1, 2] : [0.8, 1, 1.2];
    const values = [
      ...new Set(
        factors.map((f) =>
          f === 1 ? v : Number(Math.min(spec.max, Math.max(spec.min, f * v)).toPrecision(3)),
        ),
      ),
    ];
    if (values.length === factors.length) return { key: spec.key, values };
  }
  return null;
}

/** The observable a snippet prints: the first instant one with a unit, other than time. */
export function headlineObservable(engine: AnyEngineV2): ObservableSpec {
  const obs = engine.manifest.observables;
  return (
    obs.find((o) => o.kind === 'instant' && o.key !== 't' && unitOf(o) !== '') ??
    obs.find((o) => o.key !== 't') ??
    obs[0]!
  );
}

/**
 * The observable a sweep snippet prints: the headline one, unless the engine is steady and that one
 * does not follow the param swept (a shaft's natural frequency does not follow its speed). Then it
 * is the first instant one with a unit that does, found by running the sweep's own steps.
 */
function sweepObservable(
  engine: AnyEngineV2,
  preset: Preset,
  swept: ReturnType<typeof sweepParam>,
): ObservableSpec {
  const head = headlineObservable(engine);
  if (!engine.manifest.steady || !swept) return head;
  const schema = engine.params as Readonly<Record<string, ParamSpec>>;
  const model: unknown = engine.manifest.modelInput ? prepareModel(engine.manifest) : undefined;
  const runs = swept.values.map((v) => {
    const p = clampParams(schema, { ...defaultParams(schema), ...preset.params, [swept.key]: v });
    const rng = createRng(1);
    const state: unknown = engine.init(p, rng, model as never);
    engine.step(state, p, engine.timestep(p), rng);
    return engine.observe(state, p) as Readonly<Record<string, number>>;
  });
  const follows = (o: ObservableSpec) => new Set(runs.map((r) => r[o.key])).size === runs.length;
  return (
    [head, ...engine.manifest.observables].find(
      (o) => o.kind === 'instant' && o.key !== 't' && unitOf(o) !== '' && follows(o),
    ) ?? head
  );
}

const ident = /^[A-Za-z_$][\w$]*$/;
/** A string literal in the snippets' style: single quotes. */
const quote = (text: string) => `'${text.replace(/[\\']/g, (c) => `\\${c}`)}'`;
/** A property name: bare when it can be, else quoted. */
const prop = (key: string) => (ident.test(key) ? key : quote(key));
const access = (obj: string, key: string) =>
  ident.test(key) ? `${obj}.${key}` : `${obj}[${quote(key)}]`;

/** A number as TypeScript source, exactly. */
const lit = (x: number) => (Object.is(x, -0) ? '-0' : String(x));

export function snippets(
  engine: AnyEngineV2,
  packageName: string,
  exportName: string,
  preset: Preset,
  /** Whether the package is on npm. If not, the `simengr` command has to be told of it. */
  published = true,
): Snippets {
  const m = engine.manifest;
  const e = exportName;
  // Every host starts from the first example when it is given no model (ADR 0027), so the
  // snippets need not write one out, as long as the preset they show runs on it.
  const example = m.modelInput?.examples[0];
  if (example && preset.model !== undefined && preset.model !== example.id)
    throw new Error(
      `${engine.id}: the first preset must run on the first example model, "${example.id}", for the "Use it" snippets`,
    );
  const defaults = defaultParams(engine.params) as Record<string, number>;
  const overrides = Object.entries(preset.params).filter(([k, v]) => defaults[k] !== v);
  const paramsExpr = overrides.length
    ? [
        `clampParams(${e}.params, {`,
        `  ...defaultParams(${e}.params),`,
        ...overrides.map(([k, v]) => `  ${prop(k)}: ${lit(v)},`),
        `})`,
      ].join('\n')
    : `defaultParams(${e}.params)`;
  const kernelImports = [
    ...(overrides.length ? ['clampParams'] : []),
    'createRng',
    'defaultParams',
    ...(example ? ['prepareModel'] : []),
  ].join(', ');

  const inputs = m.inputs ?? [];
  const hasInputs = inputs.length > 0 && typeof engine.applyInputs === 'function';
  const inputsLit = `{ ${inputs.map((i) => `${prop(i.key)}: ${lit(i.default)}`).join(', ')} }`;
  const loop = m.steady
    ? [
        `// Time means nothing to this engine: one step evaluates it.`,
        ...(hasInputs ? [`${e}.applyInputs!(state, ${inputsLit}, params);`] : []),
        `${e}.step(state, params, dt, rng);`,
      ]
    : hasInputs
      ? [
          `// Live inputs, applied before each step without a fresh init (their defaults here).`,
          `const inputs = ${inputsLit};`,
          `for (let i = 0; i < 100; i++) {`,
          `  ${e}.applyInputs!(state, inputs, params);`,
          `  ${e}.step(state, params, dt, rng);`,
          `}`,
        ]
      : [`for (let i = 0; i < 100; i++) ${e}.step(state, params, dt, rng);`];

  const head = headlineObservable(engine);
  const unit = unitOf(head);
  const headComment = [head.label, unit].filter(Boolean).join(', ');
  const diagnostics =
    typeof engine.diagnostics === 'function'
      ? [`console.log(${e}.diagnostics!(state, params)); // [] inside the verified envelope`]
      : [];

  const direct = [
    `import { ${e} } from '${packageName}';`,
    `import { ${kernelImports} } from '@simengr/kernel';`,
    ``,
    `// The "${preset.id}" preset: ${preset.label}`,
    `const params = ${paramsExpr};`,
    `const rng = createRng(1);`,
    ...(example
      ? [
          `// The model: your own JSON as a second argument, or else the first example ("${example.id}").`,
          `const model = prepareModel(${e}.manifest) as unknown as Parameters<typeof ${e}.init>[2];`,
          `const state = ${e}.init(params, rng, model);`,
        ]
      : [`const state = ${e}.init(params, rng);`]),
    `const dt = ${e}.timestep(params); // ${m.steady ? 'any value will do' : m.timeUnit ? `1 ${m.timeUnit}` : 's'}`,
    ...loop,
    ``,
    `const obs = ${e}.observe(state, params);`,
    `console.log(${access('obs', head.key)}); // ${headComment}`,
    ...diagnostics,
    ``,
  ].join('\n');

  const worker = {
    module: [
      `// engine.worker.ts`,
      `import { serveEngines } from '@simengr/runtime';`,
      `import { ${e} } from '${packageName}';`,
      ``,
      `serveEngines({ ${prop(engine.id)}: ${e} });`,
      ``,
    ].join('\n'),
    page: [
      `// the page`,
      `import { SimHost } from '@simengr/runtime';`,
      `import { ${e} } from '${packageName}';`,
      ``,
      `const host = new SimHost({`,
      `  engine: ${e},`,
      `  createWorker: () =>`,
      `    new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' }),`,
      `});`,
      `host.subscribe((frame) => console.log(${access('frame.obs', head.key)})); // ${headComment}`,
      m.steady
        ? `host.step(1); // again after each change, such as host.setParams({ … })`
        : `host.play(); // one tick per animation frame; host.pause(), host.setParams({ … })`,
      ``,
    ].join('\n'),
  };

  // A sweep over the preset: one param over three values, if it has one, and three seeds.
  const swept = sweepParam(engine, preset);
  const fixed = Object.entries(preset.params);
  const followed = sweepObservable(engine, preset, swept);
  // A steady engine needs one step a run, no warm-up and no second seed.
  const seeds: readonly number[] = m.steady ? [1] : SWEEP_SEEDS;
  const sweepSteps = m.steady ? 1 : SWEEP_STEPS;
  const sweepFields = (style: 'ts' | 'json') => {
    const key = (k: string) => (style === 'ts' ? prop(k) : JSON.stringify(k));
    const num = (x: number) => (style === 'ts' ? lit(x) : JSON.stringify(x));
    const obj = (entries: [string, string][]) =>
      `{ ${entries.map(([k, v]) => `${key(k)}: ${v}`).join(', ')} }`;
    const list = (xs: readonly string[]) => `[${xs.join(', ')}]`;
    const str = (t: string) => (style === 'ts' ? quote(t) : JSON.stringify(t));
    return [
      ...(fixed.length ? [[key('params'), obj(fixed.map(([k, v]) => [k, num(v)]))]] : []),
      ...(swept ? [[key('grid'), obj([[swept.key, list(swept.values.map(num))]])]] : []),
      [key('seeds'), list(seeds.map(num))],
      ...(m.steady ? [] : [[key('warmup'), obj([['steps', num(SWEEP_WARMUP)]])]]),
      [key('until'), obj([['steps', num(sweepSteps)]])],
      [key('observables'), list([str(followed.key)])],
    ] as [string, string][];
  };
  const what = swept
    ? `${swept.key} over ${swept.values.length} values${m.steady ? '' : `, each with ${seeds.length} seeds`}`
    : `${seeds.length} seed${seeds.length === 1 ? '' : 's'}`;
  const unitSteps = m.timeUnit ? `${m.timeUnit}s` : 'steps';
  const batch = [
    `import { sweep, sweepToCSV } from '@simengr/runtime';`,
    `import { ${e} } from '${packageName}';`,
    ``,
    `// The "${preset.id}" preset: ${what}.`,
    m.steady
      ? `// Each run is one step, which evaluates the engine.`
      : `// Each run warms up for ${SWEEP_WARMUP} ${unitSteps}, then averages ${followed.key} over ${sweepSteps} more.`,
    `const table = sweep(${e}, {`,
    ...sweepFields('ts').map(([k, v]) => `  ${k}: ${v},`),
    `});`,
    `console.log(sweepToCSV(table));`,
    ``,
  ].join('\n');

  const spec = [
    `{`,
    [[`"engine"`, JSON.stringify(engine.id)], ...sweepFields('json')]
      .map(([k, v]) => `  ${k}: ${v}`)
      .join(',\n'),
    `}`,
    ``,
  ].join('\n');

  // The command serves every published engine; another is named (docs/protocol.md).
  const named = published ? '' : ` --engine ${packageName}`;
  const commands = [
    `# The sweep above, its rows split between worker threads: the same table, bit for bit`,
    `npx simengr sweep sweep.json --csv${named}`,
    ``,
    `# Replay a run record downloaded from the live demo; exits 1 at the first difference`,
    `npx simengr replay ${engine.id}-run.json${named}`,
    ``,
  ].join('\n');

  const run = '"run":"r1"';
  const session = [
    `{"id":1,"op":"open","engine":${JSON.stringify(engine.id)},"preset":${JSON.stringify(preset.id)},"seed":1}`,
    `{"id":2,${run},"op":"record","mode":"start","every":100}`,
    `{"id":3,${run},"op":"step","n":${m.steady ? 1 : SESSION_STEPS}}`,
    `{"id":4,${run},"op":"observe"}`,
    `{"id":5,${run},"op":"record","mode":"stop"}`,
    `{"id":6,${run},"op":"close"}`,
    ``,
  ].join('\n');

  return {
    install: `npm install ${packageName} @simengr/kernel @simengr/runtime`,
    direct,
    worker,
    batch,
    protocol: { spec, commands, session },
  };
}
