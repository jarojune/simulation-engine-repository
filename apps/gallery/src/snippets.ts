/**
 * The "Use it" snippets, generated from the engine and its manifest. The tests type-check and
 * run every generated snippet against the real packages, so a page never shows code that does
 * not work.
 */

import type { EngineV2, ObservableSpec, Preset } from '@simengr/kernel';
import { defaultParams } from '@simengr/kernel';
import { unitOf } from './format.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any engine, whatever its type parameters
type AnyEngineV2 = EngineV2<any, any, any, any>;

export interface Snippets {
  readonly install: string;
  /** Run a preset directly, on the calling thread. */
  readonly direct: string;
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

const ident = /^[A-Za-z_$][\w$]*$/;
const prop = (key: string) => (ident.test(key) ? key : JSON.stringify(key));
const access = (obj: string, key: string) =>
  ident.test(key) ? `${obj}.${key}` : `${obj}[${JSON.stringify(key)}]`;

/** A number as TypeScript source, exactly. */
const lit = (x: number) => (Object.is(x, -0) ? '-0' : String(x));

export function snippets(
  engine: AnyEngineV2,
  packageName: string,
  exportName: string,
  preset: Preset,
): Snippets {
  const m = engine.manifest;
  const e = exportName;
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
  const kernelImports = overrides.length
    ? 'clampParams, createRng, defaultParams'
    : 'createRng, defaultParams';

  const inputs = m.inputs ?? [];
  const hasInputs = inputs.length > 0 && typeof engine.applyInputs === 'function';
  const inputsLit = `{ ${inputs.map((i) => `${prop(i.key)}: ${lit(i.default)}`).join(', ')} }`;
  const loop = hasInputs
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
    `const state = ${e}.init(params, rng);`,
    `const dt = ${e}.timestep(params); // ${m.timeUnit ? `1 ${m.timeUnit}` : 's'}`,
    ...loop,
    ``,
    `const obs = ${e}.observe(state, params);`,
    `console.log(${access('obs', head.key)}); // ${headComment}`,
    ...diagnostics,
    ``,
  ].join('\n');

  return { install: `npm install ${packageName} @simengr/kernel`, direct };
}
