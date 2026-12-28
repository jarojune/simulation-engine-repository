import { createRng, exact } from '@simengr/kernel';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bytesPerCall, checkAllocation, settledReading } from './allocation.js';
import {
  checkDeterminism,
  checkIdempotentInputs,
  checkInputs,
  checkLedgers,
  checkObservables,
  checkParams,
  checkSaveRestore,
  checkSnapshotNeutrality,
  checkSnapshots,
} from './checks.js';
import { type ClaimRecord, DEFAULT_FAILURE_RATE, claim } from './claim.js';
import { cooling, coolingManifest, coolingParams } from './fixtures/cooling.js';
import { checkGolden, recordGolden } from './golden.js';
import type { AnyEngineV2, RunCase } from './run.js';
import { sampleInputs, sampleParams } from './sample.js';
import { DEFAULT_CASE, conformance, defaultCases } from './suite.js';
import { MODEL_CARD_SECTIONS, checkModelCard, claimIdsIn } from './model-card.js';
import { buildVerification } from './verification.js';
import { checkWorkerDeterminism } from './worker-check.js';

type Cooling = typeof cooling;
type State = ReturnType<Cooling['init']>;

/** The cooling engine with some members replaced. */
const broken = (
  change: Partial<Omit<Cooling, 'manifest'>> & { manifest?: Partial<Cooling['manifest']> },
) =>
  ({ ...cooling, ...change, manifest: { ...coolingManifest, ...change.manifest } }) as AnyEngineV2;

const cases: RunCase[] = [
  { name: 'defaults', params: {}, steps: 300, every: 50 },
  {
    name: 'heater, changes and inputs',
    params: { T0: 500, hA: 3 },
    steps: 300,
    every: 50,
    events: [
      { at: 50, action: 'heat', args: [2000] },
      { at: 100, params: { Tamb: 350 } },
      { at: 150, inputs: { Tamb: 280 } },
      { at: 200, params: { C: 500 } },
    ],
  },
];
const random = { seed: 7, runs: 10, steps: 100 };
const fixture = (name: string) => ({ url: new URL(`./fixtures/${name}.ts`, import.meta.url).href });

describe('conformance checks pass a correct engine', () => {
  it('determinism', () => expect(checkDeterminism(cooling, cases, 1)).toEqual([]));
  it('determinism in a worker', async () => {
    const module = { ...fixture('cooling'), export: 'cooling' };
    expect(await checkWorkerDeterminism(cooling, module, cases, 1)).toEqual([]);
  });
  it('allocation', () => expect(checkAllocation(cooling)).toEqual([]));
  it('observables', () => expect(checkObservables(cooling, cases, 1)).toEqual([]));
  it('snapshots', () => expect(checkSnapshots(cooling, cases, 1)).toEqual([]));
  it('snapshots change no observable', () =>
    expect(checkSnapshotNeutrality(cooling, cases, 1)).toEqual([]));
  it('params', () => expect(checkParams(cooling, random)).toEqual([]));
  it('inputs', () => expect(checkInputs(cooling, random)).toEqual([]));
  it('inputs re-applied', () => expect(checkIdempotentInputs(cooling, random)).toEqual([]));
  it('ledgers', () => expect(checkLedgers(cooling, random)).toEqual([]));
  it('save and restore', () => expect(checkSaveRestore(cooling, cases, random)).toEqual([]));
  it('save and restore: nothing to check without them', () => {
    const { save: _s, restore: _r, ...without } = cooling;
    expect(checkSaveRestore(without as AnyEngineV2, cases, random)).toEqual([]);
  });
  it('golden traces', () => {
    const golden = recordGolden(cooling, cases, { seeds: [1, 2], source: 'test' });
    expect(golden.traces).toHaveLength(4);
    expect(checkGolden(cooling, golden)).toEqual([]);
  });
});

describe('each check fails an engine that breaks its rule', () => {
  let hidden = 0;
  it('determinism: unseeded randomness, and state kept outside the state', () => {
    const random = broken({
      // eslint-disable-next-line no-restricted-properties -- an engine that breaks determinism on purpose
      step: (s, p, dt, r) => (cooling.step(s, p, dt, r), (s.T += Math.random() * 1e-9)),
    });
    expect(checkDeterminism(random, cases, 1)[0]).toMatch(
      /case "defaults", seed 1: a second run first differs at step 50/,
    );
    const leaky = broken({
      step: (s, p, dt, r) => (cooling.step(s, p, dt, r), (s.T += 1e-12 * hidden++)),
    });
    expect(checkDeterminism(leaky, cases, 1)).toHaveLength(2);
  });

  it('determinism in a worker: an engine that runs differently there', async () => {
    const module = { ...fixture('thread-dependent'), export: 'threadDependent' };
    const problems = await checkWorkerDeterminism(cooling, module, cases, 1);
    expect(problems).toEqual([
      'case "defaults", seed 1: the worker\'s run first differs at step 50',
      'case "heater, changes and inputs", seed 1: the worker\'s run first differs at step 50',
    ]);
  });

  it('allocation: a step that makes an array', () => {
    const allocating = broken({
      step: (s, p, dt, r) => {
        (s as State & { scratch?: Float64Array }).scratch = new Float64Array(4);
        cooling.step(s, p, dt, r);
      },
    });
    expect(checkAllocation(allocating)[0]).toMatch(
      /^step allocates \d+\.\d bytes per call on average; the budget is 32$/,
    );
  });

  it('allocation: a step may call the exact maths of the kernel (P4-D1)', () => {
    const x = Float64Array.of(0.3, 1.7, 2.9, 0.8);
    const step = () => {
      const a = x[0]!;
      const b = x[1]!;
      const c = x[2]!;
      const d = x[3]!;
      x[0] = 1 + exact.sin(a) * exact.cos(b) + 0.1 * exact.tan(0.2 * c);
      x[1] = 1 + exact.exp(-b) + exact.log(c) + exact.pow(d, 1.852);
      x[2] = 2 + exact.expm1(-0.5 * a) + exact.log1p(b);
      x[3] = 1 + 0.5 * exact.sin(d);
    };
    for (let i = 0; i < 5000; i++) step();
    // Not a boxed number: 16 bytes each.
    expect(settledReading(() => bytesPerCall(step, 10_000), 8)).toBeLessThan(8);
    expect(x.every(Number.isFinite)).toBe(true);
  });

  describe('allocation: repeated readings', () => {
    /** The readings in turn, then the last one for ever. */
    const readings = (...bytes: number[]) => {
      let i = 0;
      return () => bytes[Math.min(i++, bytes.length - 1)]!;
    };
    it('wait for the compiled code', () => {
      expect(settledReading(readings(240, 240, 119, 0.1, 0, 0), 32, 20)).toBe(0);
    });
    it('are not cleared by stray low ones', () => {
      expect(settledReading(readings(231, 0, 231, -400, 0, 0, 231), 32, 20)).toBe(231);
      expect(settledReading(readings(231, -400, -400, -400, 231), 32, 20)).toBe(231);
    });
  });

  it('observables: missing, undeclared, not finite, and from measure', () => {
    const missing = broken({
      observe: (s, p) => ({ ...cooling.observe(s, p), S: undefined as unknown as number }),
    });
    expect(checkObservables(missing, cases, 1)).toEqual([
      'observe() returns undefined for "S" (first at "defaults", step 50)',
    ]);
    const lacks = broken({
      observe: (s, p) => {
        const { S: _, ...rest } = cooling.observe(s, p);
        return rest as ReturnType<Cooling['observe']>;
      },
    });
    expect(checkObservables(lacks, cases, 1)).toEqual([
      'observe() lacks the declared observable "S" (first at "defaults", step 50)',
    ]);
    const extra = broken({ observe: (s, p) => ({ ...cooling.observe(s, p), Tsq: s.T * s.T }) });
    expect(checkObservables(extra, cases, 1)).toEqual([
      'observe() returns "Tsq", which is not declared (first at "defaults", step 50)',
    ]);
    const nan = broken({
      observe: (s, p) => ({ ...cooling.observe(s, p), T: Number.NaN }),
    });
    expect(checkObservables(nan, cases, 1)).toEqual([
      'observe() returns NaN for "T" (first at "defaults", step 50)',
    ]);
    // NaN is allowed where the manifest says when there is no value; Infinity never is.
    const withNan = (T: number) =>
      broken({
        manifest: {
          observables: coolingManifest.observables.map((o) =>
            o.key === 'T' ? { ...o, nanWhen: 'never, in this test' } : o,
          ),
        },
        observe: (s, p) => ({ ...cooling.observe(s, p), T }),
      });
    expect(checkObservables(withNan(Number.NaN), cases, 1)).toEqual([]);
    expect(checkObservables(withNan(Infinity), cases, 1)).toEqual([
      'observe() returns Infinity for "T" (first at "defaults", step 50)',
    ]);
    const measured = broken({
      manifest: {
        observables: [
          ...coolingManifest.observables,
          { key: 'P', quantity: 'P', kind: 'interval', se: true },
        ],
      },
      measure: () => ({ P: 1 }),
    });
    // se: true asks the host's estimator for a standard error; the engine returns values only.
    expect(checkObservables(measured, cases, 1)).toEqual([]);
    const withSe = broken({
      manifest: measured.manifest,
      measure: () => ({ P: 1, 'P.se': 0.1 }),
    });
    expect(checkObservables(withSe, cases, 1)).toEqual([
      'measure() returns "P.se": standard errors come from the host\'s estimator, not the engine (P3-D3) (first at "defaults", step 100)',
    ]);
  });

  it('observables: present exactly when relevant', () => {
    // A heater power that means something only in mode b.
    const manifest = {
      observables: [
        ...coolingManifest.observables,
        {
          key: 'Ph',
          dimension: { kg: 1, m: 2, s: -3 },
          kind: 'instant' as const,
          relevantWhen: { key: 'mode', values: [1] },
        },
      ],
    };
    const modeCases: RunCase[] = [
      { name: 'mode a', params: { mode: 0 }, steps: 100, every: 50 },
      { name: 'mode b', params: { mode: 1 }, steps: 100, every: 50 },
      {
        name: 'a then b',
        params: { mode: 0 },
        steps: 100,
        every: 50,
        events: [{ at: 50, params: { mode: 1 } }],
      },
    ];
    const withPh = (when: (mode: number) => boolean) =>
      broken({
        manifest,
        observe: (s, p) => ({ ...cooling.observe(s, p), ...(when(p.mode) && { Ph: 0 }) }),
      });
    expect(
      checkObservables(
        withPh((m) => m === 1),
        modeCases,
        1,
      ),
    ).toEqual([]);
    expect(
      checkObservables(
        withPh(() => true),
        modeCases,
        1,
      ),
    ).toEqual([
      'observe() returns "Ph", which is relevant only when "mode" is 1, and it is 0 (first at "mode a", step 50)',
    ]);
    expect(
      checkObservables(
        withPh(() => false),
        modeCases,
        1,
      ),
    ).toEqual(['observe() lacks the declared observable "Ph" (first at "mode b", step 50)']);
  });

  it('observables: measure only between checkpoints with the same params', () => {
    const calls: [number, number][] = [];
    const measuring = broken({
      manifest: {
        observables: [
          ...coolingManifest.observables,
          { key: 'P', quantity: 'P', kind: 'interval' },
        ],
      },
      measure: (a, b) => {
        calls.push([a.t, b.t]);
        return { P: 1 };
      },
    });
    expect(checkObservables(measuring, cases, 1)).toEqual([]);
    // "defaults": all five intervals. The other case changes Tamb in place after step 100 and
    // C, which re-initialises, after step 200, so it skips 100–150 and 200–250.
    expect(calls).toHaveLength(5 + 3);
  });

  it('snapshots: wrong length, and a header that is not finite', () => {
    const long = broken({ snapshot: (s) => Float32Array.of(s.T, s.Tamb, s.Q, s.Qext, 0) });
    expect(checkSnapshots(long, cases, 1)[0]).toMatch(
      /^snapshot does not match its layout: buffer has 5 elements; the layout and its header say 4/,
    );
    const nan = broken({ snapshot: (s) => Float32Array.of(s.T, Number.NaN, s.Q, s.Qext) });
    expect(checkSnapshots(nan, cases, 1)[0]).toMatch(/^snapshot header field "Tamb" is NaN/);
  });

  it('snapshots: one that changes the run, and one that resets a render buffer', () => {
    const rounding = broken({
      snapshot: (s) => {
        s.Q = Math.fround(s.Q);
        return cooling.snapshot!(s);
      },
    });
    expect(checkSnapshotNeutrality(rounding, cases, 1)[0]).toMatch(
      /^taking snapshots changes the run: observable "Q" is .* without them \(first at "defaults", step \d+\)$/,
    );
    // Heat added since the last snapshot, kept only for drawing: a snapshot may reset it.
    const sinceLast = new WeakMap<object, number>();
    const buffered = broken({
      step: (s, p, dt, r) => {
        const q0 = s.Q;
        cooling.step(s, p, dt, r);
        sinceLast.set(s, (sinceLast.get(s) ?? 0) + s.Q - q0);
      },
      snapshot: (s) => {
        const heat = sinceLast.get(s) ?? 0;
        sinceLast.set(s, 0);
        return Float32Array.of(s.T, s.Tamb, heat, s.Qext);
      },
    });
    expect(checkSnapshotNeutrality(buffered, cases, 1)).toEqual([]);
  });

  it('params: an invalid default, and in-place changes that are not undone exactly', () => {
    const badDefault = broken({
      params: { ...coolingParams, mode: { ...coolingParams.mode, default: 1.5 } },
    });
    expect(checkParams(badDefault, random)).toContain(
      'param "mode": the default 1.5 is not a valid value (clamping makes it 1)',
    );
    const forgetful = broken({
      reconfigure: (s, prev, next, r) => {
        const kept = cooling.reconfigure!(s, prev, next, r);
        if (kept) s.Q = 0;
        return kept;
      },
    });
    expect(checkParams(forgetful, random).join('\n')).toMatch(
      /changing "Tamb" in place and back changes the run: observable "Q"/,
    );
    const oneWay = broken({
      reconfigure: (s, prev, next, r) =>
        next.hA >= prev.hA && cooling.reconfigure!(s, prev, next, r),
    });
    expect(checkParams(oneWay, random).join('\n')).toMatch(
      /reconfigure keeps the state when "hA" goes from .* to .*, but not back/,
    );
  });

  it('params: a recount on a change moves the last bits, allowed only where declared', () => {
    // Like Monte Carlo's energy: the value is right, but its rounding is not the running sum's.
    // (The clock here, since it feeds no ledger residual.)
    const recounting = broken({
      reconfigure: (s, prev, next, r) => {
        const kept = cooling.reconfigure!(s, prev, next, r);
        if (kept && prev.Tamb !== next.Tamb) s.t *= 1 + 2 ** -52;
        return kept;
      },
    });
    expect(checkParams(recounting, random).join('\n')).toMatch(
      /changing "Tamb" in place and back changes the run: observable "t"/,
    );
    expect(checkParams(recounting, random, ['Tamb'])).toEqual([]);
    // A real loss is still caught, and the message says what was allowed.
    const forgetful = broken({
      reconfigure: (s, prev, next, r) => {
        const kept = cooling.reconfigure!(s, prev, next, r);
        if (kept && prev.Tamb !== next.Tamb) s.t *= 1 + 1e-9;
        return kept;
      },
    });
    expect(checkParams(forgetful, random, ['Tamb']).join('\n')).toMatch(
      /changing "Tamb" in place and back changes the run, beyond 1e-12 relative: observable "t"/,
    );
    expect(checkParams(cooling, random, ['nope'])).toEqual([
      'recounts lists "nope", which is not a param',
    ]);
  });

  it('params: a change that sets the state, and observables every change restarts, where declared', () => {
    // Like Particle Lab's T, which rescales the velocities: changing it back does not undo it.
    const setting = broken({
      reconfigure: (s, prev, next, r) => {
        const kept = cooling.reconfigure!(s, prev, next, r);
        if (kept && prev.Tamb !== next.Tamb) s.T = next.Tamb;
        return kept;
      },
    });
    expect(checkParams(setting, random).join('\n')).toMatch(
      /changing "Tamb" in place and back changes the run: observable/,
    );
    expect(checkParams(setting, random, [], { sets: ['Tamb'] })).toEqual([]);
    // Like Particle Lab's displacement origin, which every change marks afresh.
    const marking = broken({
      reconfigure: (s, prev, next, r) => {
        const kept = cooling.reconfigure!(s, prev, next, r);
        if (kept) s.t = 0;
        return kept;
      },
    });
    expect(checkParams(marking, random).join('\n')).toMatch(
      /in place and back changes the run: observable "t"/,
    );
    expect(checkParams(marking, random, [], { resets: ['t'] })).toEqual([]);
    // Only the observable named is let off.
    const both = broken({
      reconfigure: (s, prev, next, r) => {
        const kept = cooling.reconfigure!(s, prev, next, r);
        if (kept) [s.t, s.Q] = [0, 0];
        return kept;
      },
    });
    expect(checkParams(both, random, [], { resets: ['t'] }).join('\n')).toMatch(
      /in place and back changes the run: observable "Q"/,
    );
    expect(
      checkParams(cooling, random, ['Tamb'], { sets: ['Tamb', 'nope'], resets: ['nah'] }),
    ).toEqual([
      '"Tamb" is listed both in sets and in recounts',
      'sets lists "nope", which is not a param',
      'resets lists "nah", which is not an observable',
    ]);
  });

  it('inputs: ignored, disturbing, and a mirrored param that re-initialises', () => {
    const ignored = broken({ applyInputs: () => {} });
    expect(checkInputs(ignored, random)[0]).toMatch(
      /^applyInputs then step differs from reconfigure then step for "Tamb": observable/,
    );
    const disturbing = broken({
      applyInputs: (s, inputs) => {
        s.Tamb = inputs.Tamb;
        s.T = Math.fround(s.T);
      },
    });
    expect(checkInputs(disturbing, random).join('\n')).toMatch(
      /applying unchanged inputs before each step changes the run/,
    );
    const slower = broken({ timestep: (p) => (0.01 * p.C) / p.hA / (p.Tamb / 300) });
    expect(checkInputs(slower, random)[0]).toMatch(
      /^input "Tamb" mirrors param "Tamb", but changing it changes the timestep, which a host does not recompute for an input/,
    );
    const reinit = broken({
      reconfigure: (s, prev, next, r) =>
        prev.Tamb === next.Tamb && cooling.reconfigure!(s, prev, next, r),
    });
    expect(checkInputs(reinit, random)[0]).toMatch(
      /^input "Tamb" mirrors param "Tamb", but reconfigure re-initialises when it changes/,
    );
  });

  it('inputs: re-applying the ones in effect changes the run', () => {
    // Like a setConditions that recomputes a derived quantity from scratch each time.
    const recomputing = broken({
      applyInputs: (s, inputs) => {
        if (s.Tamb === inputs.Tamb) s.T = s.T * (1 + Number.EPSILON);
        s.Tamb = inputs.Tamb;
      },
    });
    expect(checkIdempotentInputs(recomputing, random)[0]).toMatch(
      /^applying the inputs in effect again before each step changes the run: observable "T" .*\(first at seed 7, params .*, inputs \{"Tamb":.*\} then \{"Tamb":.*\}\)$/,
    );
    expect(checkIdempotentInputs(broken({ manifest: { inputs: [] } }), random)).toEqual([]);
  });

  it('ledgers: a leak, a bound too tight, and a residual that does not shrink with the step', () => {
    const leak = broken({
      step: (s, p, dt, r) => {
        cooling.step(s, p, dt, r);
        s.Q *= 1 + 1e-9;
      },
    });
    expect(checkLedgers(leak, random)[0]).toMatch(
      /^ledger "energy" does not close: \|balance\| reached .* times its bound/,
    );
    const tight = broken({
      manifest: {
        ledgers: [
          coolingManifest.ledgers![0]!,
          {
            ...coolingManifest.ledgers![1]!,
            tolerance: { class: 'order', order: 1, bound: 1e-9, scale: 'S' },
          },
        ],
      },
    });
    expect(checkLedgers(tight, random)[0]).toMatch(/^ledger "entropy" does not close/);
    // Entropy carried at the surroundings' temperature instead of the body's: off at any step.
    const wrongT = broken({
      manifest: {
        ledgers: [
          coolingManifest.ledgers![0]!,
          {
            ...coolingManifest.ledgers![1]!,
            tolerance: { class: 'order', order: 1, bound: 10, scale: 'S' },
          },
        ],
      },
      step(s, _p, dt) {
        const q = s.hA * (s.Tamb - s.T) * dt;
        s.Sin += q / s.Tamb;
        s.T += q / s.C;
        s.Q += q;
        s.t += dt;
      },
    });
    expect(checkLedgers(wrongT, random)[0]).toMatch(/^ledger "entropy" does not shrink as dt\^1/);
  });

  it('save and restore: a field left out, shared memory, a save that changes the run', () => {
    const save = cooling.save!;
    const restore = cooling.restore!;
    // Forgets the entropy carried in: the restored run's Sin starts again from zero.
    const forgets = broken({
      restore: (data, p) => {
        const s = restore(data, p);
        s.Sin = 0;
        return s;
      },
    });
    expect(checkSaveRestore(forgets, cases, random)).toContainEqual(
      expect.stringMatching(
        /^a restored run differs from the run it was saved from: observable "(Sin|entropyBalance)" is .* \(first at "defaults", seed 7, saved before step \d+, checkpoint at step \d+\)$/,
      ),
    );
    // Keeps the data as its state: overwriting the data overwrites the run. Its states have
    // accessors, so it steps them with its own copy of `step`: passing them to the shared one
    // would make V8 box its numbers, and the allocation check of the suite below would fail.
    const shares = broken({
      step(s, _p, dt) {
        const q = s.hA * (s.Tamb - s.T) * dt;
        s.Sin += q / s.T;
        s.T += q / s.C;
        s.Q += q;
        s.t += dt;
      },
      save: (s) => Float64Array.of(1, s.T, s.Tamb, s.t, s.Q, s.Qext, s.Sin, s.T0, s.C, s.hA),
      restore: (data) => {
        const s = {} as State;
        const keys = ['T', 'Tamb', 't', 'Q', 'Qext', 'Sin', 'T0', 'C', 'hA'] as const;
        keys.forEach((k, i) =>
          Object.defineProperty(s, k, {
            get: () => data[i + 1],
            set: (v: number) => (data[i + 1] = v),
            enumerable: true,
          }),
        );
        return s;
      },
    });
    expect(checkSaveRestore(shares, cases, random)[0]).toMatch(
      /^saving a restored state gives other numbers \(or it shares memory with the data\): element 1 is \d.* against NaN/,
    );
    // Saving cools the body a little after taking its numbers.
    const disturbs = broken({
      save: (s, p) => {
        const data = save(s, p);
        s.T -= 1e-9;
        return data;
      },
    });
    expect(checkSaveRestore(disturbs, cases, random)).toContainEqual(
      expect.stringMatching(/^saving changes the run: observable "T"/),
    );
    // Cannot read what it wrote.
    const throws = broken({
      restore: () => {
        throw new Error('no');
      },
    });
    expect(checkSaveRestore(throws, cases, random)[0]).toMatch(
      /^restore throws on what save returned: no/,
    );
  });

  it('golden traces: a change in the tenth digit', () => {
    const golden = recordGolden(cooling, cases, { seeds: [1], source: 'test' });
    const changed = broken({ timestep: (p) => (0.0100000001 * p.C) / p.hA });
    expect(checkGolden(changed, golden)).toEqual([
      'cooling: defaults · seed 1: first differs at step 50',
      'cooling: heater, changes and inputs · seed 1: first differs at step 50',
    ]);
  });

  it('golden traces: an observable added since the baseline is fine, one removed is not', () => {
    const golden = recordGolden(cooling, cases, { seeds: [1], source: 'test' });
    const added = broken({ observe: (s, p) => ({ ...cooling.observe(s, p), Tsq: s.T * s.T }) });
    expect(checkGolden(added, golden)).toEqual([]);
    const removed = broken({
      observe: (s, p) => {
        const { S: _, Sin: __, ...rest } = cooling.observe(s, p);
        return rest as ReturnType<Cooling['observe']>;
      },
    });
    expect(checkGolden(removed, golden)).toEqual([
      'cooling: defaults · seed 1: the observables "Sin", "S" recorded at the baseline are missing',
      'cooling: heater, changes and inputs · seed 1: the observables "Sin", "S" recorded at the baseline are missing',
    ]);
  });
});

describe('default cases', () => {
  it('run each preset, or the defaults when there are none', () => {
    expect(defaultCases(cooling)).toEqual([DEFAULT_CASE]);
    const presets = [
      { id: 'warm', label: 'Warm', params: { T0: 350 } },
      { id: 'hot', label: 'Hot', params: { T0: 900 } },
    ];
    expect(defaultCases(broken({ manifest: { presets } }))).toEqual([
      { name: 'preset warm', params: { T0: 350 }, steps: 500, every: 50 },
      { name: 'preset hot', params: { T0: 900 }, steps: 500, every: 50 },
    ]);
  });
});

describe('checkModelCard', () => {
  const engine = broken({
    manifest: {
      presets: [
        { id: 'warm', label: 'Warm', params: { T0: 350 } },
        { id: 'hot', label: 'Hot', params: { T0: 900 } },
      ],
    },
  });
  const sections = MODEL_CARD_SECTIONS.filter(
    (s) => !['Presets', 'Claims', 'References'].includes(s),
  ).map((s) => `## ${s}\n\nText.\n`);
  const card = (presets: string[], claims: string[], refs: string[], version = '0.1.0') =>
    [
      `# Cooling: model card\n\n\`cooling\` ${version} · engine contract 2\n`,
      ...sections,
      `## Presets\n\n| Preset | What |\n| --- | --- |\n${presets.map((p) => `| \`${p}\` | x |`).join('\n')}\n`,
      `## Claims\n\n| Class | Claim | Statement |\n| --- | --- | --- |\n${claims.map((c) => `| X | \`${c}\` | x |`).join('\n')}\n`,
      `## References\n\n${refs.map((r) => `- **${r}**: x`).join('\n')}\n`,
    ].join('\n');
  const refs = coolingManifest.references.map((r) => r.key);

  it('finds the claim ids an engine tags in its tests', () => {
    const src = `it('a @claim:cooling/energy test', …); it('b @claim:cooling/order @concept:x'); it('@claim:other/energy')`;
    expect(claimIdsIn('cooling', [src, src])).toEqual(['energy', 'order']);
  });

  it('passes a card in step with the manifest', () => {
    expect(checkModelCard(engine, card(['warm', 'hot'], ['energy'], refs), ['energy'])).toEqual([]);
  });

  it('finds each way a card falls out of step', () => {
    expect(
      checkModelCard(
        engine,
        card(['warm', 'cold'], ['energy', 'gone'], [...refs, 'extra'], '0.0.9').replace(
          '## Units',
          '## Unit',
        ),
        ['energy', 'order'],
      ),
    ).toEqual([
      'the model card has no "## Units"',
      'the model card does not name version 0.1.0 and contract 2',
      'preset "hot" is not listed in the model card',
      'the model card lists preset "cold", which the engine does not have',
      'claim "order" is not listed in the model card',
      'the model card lists claim "gone", which the engine does not have',
      'the model card lists reference "extra", which the engine does not have',
    ]);
  });
});

describe('random runs stay inside the envelope', () => {
  it('params and inputs', () => {
    const rng = createRng(3);
    for (let i = 0; i < 200; i++) {
      const p = sampleParams(cooling, rng);
      expect(p.hA).toBeGreaterThanOrEqual(0.01);
      expect(p.hA).toBeLessThanOrEqual(10);
      expect([0, 1, 2]).toContain(p.mode);
      const inputs = sampleInputs(cooling, rng);
      expect(inputs.Tamb).toBeGreaterThanOrEqual(250);
      expect(inputs.Tamb).toBeLessThanOrEqual(600);
    }
  });
});

describe('claim()', () => {
  const ctx = (name: string) =>
    ({ task: { name, meta: {} } }) as unknown as Parameters<typeof claim>[0];
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('records the measurement in the test metadata', () => {
    const c = ctx('conserves energy @claim:cooling/energy @concept:x');
    claim(c, { measured: 1e-14, tolerance: 1e-13 });
    claim(c, { measured: -2e-14, tolerance: 1e-13, seeds: [1, 2] });
    expect(c.task.meta.claims).toEqual([
      { id: 'cooling/energy', measured: 1e-14, tolerance: 1e-13 },
      { id: 'cooling/energy', measured: -2e-14, tolerance: 1e-13, seeds: [1, 2] },
    ]);
  });

  it('fails beyond the tolerance, and without exactly one tag', () => {
    expect(() =>
      claim(ctx('x @claim:cooling/energy'), { measured: 2e-13, tolerance: 1e-13 }),
    ).toThrow('cooling/energy: measured 2e-13, beyond the tolerance 1e-13');
    expect(() => claim(ctx('untagged'), { measured: 0, tolerance: 1 })).toThrow(/has 0/);
    expect(() => claim(ctx('x @claim:a/b @claim:a/c'), { measured: 0, tolerance: 1 })).toThrow(
      /has 2/,
    );
    expect(() => claim(ctx('x @claim:a/b'), { measured: Number.NaN, tolerance: 1 })).toThrow(
      /is NaN/,
    );
    expect(() => claim(ctx('x @claim:a/b'), { measured: 0, tolerance: 0 })).toThrow(/not positive/);
  });

  it('records a statistical claim’s designed failure rate (P3-D9)', () => {
    const c = ctx('speeds follow Maxwell–Boltzmann @claim:gas/speeds');
    claim(c, { measured: 0.01, tolerance: 0.02, statistical: true });
    claim(c, { measured: 0.01, tolerance: 0.02, statistical: { failureRate: 1e-4 } });
    expect(c.task.meta.claims).toEqual([
      { id: 'gas/speeds', measured: 0.01, tolerance: 0.02, failureRate: DEFAULT_FAILURE_RATE },
      { id: 'gas/speeds', measured: 0.01, tolerance: 0.02, failureRate: 1e-4 },
    ]);
    expect(DEFAULT_FAILURE_RATE).toBe(0.001);
    for (const failureRate of [0, 1, Number.NaN])
      expect(() =>
        claim(ctx('x @claim:a/b'), { measured: 0, tolerance: 1, statistical: { failureRate } }),
      ).toThrow(/the designed failure rate .* is not between 0 and 1/);
  });

  it('records the base seed of a random-seed run (P3-D7)', () => {
    vi.stubEnv('SIMENGR_SEEDS', 'random');
    vi.stubEnv('SIMENGR_SEED_BASE', '42');
    const c = ctx('x @claim:a/b');
    claim(c, { measured: 0, tolerance: 1, seeds: [9] });
    expect(c.task.meta.claims).toEqual([
      { id: 'a/b', measured: 0, tolerance: 1, seeds: [9], seedBase: 42 },
    ]);
  });
});

describe('buildVerification', () => {
  it('collects the conformance checks and this engine’s claims, with the worst measurement', () => {
    const v = buildVerification(
      {
        testResults: [
          {
            name: '/repo/engines/cooling/src/cooling.test.ts',
            assertionResults: [
              {
                title: 'determinism',
                fullName: 'cooling: conformance determinism',
                ancestorTitles: ['cooling: conformance'],
                status: 'passed',
              },
              {
                title: 'ledgers',
                fullName: 'cooling: conformance ledgers',
                ancestorTitles: ['cooling: conformance'],
                status: 'failed',
              },
              {
                title: 'conserves energy @claim:cooling/energy',
                fullName: 'physics conserves energy @claim:cooling/energy',
                ancestorTitles: ['physics'],
                status: 'passed',
                meta: {
                  claims: [
                    { id: 'cooling/energy', measured: 1e-14, tolerance: 1e-13 },
                    { id: 'cooling/energy', measured: 5e-14, tolerance: 1e-13, seeds: [2] },
                  ],
                },
              },
              {
                title: 'settles @claim:cooling/steady',
                fullName: 'physics settles @claim:cooling/steady',
                ancestorTitles: ['physics'],
                status: 'passed',
              },
              {
                title: 'other engine @claim:heating/x',
                fullName: 'x',
                ancestorTitles: [],
                status: 'passed',
              },
            ],
          },
        ],
      },
      {
        engine: 'cooling',
        version: '0.1.0',
        commit: 'abc',
        generated: '2026-12-11T00:00:00.000Z',
        root: '/repo',
      },
    );
    expect(v).toEqual({
      schema: 2,
      engine: 'cooling',
      version: '0.1.0',
      commit: 'abc',
      generated: '2026-12-11T00:00:00.000Z',
      seeds: { mode: 'fixed' },
      conformance: [
        { check: 'determinism', status: 'passed' },
        { check: 'ledgers', status: 'failed' },
      ],
      claims: [
        {
          id: 'cooling/energy',
          test: 'physics conserves energy @claim:cooling/energy',
          file: 'engines/cooling/src/cooling.test.ts',
          status: 'passed',
          measured: 5e-14,
          tolerance: 1e-13,
          seeds: [2],
        },
        {
          id: 'cooling/steady',
          test: 'physics settles @claim:cooling/steady',
          file: 'engines/cooling/src/cooling.test.ts',
          status: 'passed',
        },
      ],
      summary: { claims: 2, claimsPassed: 2, checks: 2, checksPassed: 1, checksSkipped: 0 },
    });
  });

  const report = (claims: ClaimRecord[]) => ({
    testResults: [
      {
        name: '/repo/engines/gas/src/gas.test.ts',
        assertionResults: [
          {
            title: 'speeds @claim:gas/speeds',
            fullName: 'gas speeds @claim:gas/speeds',
            ancestorTitles: ['gas'],
            status: 'passed',
            meta: { claims },
          },
        ],
      },
    ],
  });
  const meta = { engine: 'gas', version: '0.1.0', commit: 'abc', root: '/repo' };

  it('records the designed failure rate and the base seed the claims recorded', () => {
    const v = buildVerification(
      report([
        { id: 'gas/speeds', measured: 1, tolerance: 2, failureRate: 1e-3, seedBase: 42 },
        { id: 'gas/speeds', measured: 1.5, tolerance: 2, failureRate: 1e-3, seedBase: 42 },
      ]),
      meta,
    );
    expect(v.seeds).toEqual({ mode: 'random', base: 42 });
    expect(v.claims[0]).toMatchObject({ measured: 1.5, failureRate: 1e-3 });
    expect(
      buildVerification(report([]), { ...meta, seeds: { mode: 'random', base: 7 } }).seeds,
    ).toEqual({ mode: 'random', base: 7 });
  });

  it('refuses claims from runs with different base seeds', () => {
    expect(() =>
      buildVerification(
        report([
          { id: 'gas/speeds', measured: 1, tolerance: 2, seedBase: 1 },
          { id: 'gas/speeds', measured: 1, tolerance: 2, seedBase: 2 },
        ]),
        meta,
      ),
    ).toThrow('the claims recorded different base seeds (1, 2): one run has one base');
  });
});

// The generated suite itself, on the correct engine.
conformance(cooling, {
  module: { ...fixture('cooling'), export: 'cooling' },
  cases,
  golden: recordGolden(cooling, cases, { seeds: [1], source: 'test' }),
  runs: 10,
  steps: 100,
});
