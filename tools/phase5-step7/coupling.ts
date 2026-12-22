/**
 * Phase 5, step 7 spike: two admitted engines coupled by a host loop, neither changed
 * (docs/spikes/phase5-step7.md). Vibration Lab's mass is a rack, driven by a pinion of radius r
 * on shaft 2 of Driveline's two-inertia rig, through a spring that stands for the teeth:
 *
 *   δ' = r ω₂ − v,   F = K δ on the mass,   torque r F against shaft 2.
 *
 * The seam reads ω₂ and v and sets `force` and `loadTorque`, all declared today. Each engine
 * covers the exchange interval H in steps of its own (ADR 0029's `cover`), so they need no
 * common timestep. The whole is linear, so a fine integration of its equations is the reference.
 *
 * Usage: tsx tools/phase5-step7/coupling.ts
 */

import { driveline } from '../../engines/driveline/src/driveline.js';
import { vibrationLab } from '../../engines/vibration-lab/src/vibration-lab.js';
import { EngineDriver, replay } from '../../packages/runtime/src/index.js';
import type { AnyEngine, Frame, SavedRun } from '../../packages/runtime/src/index.js';
import { Clock, landing } from './landing.js';

const say = (...x: unknown[]) => console.log(...x);
const R = 0.1;
const K = 400;
const LINE = { scene: 0, J1: 0.02, J2: 0.01, k1: 20, c1: 0, twist0: 0.03, stepsPerPeriod: 2000 };
const MASS = { m: 1, k: 100, c: 0, x0: 0, stepsPerPeriod: 3000 };
const END = 5;

interface Scheme {
  readonly name: string;
  /** Where in the exchange interval the seam's force is taken: 0 its start, ½ its middle. */
  readonly at: number;
}
const SCHEMES: Scheme[] = [
  { name: 'force from the start of the interval', at: 0 },
  { name: 'force from its predicted middle', at: 0.5 },
];

/** The coupled system's five unknowns by RK4 with 5 µs steps: φ, ω₁, ω₂, x, v, δ. */
function reference(end: number): { x: number; omega2: number } {
  const f = (y: number[]): number[] => {
    const [phi, w1, w2, x, v, d] = y as [number, number, number, number, number, number];
    return [
      w1 - w2,
      (-LINE.k1 * phi) / LINE.J1,
      (LINE.k1 * phi - R * K * d) / LINE.J2,
      v,
      (-MASS.k * x + K * d) / MASS.m,
      R * w2 - v,
    ];
  };
  let y = [LINE.twist0, 0, 0, 0, 0, 0];
  const n = Math.round(end / 5e-6);
  const h = end / n;
  const add = (a: number[], b: number[], s: number) => a.map((q, i) => q + s * b[i]!);
  for (let i = 0; i < n; i++) {
    const k1 = f(y);
    const k2 = f(add(y, k1, h / 2));
    const k3 = f(add(y, k2, h / 2));
    const k4 = f(add(y, k3, h));
    y = y.map((q, j) => q + (h / 6) * (k1[j]! + 2 * k2[j]! + 2 * k3[j]! + k4[j]!));
  }
  return { x: y[3]!, omega2: y[2]! };
}

/** A coupled run stopped at an exchange: everything needed to carry on. */
interface Saved {
  readonly interval: number;
  readonly runs: readonly [SavedRun, SavedRun];
  readonly clocks: readonly [number[], number[]];
  /** The seam's own numbers. */
  readonly delta: number;
}

function run(H: number, scheme: Scheme, end = END, record = false, from?: Saved, stop = Infinity) {
  const la = landing(driveline as unknown as AnyEngine);
  const lb = landing(vibrationLab as unknown as AnyEngine);
  const a = new Clock(new EngineDriver(la.engine, LINE), la);
  const b = new Clock(new EngineDriver(lb.engine, MASS), lb);
  if (record) for (const c of [a, b]) c.driver.startRecording({ every: 1000 });
  if (from) {
    [a, b].forEach((c, i) => {
      c.driver.restore(from.runs[i]!);
      c.restore(from.clocks[i]!);
    });
  }
  const trace: number[] = [];
  let saved: Saved | undefined;
  let turnover = 0;
  let share = 0;
  let netShare = 0;
  let fa: Frame = a.driver.tick(0, false);
  let fb: Frame = b.driver.tick(0, false);
  let delta = from?.delta ?? 0;
  let impulse = 0;
  let worst = 0;
  let scale = 0;
  const n = Math.round(end / H);
  for (let i = from?.interval ?? 0; i < n; i++) {
    if (i === stop)
      saved = {
        interval: i,
        runs: [a.driver.save(), b.driver.save()],
        clocks: [a.save(), b.save()],
        delta,
      };
    const rate = R * fa.obs.omega2! - fb.obs.velocity!;
    const force = K * (delta + scheme.at * H * rate);
    a.driver.setInputs({ loadTorque: R * force });
    b.driver.setInputs({ force });
    // An input past its range is clamped, and then the two sides no longer feel the same force.
    if (a.driver.inputs!.loadTorque !== R * force || b.driver.inputs!.force !== force)
      throw new Error(
        `${force.toFixed(1)} N at ${(i * H).toFixed(2)} s is outside an input's range`,
      );
    impulse += R * force * H;
    const w0 = fa.obs.omega2!;
    const work0 = [fa.obs.loadWork!, fb.obs.inputWork!];
    const x0 = fb.obs.x!;
    const pa = a.cover(H);
    const pb = b.cover(H);
    if (!pa.reached || !pb.reached || pa.requested !== pb.requested)
      throw new Error(`the engines did not meet at ${pa.requested} s`);
    fa = pa.frame;
    fb = pb.frame;
    // The shaft's angle is not an observable, so the seam integrates its speed.
    delta += (R * H * (w0 + fa.obs.omega2!)) / 2 - (fb.obs.x! - x0);
    // The seam's ledger, from each engine's own running totals: what the shaft gave up, what
    // the mass took, and what the teeth hold.
    const seam = fa.obs.loadWork! + fb.obs.inputWork! + 0.5 * K * delta * delta;
    worst = Math.max(worst, Math.abs(seam));
    // Everything that crossed the seam, either way, on either side: never falls back to zero.
    turnover += Math.abs(fa.obs.loadWork! - work0[0]!) + Math.abs(fb.obs.inputWork! - work0[1]!);
    share = Math.max(share, Math.abs(seam) / turnover);
    const net = Math.abs(fb.obs.inputWork!);
    netShare = Math.max(netShare, Math.abs(seam) / net);
    trace.push(fa.obs.omega2!, fb.obs.x!, delta, seam);
    scale = Math.max(scale, Math.abs(fb.obs.inputWork!));
  }
  return {
    fa,
    fb,
    a,
    b,
    impulse,
    seam: worst / scale,
    trace,
    saved,
    turnover,
    share,
    netShare,
    worst,
  };
}

const own = [
  new EngineDriver(driveline as unknown as AnyEngine, LINE).timestep,
  new EngineDriver(vibrationLab as unknown as AnyEngine, MASS).timestep,
];
say(
  `Own timesteps: driveline ${own[0]!.toExponential(3)} s, vibration-lab ${own[1]!.toExponential(3)} s`,
);
const ref = reference(END);
for (const scheme of SCHEMES) {
  say(`\n${scheme.name}, ${END} s`);
  let prev: number[] | null = null;
  for (const H of [8e-3, 4e-3, 2e-3, 1e-3, 5e-4, 2.5e-4]) {
    let r: ReturnType<typeof run>;
    try {
      r = run(H, scheme);
    } catch (e) {
      say(`   H ${(H * 1e3).toFixed(2)} ms: stopped, ${(e as Error).message}`);
      continue;
    }
    const off = [Math.abs(r.fb.obs.x! - ref.x), Math.abs(r.fa.obs.omega2! - ref.omega2), r.seam];
    const order = prev ? off.map((v, i) => Math.log2(prev![i]! / v).toFixed(1)) : ['-', '-', '-'];
    prev = off;
    const ledger = Math.max(
      Math.abs(r.fa.obs.balance! / r.fa.obs.turnover!),
      Math.abs(r.fb.obs.balance! / r.fb.obs.turnover!),
    );
    say(
      `   H ${(H * 1e3).toFixed(2)} ms: x off ${off[0]!.toExponential(1)} m (${order[0]}), ` +
        `ω₂ off ${off[1]!.toExponential(1)} rad/s (${order[1]}), seam energy ` +
        `${off[2]!.toExponential(1)} (${order[2]}); engines' ledgers ${ledger.toExponential(0)}; ` +
        `impulse ${Math.abs(r.fa.obs.loadImpulse! + r.impulse).toExponential(0)} N·m·s; ` +
        `t ${Math.abs(r.fa.obs.t! - r.fb.obs.t!).toExponential(0)} s apart`,
    );
  }
}

say('\nEach side recorded as an ordinary run, replayed alone, without the other');
{
  const r = run(1e-3, SCHEMES[1]!, END, true);
  for (const [name, c, engine] of [
    ['driveline', r.a, driveline],
    ['vibration-lab', r.b, vibrationLab],
  ] as const) {
    const rec = c.driver.record();
    const back = replay(landing(engine as unknown as AnyEngine).engine, rec);
    const bytes = JSON.stringify(rec).length;
    say(
      `   ${name.padEnd(14)} ${rec.steps} steps, ${rec.events.length} events, ` +
        `${(bytes / 1e3).toFixed(0)} kB (${(bytes / (END / 1e-3)).toFixed(0)} bytes per exchange); matched ${back.matched}`,
    );
  }
}

say(
  '\nThe whole coupled run, rerun and restored (H 1 ms, 5 s; ω₂, x, stretch and residual compared)',
);
{
  const equal = (x: number[], y: number[]) =>
    x.length === y.length && x.every((v, i) => Object.is(v, y[i]));
  const whole = run(1e-3, SCHEMES[1]!, END, false, undefined, 1234);
  say(`   rerun from the start: identical ${equal(whole.trace, run(1e-3, SCHEMES[1]!).trace)}`);
  const saved = JSON.parse(
    JSON.stringify(whole.saved, (_k, v: unknown) => (v instanceof Float64Array ? [...v] : v)),
  ) as Saved;
  const runs = saved.runs.map((x) => ({ ...x, state: Float64Array.from(x.state) }));
  const back = { ...saved, runs: runs as unknown as Saved['runs'] };
  const rest = run(1e-3, SCHEMES[1]!, END, false, back);
  say(
    `   saved as JSON after 1234 intervals, restored in new drivers: identical ` +
      `${equal(whole.trace.slice(4 * 1234), rest.trace)} over the other ${rest.trace.length / 4}`,
  );
}

say('\nThe seam ledger near zero transfer, and scaled by turnover');
for (const H of [2e-3, 1e-3, 5e-4]) {
  const r = run(H, SCHEMES[1]!);
  say(
    `   H ${(H * 1e3).toFixed(2)} ms: worst residual ${r.worst.toExponential(1)} J, against the net work so far ` +
      `${r.netShare.toExponential(1)} at worst, against the turnover so far ${r.share.toExponential(1)} at worst ` +
      `and ${(r.worst / r.turnover).toExponential(1)} at the end (${r.turnover.toFixed(2)} J)`,
  );
}

say('\nHow long an interval holds (30 s, force from the middle; ω of the seam from its stiffness)');
{
  const w = Math.sqrt(K * (1 / MASS.m + (R * R) / LINE.J2));
  for (const wh of [0.25, 0.5, 1, 1.5, 1.9, 2.1, 2.5]) {
    let what: string;
    try {
      const r = run(wh / w, SCHEMES[1]!, 30);
      what = `ran; worst residual ${r.worst.toExponential(1)} J, ${r.seam.toExponential(1)} of the work passed`;
    } catch (e) {
      what = `stopped, ${(e as Error).message}`;
    }
    say(`   ωH ${wh}: ${what}`);
  }
}
