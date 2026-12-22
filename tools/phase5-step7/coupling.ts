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
import type { AnyEngine, Frame } from '../../packages/runtime/src/index.js';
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

function run(H: number, scheme: Scheme, end = END, record = false) {
  const la = landing(driveline as unknown as AnyEngine);
  const lb = landing(vibrationLab as unknown as AnyEngine);
  const a = new Clock(new EngineDriver(la.engine, LINE), la);
  const b = new Clock(new EngineDriver(lb.engine, MASS), lb);
  if (record) for (const c of [a, b]) c.driver.startRecording({ every: 1000 });
  let fa: Frame = a.driver.tick(0, false);
  let fb: Frame = b.driver.tick(0, false);
  let delta = 0;
  let impulse = 0;
  let worst = 0;
  let scale = 0;
  const n = Math.round(end / H);
  for (let i = 0; i < n; i++) {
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
    const x0 = fb.obs.x!;
    fa = a.cover(H);
    fb = b.cover(H);
    // The shaft's angle is not an observable, so the seam integrates its speed.
    delta += (R * H * (w0 + fa.obs.omega2!)) / 2 - (fb.obs.x! - x0);
    // The seam's ledger, from each engine's own running totals: what the shaft gave up, what
    // the mass took, and what the teeth hold.
    const seam = fa.obs.loadWork! + fb.obs.inputWork! + 0.5 * K * delta * delta;
    worst = Math.max(worst, Math.abs(seam));
    scale = Math.max(scale, Math.abs(fb.obs.inputWork!));
  }
  return { fa, fb, a, b, la, lb, impulse, seam: worst / scale };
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
