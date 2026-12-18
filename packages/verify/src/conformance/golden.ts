/**
 * Golden traces (P2-D5): hashes of every observable and of the snapshot at checkpoints of a
 * run, so a change that alters any number for a given run cannot ship by accident, and a
 * mismatch says at which step the runs first differ.
 *
 * Observables are hashed with SHA-256 as IEEE-754 binary64 bits, keys sorted (key, NUL, 8 bytes
 * little-endian); the snapshot as its stored bytes (binary32). The format is the one the phase
 * 2 baseline was recorded in (docs/spikes/phase2-baseline/).
 *
 * `checkGolden` hashes only the observables the recording had (the keys of each trace's
 * `final`), so an engine may add an observable, such as a ledger residual, and still reproduce
 * its baseline. Every recorded observable must still be there, with the same bits.
 */

import { createHash } from 'node:crypto';
import { clampParams, defaultParams } from '@simengr/kernel';
import { isEngineV2 } from '@simengr/kernel';
import type { JsonValue, Observables } from '@simengr/kernel';
import {
  type AnyEngine,
  type AnyEngineV2,
  type RunCase,
  type RunEvent,
  type Values,
  observe,
  simulate,
} from './run.js';

export interface Checkpoint {
  readonly step: number;
  readonly epoch: number;
  readonly obs: string;
  readonly snapshot: string;
  /** The per-element results' hash, for an engine with `results` (ADR 0027). */
  readonly results?: string;
}

export interface CaseTrace {
  readonly name: string;
  readonly seed: number;
  /** The start params, clamped and complete. */
  readonly params: Values;
  readonly steps: number;
  readonly every: number;
  readonly events: readonly RunEvent[];
  /** The case's model, when it named one (ADR 0027); otherwise the engine's first example. */
  readonly model?: JsonValue;
  readonly checkpoints: readonly Checkpoint[];
  /** The last observables, as numbers, to help find what changed. */
  readonly final: Values;
}

export interface GoldenFile {
  readonly engine: string;
  /** What the traces were recorded from, e.g. 'jarojune/thermo-explore@<commit>'. */
  readonly source: string;
  readonly node: string;
  readonly hash: 'sha256';
  readonly traces: readonly CaseTrace[];
}

/** Hash the observables, or only those in `keys`. */
export function hashObservables(obs: Observables, keys?: readonly string[]): string {
  const h = createHash('sha256');
  const bytes = new DataView(new ArrayBuffer(8));
  const nul = new Uint8Array(1);
  for (const key of (keys ?? Object.keys(obs)).toSorted()) {
    h.update(key, 'utf8');
    h.update(nul);
    bytes.setFloat64(0, obs[key]!, true);
    h.update(new Uint8Array(bytes.buffer));
  }
  return h.digest('hex');
}

export function hashSnapshot(buf: Float32Array | undefined): string {
  if (!buf) return '';
  return createHash('sha256')
    .update(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength))
    .digest('hex');
}

/**
 * Hash per-element results: keys sorted, each as key, NUL, its length as a little-endian
 * uint32, then its elements as binary64 little-endian.
 */
export function hashResults(results: Readonly<Record<string, Float64Array>>): string {
  const h = createHash('sha256');
  const len = new DataView(new ArrayBuffer(4));
  for (const key of Object.keys(results).toSorted()) {
    const a = results[key]!;
    h.update(key, 'utf8');
    h.update(new Uint8Array(1));
    len.setUint32(0, a.length, true);
    h.update(new Uint8Array(len.buffer));
    const bytes = new DataView(new ArrayBuffer(8 * a.length));
    for (let i = 0; i < a.length; i++) bytes.setFloat64(8 * i, a[i]!, true);
    h.update(new Uint8Array(bytes.buffer));
  }
  return h.digest('hex');
}

/**
 * Run a case and hash it at each checkpoint: every observable, or only those in `keys`. `final`
 * has every observable either way.
 */
export function traceCase(
  engine: AnyEngine,
  c: RunCase,
  seed: number,
  keys?: readonly string[],
): CaseTrace {
  const checkpoints: Checkpoint[] = [];
  const withResults = isEngineV2(engine) && !!engine.results;
  const last = simulate(engine, c, seed, ({ step, epoch, state, params }) => {
    const point: Checkpoint = {
      step,
      epoch,
      obs: hashObservables(engine.observe(state, params) as Observables, keys),
      snapshot: hashSnapshot(engine.snapshot?.(state)),
    };
    checkpoints.push(
      withResults
        ? { ...point, results: hashResults((engine as AnyEngineV2).results!(state)) }
        : point,
    );
  });
  const start = traceStart(engine, c);
  return {
    name: c.name,
    seed,
    params: start,
    steps: c.steps,
    every: c.every,
    events: c.events ?? [],
    ...(c.model === undefined ? {} : { model: c.model }),
    checkpoints,
    final: observe(engine, last.state, last.params),
  };
}

function traceStart(engine: AnyEngine, c: RunCase): Values {
  return clampParams(engine.params, { ...defaultParams(engine.params), ...c.params });
}

/** Trace every case for every seed. */
export function recordGolden(
  engine: AnyEngine,
  cases: readonly RunCase[],
  options: { readonly seeds: readonly number[]; readonly source: string },
): GoldenFile {
  const traces: CaseTrace[] = [];
  for (const c of cases) for (const seed of options.seeds) traces.push(traceCase(engine, c, seed));
  return {
    engine: engine.id,
    source: options.source,
    node: process.version,
    hash: 'sha256',
    traces,
  };
}

/** The first checkpoint where two traces of one case differ, if any. */
export function firstDifference(expected: CaseTrace, actual: CaseTrace): number | undefined {
  const n = Math.max(expected.checkpoints.length, actual.checkpoints.length);
  for (let i = 0; i < n; i++) {
    const e = expected.checkpoints[i];
    const a = actual.checkpoints[i];
    if (
      !e ||
      !a ||
      e.obs !== a.obs ||
      e.snapshot !== a.snapshot ||
      e.epoch !== a.epoch ||
      e.results !== a.results
    )
      return (e ?? a)!.step;
  }
  return undefined;
}

/** Differences between two recordings, as readable lines (empty when they match). */
export function compareGolden(expected: GoldenFile, actual: GoldenFile): string[] {
  const out: string[] = [];
  const key = (t: CaseTrace) => `${t.name} · seed ${t.seed}`;
  const got = new Map(actual.traces.map((t) => [key(t), t]));
  for (const e of expected.traces) {
    const a = got.get(key(e));
    if (!a) {
      out.push(`${expected.engine}: ${key(e)}: missing`);
      continue;
    }
    const lost = Object.keys(e.final).filter((k) => !(k in a.final));
    if (lost.length) {
      out.push(
        `${expected.engine}: ${key(e)}: the observable${lost.length > 1 ? 's' : ''} ${lost.map((k) => `"${k}"`).join(', ')} recorded at the baseline ${lost.length > 1 ? 'are' : 'is'} missing`,
      );
      continue;
    }
    const step = firstDifference(e, a);
    if (step !== undefined)
      out.push(`${expected.engine}: ${key(e)}: first differs at step ${step}`);
  }
  return out;
}

/**
 * Rerun every trace of a recording on `engine` and compare (empty when all match), hashing only
 * the observables each trace recorded.
 */
export function checkGolden(engine: AnyEngine, expected: GoldenFile): string[] {
  const traces = expected.traces.map((t) =>
    traceCase(
      engine,
      {
        name: t.name,
        params: t.params,
        steps: t.steps,
        every: t.every,
        events: t.events,
        ...(t.model === undefined ? {} : { model: t.model }),
      },
      t.seed,
      Object.keys(t.final),
    ),
  );
  return compareGolden(expected, { ...expected, traces });
}
