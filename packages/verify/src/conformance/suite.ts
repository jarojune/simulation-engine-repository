/**
 * `conformance(engine, options)`: the generated Vitest suite every v2 engine runs
 * (docs/concept.md, "Conformance suite"). Call it at the top level of a test file.
 */

import { checkManifest, exampleModel } from '@simengr/kernel';
import { describe, expect, it } from 'vitest';
import { type AllocationOptions, checkAllocation } from './allocation.js';
import {
  checkDeterminism,
  checkIdempotentInputs,
  checkInputs,
  checkLedgers,
  checkModels,
  checkObservables,
  checkParams,
  checkResults,
  checkSaveRestore,
  checkSnapshotNeutrality,
  checkSnapshots,
  checkSteady,
} from './checks.js';
import { type GoldenFile, checkGolden } from './golden.js';
import { suiteName } from './names.js';
import type { AnyEngineV2, RunCase } from './run.js';
import type { ModelGenerator } from './sample.js';
import { type EngineModule, checkWorkerDeterminism } from './worker-check.js';

export interface ConformanceOptions {
  /** Where a worker finds the engine, for the worker_threads check (P2-D11). */
  readonly module: EngineModule;
  /**
   * Runs for the determinism, observable and snapshot checks: they should cover the presets
   * and the actions. Default: each of the manifest's presets (or, with none, the default
   * params) for 500 steps, with a checkpoint every 50; for an engine that takes a model, also
   * each example model no preset names (ADR 0027).
   */
  readonly cases?: readonly RunCase[];
  /** Golden traces to reproduce (P2-D5). */
  readonly golden?: GoldenFile;
  /**
   * Params whose in-place change recounts a running total from scratch, each with the reason.
   * Changed there and back, they must leave the run as it was to 1e-12 relative rather than
   * bit for bit: the recount is exact, while the total it replaces carries the rounding of the
   * sum that built it (Monte Carlo's energy, when the field or the coupling changes).
   */
  readonly recounts?: Readonly<Record<string, string>>;
  /**
   * Params whose in-place change sets part of the state on purpose, each with the reason:
   * changing one back does not restore the run, so its round trip is not compared. `reconfigure`
   * must still keep the state both ways.
   */
  readonly sets?: Readonly<Record<string, string>>;
  /**
   * Observables that every in-place change restarts on purpose, each with the reason. The
   * params check's round trips compare every other observable.
   */
  readonly resets?: Readonly<Record<string, string>>;
  /**
   * Valid random models, for an engine that takes one (ADR 0027), kept in a dev-only file like
   * `src/cases.ts`. The random runs draw from it half the time; without it, they use the example
   * models only.
   */
  readonly models?: ModelGenerator;
  /** Seed for the cases and for drawing random runs. Default 1. */
  readonly seed?: number;
  /** Random runs for the params, inputs and ledger checks. Default 20. */
  readonly runs?: number;
  /** Steps per random run. Default 200. */
  readonly steps?: number;
  readonly allocation?: AllocationOptions;
  /** Per-test timeout, ms. Default 120 000. */
  readonly timeout?: number;
}

export const DEFAULT_CASE: RunCase = { name: 'defaults', params: {}, steps: 500, every: 50 };

/** The default cases: one per preset, run like `DEFAULT_CASE`; with no presets, `DEFAULT_CASE`. */
export function defaultCases(engine: AnyEngineV2): RunCase[] {
  const m = engine.manifest;
  const presets = m.presets ?? [];
  const examples = m.modelInput?.examples ?? [];
  const firstExample = examples[0]?.id;
  const cases: RunCase[] = presets.map((p) => {
    const model = p.model ?? firstExample;
    return {
      ...DEFAULT_CASE,
      name: `preset ${p.id}`,
      params: p.params,
      ...(model === undefined ? {} : { model: exampleModel(m, model)?.model }),
    };
  });
  const named = new Set(presets.map((p) => p.model ?? firstExample));
  for (const ex of examples)
    if (!named.has(ex.id))
      cases.push({ ...DEFAULT_CASE, name: `example model ${ex.id}`, params: {}, model: ex.model });
  return cases.length ? cases : [DEFAULT_CASE];
}

export function conformance(engine: AnyEngineV2, options: ConformanceOptions): void {
  const cases = options.cases ?? defaultCases(engine);
  const seed = options.seed ?? 1;
  const random = {
    seed,
    runs: options.runs ?? 20,
    steps: options.steps ?? 200,
    ...(options.models ? { models: options.models } : {}),
  };
  const opts = { timeout: options.timeout ?? 120_000 };
  const m = engine.manifest;

  describe(suiteName(engine.id), () => {
    it('manifest: consistent with itself and with the engine', opts, () => {
      expect(checkManifest(engine)).toEqual([]);
    });
    it('determinism: the same run twice on one thread', opts, () => {
      expect(checkDeterminism(engine, cases, seed)).toEqual([]);
    });
    it('determinism: the same run in a worker_threads worker', opts, async () => {
      expect(await checkWorkerDeterminism(engine, options.module, cases, seed)).toEqual([]);
    });
    it('allocation: step stays within the budget', opts, () => {
      expect(checkAllocation(engine, options.allocation)).toEqual([]);
    });
    it('observables: every declared one present when relevant and finite, no others', opts, () => {
      expect(checkObservables(engine, cases, seed)).toEqual([]);
    });
    it.skipIf(!m.snapshot)('snapshots: decode against the layout', opts, () => {
      expect(checkSnapshots(engine, cases, seed)).toEqual([]);
    });
    it.skipIf(!m.snapshot)('snapshots: taking one changes no observable', opts, () => {
      expect(checkSnapshotNeutrality(engine, cases, seed)).toEqual([]);
    });
    it.skipIf(!m.modelInput)('models: every example model runs (ADR 0027)', opts, () => {
      expect(checkModels(engine, 50, seed)).toEqual([]);
    });
    it.skipIf(!engine.results)(
      'results: declared arrays, sized by the model, kept and side-effect free (ADR 0027)',
      opts,
      () => {
        expect(checkResults(engine, cases, seed)).toEqual([]);
      },
    );
    it('params: valid defaults, idempotent clamping, in-place changes undone exactly', opts, () => {
      expect(
        checkParams(engine, random, Object.keys(options.recounts ?? {}), {
          sets: Object.keys(options.sets ?? {}),
          resets: Object.keys(options.resets ?? {}),
        }),
      ).toEqual([]);
    });
    it.skipIf(!m.inputs?.length)('inputs: applyInputs matches reconfigure (P2-D3)', opts, () => {
      expect(checkInputs(engine, random)).toEqual([]);
    });
    it.skipIf(!m.inputs?.length)(
      'inputs: re-applying the inputs in effect changes nothing',
      opts,
      () => {
        expect(checkIdempotentInputs(engine, random)).toEqual([]);
      },
    );
    // Registered only for a steady engine, so that other engines' records do not change.
    if (m.steady)
      it('steady: repeating a step changes nothing but t (ADR 0031)', opts, () => {
        expect(checkSteady(engine, random)).toEqual([]);
      });
    it.skipIf(!m.ledgers?.length)('ledgers: close over random runs in the envelope', opts, () => {
      expect(checkLedgers(engine, random)).toEqual([]);
    });
    it.skipIf(!engine.save)(
      'save and restore: a restored run continues bit for bit (P4-D3)',
      opts,
      () => {
        expect(checkSaveRestore(engine, cases, random)).toEqual([]);
      },
    );
    it.skipIf(!options.golden)('golden traces: reproduced bit for bit', opts, () => {
      expect(checkGolden(engine, options.golden!)).toEqual([]);
    });
  });
}
