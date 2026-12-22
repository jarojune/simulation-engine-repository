/**
 * Phase 5, step 7 spike: steps of varying length, measured (docs/spikes/phase5-step7.md).
 * Usage: tsx tools/phase5-step7/step-lengths.ts
 */

import { builtInEngines } from '../../packages/protocol/src/engines.js';
import { ProtocolServer } from '../../packages/protocol/src/server.js';
import { readSweepFile } from '../../packages/protocol/src/sweep.js';
import {
  clampParams,
  createRng,
  defaultParams,
  exampleModel,
} from '../../packages/kernel/src/index.js';
import type { EngineV2 } from '../../packages/kernel/src/index.js';
import { EngineDriver, checkRunRecord, replay } from '../../packages/runtime/src/index.js';
import type { AnyEngine, Frame, RunRecord } from '../../packages/runtime/src/index.js';
import { allowedResidual } from '../../packages/verify/src/conformance/checks.js';
import { eventTank } from './event-tank.js';
import { Clock, FLOOR, FLOOR_ULPS, landing, shortest, ulp } from './landing.js';

const tank = eventTank as unknown as AnyEngine;
const DAY = 86_400;
interface Reply {
  ok: boolean;
  result?: { run?: string; obs?: Record<string, number> };
  error?: unknown;
}
const say = (...x: unknown[]) => console.log(...x);
const same = (a: object, b: object) => JSON.stringify(a) === JSON.stringify(b);

/** The run of `landing(engine)` for `time`, by `cover`. */
function covered(engine: AnyEngine, params: Record<string, number>, time: number) {
  const landed = landing(engine);
  const driver = new EngineDriver(landed.engine, params);
  const clock = new Clock(driver, landed);
  const { frame } = clock.cover(time);
  return { frame, lengths: landed.lengths };
}

/** The tank without its orifice has an exact answer: its events in closed form. */
function exactEvents(until: number): number[] {
  const p = defaultParams(eventTank.params);
  const pattern = [0.5, 1.5, 1, 0.25];
  let t = 0;
  let level = p.level0;
  let on = 1;
  let k = 0;
  const out: number[] = [];
  for (;;) {
    const net = on * p.pump - p.demand * pattern[k % 4]!;
    const change = (k + 1) * p.period;
    const hit = t + (((net > 0 ? p.high : p.low) - level) * p.area) / net;
    const switches = net > 0 === (on === 1);
    if (switches && hit < change) {
      t = hit;
      level = net > 0 ? p.high : p.low;
      on = 1 - on;
    } else {
      level += ((change - t) * net) / p.area;
      t = change;
      k++;
    }
    if (t > until) return out;
    out.push(t);
  }
}

say('1. Fixed-step engines through the same stepping code');
for (const [id, engine] of Object.entries(builtInEngines)) {
  const runs = [engine, landing(engine).engine].map((e) => {
    const d = new EngineDriver(e, {}, 3);
    d.startRecording({ every: 50 });
    d.tick(300, false);
    return d.record();
  });
  say(`   ${id.padEnd(16)} record identical: ${same(runs[0]!, runs[1]!)}`);
}

say('\n2. Event times over 10 days, against the closed form (no orifice)');
{
  const exact = exactEvents(10 * DAY);
  for (const mode of ['with maxStep', 'without'] as const) {
    const engine = mode === 'without' ? ({ ...tank, maxStep: undefined } as AnyEngine) : tank;
    const landed = landing(engine);
    const d = new EngineDriver(landed.engine);
    const seen: number[] = [];
    let onStep = 0;
    let n = 0;
    let f = d.tick(0, false);
    while (f.obs.t! < 10 * DAY) {
      const before = f.obs.events!;
      f = d.tick(1, false);
      n++;
      if (f.obs.events! > before) {
        seen.push(f.obs.tEvent!);
        if (f.obs.tEvent === f.obs.t) onStep++;
      }
    }
    const worst = Math.max(
      ...seen
        .filter((t) => t <= 10 * DAY)
        .map((t) => Math.min(...exact.map((x) => Math.abs(x - t)))),
    );
    say(
      `   ${mode.padEnd(13)} ${n} steps, ${f.obs.events} events (exact ${exact.length} by 10 d), ` +
        `${onStep} at the end of a step; worst time error ${worst.toExponential(1)} s; ` +
        `ledger ${f.obs.balance!.toExponential(1)} m³; t = ${f.obs.t}`,
    );
  }
}

say('\n3. With an orifice (flows held over a step): level after 1 day against a 1 s run');
{
  const leak = { leak: 0.002 };
  const fine = covered(tank, { ...leak, dt: 1 }, DAY).frame.obs.level!;
  for (const dt of [3600, 1800, 900, 450, 225]) {
    const a = covered(tank, { ...leak, dt }, DAY);
    const b = covered({ ...tank, maxStep: undefined } as AnyEngine, { ...leak, dt }, DAY);
    say(
      `   dt ${String(dt).padStart(4)} s: with maxStep ${(a.frame.obs.level! - fine).toExponential(2)} m ` +
        `(${a.lengths.length} steps), without ${(b.frame.obs.level! - fine).toExponential(2)} m (${b.lengths.length}); ` +
        `between them ${(a.frame.obs.level! - b.frame.obs.level!).toExponential(1)} m`,
    );
  }
}

say('\n4. A host asks for a day');
{
  const plain = new EngineDriver(landing(tank).engine);
  say(`   the driver as it is, advance(86400): t = ${plain.advance(DAY).obs.t}`);
  const la = landing(tank);
  const ca = new Clock(new EngineDriver(la.engine), la);
  say(`   counting time, advance(86400): t = ${ca.advance(DAY).frame.obs.t}`);
  say(`   cover(86400): t = ${covered(tank, {}, DAY).frame.obs.t}`);
  const rng = createRng(11);
  let differ = 0;
  for (let run = 0; run < 200; run++) {
    const l = landing(tank);
    const c = new Clock(new EngineDriver(l.engine, { leak: 0.002 }), l);
    let left = 5 * DAY;
    while (left > 0) {
      const x = Math.min(left, rng.uniform(1, 20_000));
      c.advance(x);
      left -= x;
    }
    const w = landing(tank);
    new Clock(new EngineDriver(w.engine, { leak: 0.002 }), w).advance(5 * DAY);
    const n = Math.min(l.lengths.length, w.lengths.length);
    if (
      !same(l.lengths.slice(0, n), w.lengths.slice(0, n)) ||
      Math.abs(l.lengths.length - w.lengths.length) > 1
    )
      differ++;
  }
  say(`   5 days in random pieces, 200 times: ${differ} runs took other steps than one call did`);
}

say('\n5. Run records, replay and the protocol');
{
  const l = landing(tank);
  const d = new EngineDriver(l.engine, { leak: 0.002 });
  const c = new Clock(d, l);
  d.startRecording({ every: 5 });
  const rng = createRng(5);
  let time = 0;
  let f: Frame = d.tick(0, false);
  for (let i = 0; i < 60; i++) {
    d.setInputs({ demandMultiplier: rng.uniform(0, 2) });
    const x = rng.uniform(10, 15_000);
    time += x;
    f = c.cover(x).frame;
  }
  const record = JSON.parse(JSON.stringify(d.record())) as RunRecord;
  say(
    `   60 covers of random length with changing inputs: ${record.steps} steps, t − asked = ` +
      `${(f.obs.t! - time).toExponential(1)} s of ${time.toFixed(0)}; ` +
      `${record.events.filter((e) => e.type === 'action').length} step lengths logged`,
  );
  const r = replay(landing(tank).engine, record);
  say(`   replay: matched ${r.matched}, ${r.compared} checkpoints`);
  const server = new ProtocolServer({ 'event-tank': landing(tank).engine });
  const reply = JSON.parse(server.handleLine(JSON.stringify({ id: 1, op: 'replay', record }))) as {
    result: { matched: boolean };
  };
  say(`   replay through the protocol: matched ${reply.result.matched}`);
  const blind = replay(landing({ ...tank, maxStep: undefined } as AnyEngine).engine, record);
  say(
    `   replay by a host that ignores maxStep: matched ${blind.matched}, first difference at step ` +
      `${blind.difference?.step} (${blind.difference?.key})`,
  );
}

say('\n6. Slivers: a host stops a hair before each event');
for (const share of [0, 1e-9]) {
  const l = landing(tank, { share, ulps: 0 });
  const d = new EngineDriver(l.engine);
  let short = 0;
  const m = (eventTank as unknown as { maxStep(s: unknown, p: unknown): number }).maxStep;
  const state = () => (d as unknown as { state: unknown }).state;
  for (let i = 0; i < 400; i++) {
    const tau = m(state(), d.params);
    if (tau < d.timestep && tau > shortest(d.timestep, l.time.hi))
      d.dispatch('setNextStep', [tau * (1 - 1e-15)]);
    d.tick(1, false);
    if (l.lengths.at(-1)! < 1e-6 * d.timestep) short++;
  }
  const o = d.tick(0, false).obs;
  say(
    `   floor ${share}: ${short} of 400 steps under 1e-6 of the timestep, shortest ` +
      `${Math.min(...l.lengths).toExponential(1)} s, ledger ${o.balance!.toExponential(1)}, events ${o.events}`,
  );
}

say('\n7. Every engine given random step lengths up to its own timestep (300 steps, 20 runs)');
for (const [id, engine] of Object.entries(builtInEngines)) {
  const e = engine as unknown as EngineV2<Record<string, number>, Record<string, number>, unknown>;
  const rng = createRng(17);
  let worstT = 0;
  const worst: Record<string, number> = {};
  for (const preset of e.manifest.presets ?? [])
    for (let run = 0; run < 20; run++) {
      const p = clampParams(e.params, { ...defaultParams(e.params), ...preset.params });
      const r = createRng(run + 1);
      const mi = e.manifest.modelInput;
      const model =
        mi && (preset.model ? exampleModel(e.manifest, preset.model) : mi.examples[0])!.model;
      const s = mi ? e.init(p, r, model) : e.init(p, r);
      const dt = e.timestep(p);
      let t = e.observe(s, p).t!;
      for (let i = 0; i < 300; i++) {
        const h = dt * rng.uniform(0.01, 1);
        e.step(s, p, h, r);
        t += h;
      }
      const o = e.observe(s, p);
      worstT = Math.max(worstT, Math.abs(o.t! / t - 1));
      for (const l of e.manifest.ledgers ?? []) {
        const share = Math.abs(o[l.residual]!) / allowedResidual(l.tolerance, o, p);
        worst[l.id] = Math.max(worst[l.id] ?? 0, share);
      }
    }
  say(
    `   ${id.padEnd(16)} unit ${e.manifest.timeUnit ?? 's'}; t against Σ dt: ${worstT.toExponential(1)}; ` +
      `ledgers, share of tolerance: ${Object.entries(worst)
        .map(([k, v]) => `${k} ${v.toPrecision(2)}`)
        .join(', ')}`,
  );
}

say('\n8. Why `advance` must not apply inputs or ask before it knows it will step');
{
  const e = builtInEngines['pipe-network'] as unknown as EngineV2<
    Record<string, number>,
    Record<string, number>,
    unknown
  >;
  const p = defaultParams(e.params);
  const run = (peek: boolean) => {
    const s = e.init(p, createRng(1), e.manifest.modelInput!.examples[0]!.model);
    const dt = e.timestep(p);
    const base = { demandMultiplier: 1, headShift: 0 };
    e.applyInputs!(s, base, p);
    e.step(s, p, dt, createRng(1));
    const before = e.observe(s, p);
    if (peek) e.applyInputs!(s, { demandMultiplier: 1.4, headShift: 5 }, p);
    const between = e.observe(s, p);
    if (peek) e.step(s, p, 0, createRng(1)); // a solve, as maxStep would need
    e.applyInputs!(s, { demandMultiplier: 0.7, headShift: 0 }, p);
    e.step(s, p, dt, createRng(1));
    return { moved: Object.keys(before).filter((k) => before[k] !== between[k]), s };
  };
  const a = run(true);
  const b = run(false);
  const fa = e.results!(a.s).flows!;
  const fb = e.results!(b.s).flows!;
  let bits = 0;
  let worst = 0;
  fa.forEach((x, i) => {
    if (x !== fb[i]) bits++;
    worst = Math.max(worst, Math.abs(x / fb[i]! - 1));
  });
  say(`   applying new inputs without stepping moved: ${a.moved.join(', ') || 'nothing'}`);
  say(
    `   a solve that is then not stepped: ${bits} of ${fa.length} later flows differ, by up to ` +
      `${worst.toExponential(1)} relative`,
  );
}

say('\n9. The time reached: 20,000 requests of random length, cover and advance mixed');
{
  const vib = builtInEngines['vibration-lab']!;
  const cases: [string, AnyEngine, Record<string, number>][] = [
    ['tank, 3600 s', tank, { leak: 0.002 }],
    ['tank, 700 s', tank, { leak: 0.002, dt: 700 }],
    ['vibration-lab', vib, { stepsPerPeriod: 20, driveFrequency: 0.1, k: 1, m: 10 }],
  ];
  const ends: number[][] = [];
  for (const [name, engine, params] of cases) {
    const l = landing(engine);
    const d = new EngineDriver(l.engine, params);
    const c = new Clock(d, l);
    const rng = createRng(23);
    const plan = createRng(29);
    const end: number[] = [];
    let missed = 0;
    let apart = 0;
    let engineT = 0;
    for (let i = 0; i < 20_000; i++) {
      // Requests come in all sizes, some a hair off a whole number of 3600 s.
      const u = plan.next();
      const x =
        u < 0.2
          ? 3600 * (1 + 1e-13 * plan.uniform(-9, 9))
          : u < 0.3
            ? 1e-7 * plan.next()
            : plan.uniform(0, 300);
      if (rng.next() < 0.5) c.advance(x);
      else {
        const p = c.cover(x);
        if (!p.reached) missed++;
        apart = Math.max(apart, Math.abs(p.achieved - p.requested) / ulp(p.requested));
        engineT = Math.max(engineT, Math.abs(p.frame.obs.t! / p.requested - 1));
        end.push(p.requested);
      }
    }
    ends.push(end);
    let shortestStep = Infinity;
    for (const h of l.lengths) shortestStep = Math.min(shortestStep, h);
    say(
      `   ${name.padEnd(14)} dt ${d.timestep.toPrecision(4)} s, ${l.lengths.length} steps to ${end.at(-1)!.toFixed(0)} s: ` +
        `${missed} missed; covered against asked ${apart} ulp at most; engine's own t ${engineT.toExponential(1)} relative; ` +
        `longest step ${(Math.max(...l.lengths.slice(0, 50_000)) / d.timestep).toFixed(12)} dt, shortest ${shortestStep.toExponential(1)} s`,
    );
  }
  say(
    `   the times reported are the same doubles for all three: ${same(ends[0]!, ends[1]!) && same(ends[1]!, ends[2]!)}`,
  );
}

say('\n10. Long runs: the tank with a 1 s step, started late, 20,000 steps');
for (const start of [1e6, 1e9, 1e12, 1e16])
  for (const ulps of [0, FLOOR_ULPS]) {
    const period = 7200.1;
    const params = { dt: 1, period, pump: 1, demand: 0.5, low: 1, high: 1.4 };
    const from = Math.floor(start / period);
    const late = {
      ...tank,
      init: (p: Record<string, number>, r: never) => ({
        ...(tank.init(p, r) as object),
        t: from * period,
        k: from,
      }),
    } as unknown as AnyEngine;
    const l = landing(late, { share: FLOOR, ulps });
    const d = new EngineDriver(l.engine, params);
    l.time.add(from * period);
    let stuck = 0;
    for (let i = 0; i < 20_000; i++) {
      const before = l.time.hi;
      d.tick(1, false);
      if (l.time.hi === before) stuck++;
    }
    const o = d.tick(0, false).obs;
    say(
      `   t from ${start.toExponential(0)} s, floor of ${ulps} ulp: ${stuck} steps did not move the clock; ` +
        `covered ${l.lengths.reduce((a, b) => a + b, 0).toFixed(0)} s, ${o.events} events, ledger ${o.balance!.toExponential(1)} m³`,
    );
  }

say('\n11. Events too dense to follow: a level switch with almost no gap');
for (const gap of [1e-2, 1e-4, 1e-6, 1e-9]) {
  const l = landing(tank);
  const d = new EngineDriver(l.engine, { low: 2, high: 2 + gap, level0: 2, demand: 0.02 });
  const from = performance.now();
  const p = new Clock(d, l).cover(DAY);
  say(
    `   gap ${gap} m: reached ${p.reached}, ${p.achieved.toPrecision(6)} of ${p.requested} s in ` +
      `${l.lengths.length} steps, ${(performance.now() - from).toFixed(0)} ms, ledger ${p.frame.obs.balance!.toExponential(1)} m³`,
  );
}

say('\n12. What today’s readers do with what is new');
{
  const server = new ProtocolServer(builtInEngines);
  const ask = (x: object) => JSON.parse(server.handleLine(JSON.stringify(x))) as Reply;
  const { run } = ask({ op: 'open', engine: 'vibration-lab' }).result as { run: string };
  const flag = ask({ op: 'advance', run, time: 0.01, exact: true });
  say(`   advance with "exact": true: ok ${flag.ok}, t = ${flag.result!.obs!.t} (asked for 0.01)`);
  say(`   a cover operation: ${JSON.stringify(ask({ op: 'cover', run, time: 0.01 }).error)}`);
  const d = new EngineDriver(builtInEngines['vibration-lab']!);
  d.startRecording();
  d.tick(3);
  const rec = d.record();
  const v1 = { ...rec, stepping: 'events/1' };
  say(`   simengr-run/1 with an extra "stepping": problems ${JSON.stringify(checkRunRecord(v1))}`);
  say(
    `   simengr-run/2: problems ${JSON.stringify(checkRunRecord({ ...v1, format: 'simengr-run/2' }))}`,
  );
  let refused = '';
  try {
    readSweepFile({ engine: 'heat-grid', seeds: [1], until: { time: 1, end: 'exact' } });
  } catch (e) {
    refused = (e as Error).message;
  }
  say(`   a sweep file with "end": "exact": ${refused || 'accepted'}`);
}
