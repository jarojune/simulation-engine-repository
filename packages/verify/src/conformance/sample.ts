/** Random params, inputs and models inside an engine's envelope, from a seeded generator. */

import { clampInputs, clampParams, exact, isEngineV2 } from '@simengr/kernel';
import type { EnvelopeRange, JsonValue, ParamSpec, Rng } from '@simengr/kernel';
import type { AnyEngine, Values } from './run.js';

function draw(rng: Rng, lo: number, hi: number, log: boolean): number {
  if (lo === hi) return lo;
  if (log && lo > 0) return exact.exp(rng.uniform(exact.log(lo), exact.log(hi)));
  return rng.uniform(lo, hi);
}

function pick<T>(rng: Rng, xs: readonly T[]): T {
  return xs[Math.min(xs.length - 1, Math.floor(rng.next() * xs.length))]!;
}

function drawIn(
  rng: Rng,
  spec: {
    min: number;
    max: number;
    scale?: 'linear' | 'log';
    options?: readonly { value: number }[];
  },
  r: EnvelopeRange | undefined,
): number {
  if (spec.options?.length) {
    const values = spec.options
      .map((o) => o.value)
      .filter((v) => !r || ('values' in r ? r.values.includes(v) : v >= r.min && v <= r.max));
    return pick(rng, values.length ? values : spec.options.map((o) => o.value));
  }
  if (r && 'values' in r) return pick(rng, r.values);
  const lo = r ? Math.max(spec.min, r.min) : spec.min;
  const hi = r ? Math.min(spec.max, r.max) : spec.max;
  return draw(rng, lo, hi, spec.scale === 'log');
}

/** Params drawn inside the envelope (each param's whole range where the envelope says nothing). */
export function sampleParams(engine: AnyEngine, rng: Rng): Values {
  const env = isEngineV2(engine) ? engine.manifest.envelope.params : undefined;
  const out: Record<string, number> = {};
  for (const [k, spec] of Object.entries(engine.params as Record<string, ParamSpec>))
    out[k] = drawIn(rng, spec, env?.[k]);
  return clampParams(engine.params, out) as Values;
}

/** A new value for one param, inside its range (not only the envelope), different if possible. */
export function sampleParamChange(
  engine: AnyEngine,
  rng: Rng,
  params: Values,
  key: string,
): Values {
  const spec = (engine.params as Record<string, ParamSpec>)[key]!;
  for (let i = 0; i < 20; i++) {
    const next = clampParams(engine.params, {
      ...params,
      [key]: drawIn(rng, spec, undefined),
    }) as Values;
    if (next[key] !== params[key]) return next;
  }
  return params;
}

/** Inputs drawn inside the envelope. */
export function sampleInputs(engine: AnyEngine, rng: Rng): Values {
  if (!isEngineV2(engine)) return {};
  const env = engine.manifest.envelope.inputs;
  const out: Record<string, number> = {};
  for (const spec of engine.manifest.inputs ?? [])
    out[spec.key] = drawIn(rng, spec, env?.[spec.key]);
  return clampInputs(engine.manifest, out);
}

/**
 * Makes valid random models for an engine that takes one (ADR 0027), from a seeded generator.
 * An engine may supply one in a dev-only file, as it does its golden cases; the checks then
 * draw from it as well as from the example models.
 */
export type ModelGenerator = (rng: Rng) => JsonValue;

/**
 * A model for a random run: undefined for an engine that takes none; otherwise one of the
 * example models, or, with a generator, the generator's model half the time.
 */
export function sampleModel(
  engine: AnyEngine,
  rng: Rng,
  generator?: ModelGenerator,
): JsonValue | undefined {
  if (!isEngineV2(engine) || !engine.manifest.modelInput) return undefined;
  if (generator && rng.next() < 0.5) return generator(rng);
  return pick(rng, engine.manifest.modelInput.examples).model;
}
