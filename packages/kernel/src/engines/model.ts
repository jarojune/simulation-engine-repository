/**
 * Helpers for an engine's structured model (P5-D5, ADR 0027): picking the model a run starts
 * from, checking it against the manifest's schema, and freezing it, so every host does the same
 * before `init`.
 */

import type { EngineManifest, ModelExample } from './engine-v2.js';
import { type JsonValue, resolvePointer, validateJson } from './json-schema.js';

/** The example model with this id, or undefined. */
export function exampleModel(manifest: EngineManifest, id: string): ModelExample | undefined {
  return manifest.modelInput?.examples.find((e) => e.id === id);
}

/** The model a run starts from when the host gives none: the first example. */
export function defaultModel(manifest: EngineManifest): JsonValue | undefined {
  return manifest.modelInput?.examples[0]?.model;
}

/**
 * Where a model breaks the manifest's schema, each as one sentence; empty when it is valid. A
 * model given to an engine that takes none is a problem too.
 */
export function checkModel(manifest: EngineManifest, model: unknown): string[] {
  const spec = manifest.modelInput;
  if (!spec) return model === undefined ? [] : [`${manifest.id} takes no model, but one was given`];
  return validateJson(spec.schema, model);
}

function deepFreeze<T>(v: T): T {
  if (typeof v === 'object' && v !== null) {
    for (const x of Object.values(v)) deepFreeze(x);
    Object.freeze(v);
  }
  return v;
}

/**
 * The model to give `init`: `model`, or the default example when it is undefined, checked
 * against the schema and copied into a frozen value that shares nothing with the caller's.
 * Undefined for an engine without `modelInput`. Throws, listing the problems, if the model is
 * not valid: a host refuses such a model rather than starting a run.
 */
export function prepareModel(manifest: EngineManifest, model?: unknown): JsonValue | undefined {
  if (!manifest.modelInput) {
    if (model !== undefined) throw new Error(`${manifest.id} takes no model, but one was given`);
    return undefined;
  }
  const chosen = model === undefined ? defaultModel(manifest) : model;
  const problems = checkModel(manifest, chosen);
  if (problems.length) {
    const shown = problems.slice(0, 5).join('; ');
    const more = problems.length > 5 ? ` (and ${problems.length - 5} more)` : '';
    throw new Error(`${manifest.id}: the model does not match its schema: ${shown}${more}`);
  }
  return deepFreeze(JSON.parse(JSON.stringify(chosen)) as JsonValue);
}

/**
 * How many numbers each declared result has for this model: the length of the array its `of`
 * points at, or undefined where the engine sizes the result itself (or the pointer reaches no
 * array).
 */
export function resultLengths(
  manifest: EngineManifest,
  model: unknown,
): Record<string, number | undefined> {
  const out: Record<string, number | undefined> = {};
  for (const r of manifest.results ?? []) {
    const hit = r.of === undefined ? undefined : resolvePointer(model, r.of);
    out[r.key] =
      hit?.length === 1 && Array.isArray(hit[0]!.value) ? hit[0]!.value.length : undefined;
  }
  return out;
}
