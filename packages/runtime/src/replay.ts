/**
 * Replaying a run record (docs/phase-4-plan.md, P4-D2): run the engine again from the record's
 * start, make the same changes at the same step counts, and compare every checkpoint.
 */

import { isEngineV2 } from '@simengr/kernel';
import { type AnyEngine, EngineDriver } from './driver.js';
import {
  type RecordNumber,
  type RunRecord,
  checkRunRecord,
  decodeNumber,
  decodeValues,
} from './run-record.js';

/** The first observable that differs between a record and its replay. */
export interface ReplayDifference {
  readonly step: number;
  /** The observable, or null when one side has no checkpoint at this step. */
  readonly key: string | null;
  /** As the record holds it; undefined if the record has no such checkpoint or key. */
  readonly recorded: RecordNumber | undefined;
  /** As the replay gave it; undefined if the replay has no such checkpoint or key. */
  readonly replayed: RecordNumber | undefined;
}

export interface ReplayResult {
  /** Whether every checkpoint matched, bit for bit. */
  readonly matched: boolean;
  /** Checkpoints compared up to and including the first difference, or all of them. */
  readonly compared: number;
  /** The first difference, or null. */
  readonly difference: ReplayDifference | null;
  /** The replay's own record of the run, with its checkpoints. */
  readonly record: RunRecord;
}

/**
 * Replay `record` on `engine` and compare every checkpoint with it. Two numbers match when
 * they are the same double (−0 and 0 differ; NaN matches NaN). Throws if the record is not
 * well formed, or is of another engine or another version of it: a record replays bit for bit
 * only on the version that wrote it.
 */
export function replay(engine: AnyEngine, record: RunRecord): ReplayResult {
  return replayRun(engine, record).result;
}

/** A replay, and the driver that ran it. */
export interface ReplayedRun {
  readonly result: ReplayResult;
  /**
   * The driver after the replay: at the record's last step, still recording, with the record's
   * `every`. A host carries on the run from here, and its record goes on from the replayed one.
   */
  readonly driver: EngineDriver;
}

/**
 * Replay `record` as `replay` does, and return the driver too, so a host (SimHost, a worker)
 * can carry on from the end of the replayed run. Throws as `replay` does.
 */
export function replayRun(engine: AnyEngine, record: RunRecord): ReplayedRun {
  const problems = checkRunRecord(record);
  if (problems.length) throw new Error(`Not a valid run record: ${problems.join('; ')}`);
  if (!isEngineV2(engine)) throw new Error(`Engine "${engine.id}" is not on contract v2`);
  if (record.engine !== engine.id)
    throw new Error(`The run record is of engine "${record.engine}", not "${engine.id}"`);
  if (record.version !== engine.manifest.version)
    throw new Error(
      `The run record is of ${engine.id} ${record.version}; this is ${engine.manifest.version}`,
    );

  const params = decodeValues(record.params);
  const driver = new EngineDriver(engine, params, record.seed, record.model);
  if (record.start)
    driver.restore({
      engine: record.engine,
      version: record.version,
      seed: record.seed,
      params,
      inputs: record.start.inputs && decodeValues(record.start.inputs),
      rng: record.start.rng.map(decodeNumber),
      state: Float64Array.from(record.start.state, decodeNumber),
      ...(driver.model === undefined ? {} : { model: driver.model }),
    });
  driver.startRecording({ every: record.every });

  let at = 0;
  for (const e of record.events) {
    if (e.step > at) {
      driver.tick(e.step - at, false);
      at = e.step;
    }
    switch (e.type) {
      case 'params':
        driver.setParams(decodeValues(e.params));
        break;
      case 'inputs':
        driver.setInputs(decodeValues(e.inputs));
        break;
      case 'action':
        driver.dispatch(e.name, e.args.map(decodeNumber));
        break;
      case 'reset':
        driver.reset(e.seed);
        break;
    }
  }
  if (record.steps > at) driver.tick(record.steps - at, false);
  const mine = driver.record();
  const result = (compared: number, difference: ReplayDifference | null): ReplayedRun => ({
    result: { matched: difference === null, compared, difference, record: mine },
    driver,
  });

  const theirs = new Map(record.checkpoints.map((c) => [c.step, c]));
  const steps = [...new Set([...theirs.keys(), ...mine.checkpoints.map((c) => c.step)])].sort(
    (a, b) => a - b,
  );
  const ours = new Map(mine.checkpoints.map((c) => [c.step, c]));
  let compared = 0;
  for (const step of steps) {
    compared++;
    const a = theirs.get(step)?.obs;
    const b = ours.get(step)?.obs;
    if (!a || !b)
      return result(compared, { step, key: null, recorded: undefined, replayed: undefined });
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
      if (a[key] !== b[key])
        return result(compared, { step, key, recorded: a[key], replayed: b[key] });
  }
  return result(compared, null);
}
