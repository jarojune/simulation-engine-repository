/**
 * What a step of any engine in this repository costs (phase 4, step 7b; P4-D12), for its
 * manifest's `cost` block.
 *
 *   pnpm cost:engine <engine>
 *
 * The timing loop is tools/phase3-cost.ts's: warm up, then time batches of calls until a batch
 * takes at least 200 ms, and report the median of 7 batches. It times `step` at every preset
 * (the defaults when the engine has none), and `observe` and `snapshot` at each. Steps restart
 * from the preset's initial state every 10,000 steps, untimed, so the cost is that of a run's
 * first 10,000 steps: a run that decays for longer can reach subnormal numbers, which are slow.
 *
 * The unit of work comes from the engine's dev-only `src/cost.ts`: `per` names it, as the
 * manifest's `cost.per` does, and `count(params)` says how many units one step does (Heat Grid
 * would count cells × substeps). Without one, the unit is a step. Prints the measurements, then
 * a `cost` block to paste into the manifest, with the machine and the date. The manifest's
 * `ns` is a range: the lowest and highest per-unit cost over the presets, widened a little,
 * since a second run on the same machine differs by a few per cent.
 *
 * `pnpm cost` and `pnpm cost:phase3` keep measuring thermo-explore checkouts for phases 2 and 3.
 */

import { cpus, release, type as osType } from 'node:os';
import {
  type JsonValue,
  clampParams,
  createRng,
  defaultParams,
  exampleModel,
  prepareModel,
} from '../packages/kernel/src/index.js';
import type { AnyEngineV2 } from '../packages/verify/src/conformance/index.js';
import {
  UsageError,
  enginePackage,
  loadCostUnit,
  loadEngine,
  runMain,
  today,
} from './engine-tools.js';

/** Steps from a fresh state before `time` starts again from one. */
export const RESTART_EVERY = 10_000;

/**
 * Median seconds per call of `fn`, timed in batches of ≥ 200 ms (as tools/phase3-cost.ts).
 * With `restart`, the state starts afresh every RESTART_EVERY calls, untimed: a damped run
 * otherwise decays into subnormal numbers within a batch, and those are many times slower.
 */
export function time(fn: () => void, restart?: () => void): number {
  let since = 0;
  const batch = (n: number): number => {
    let seconds = 0;
    for (let done = 0; done < n;) {
      const k = restart ? Math.min(n - done, RESTART_EVERY - since) : n - done;
      const t0 = performance.now();
      for (let i = 0; i < k; i++) fn();
      seconds += (performance.now() - t0) / 1000;
      done += k;
      since += k;
      if (restart && since >= RESTART_EVERY) {
        restart();
        since = 0;
      }
    }
    return seconds;
  };
  batch(200);
  let n = 1;
  while (batch(n) < 0.2) n *= 2;
  const runs: number[] = [];
  for (let r = 0; r < 7; r++) runs.push(batch(n) / n);
  return runs.sort((a, b) => a - b)[3]!;
}

/** Two significant figures, rounded down (lo) or up (hi), so the range covers the measurements. */
export function roundRange(lo: number, hi: number): [number, number] {
  const sig = (x: number, round: (v: number) => number) => {
    if (x <= 0) return x;
    const p = 10 ** (Math.floor(Math.log10(x)) - 1);
    return +(round(x / p) * p).toPrecision(2);
  };
  return [sig(lo, Math.floor), sig(hi, Math.ceil)];
}

export function machine(): string {
  const cpu = cpus();
  const os = osType() === 'Linux' ? 'Linux' : osType();
  return `${cpu[0]?.model.trim() ?? 'unknown CPU'} (${cpu.length} logical CPUs), ${os} ${release()}, Node ${process.version}`;
}

const fmt = (x: number, d = 3) => x.toPrecision(d);

function setup(
  engine: AnyEngineV2,
  params: Readonly<Record<string, number>>,
  model: JsonValue | undefined,
) {
  const p = clampParams(engine.params, { ...defaultParams(engine.params), ...params });
  const rng = createRng(1);
  const s = model === undefined ? engine.init(p, rng) : engine.init(p, rng, model);
  return { p, rng, s, dt: engine.timestep(p) };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const id = args[0];
  if (!id || id.startsWith('--') || args.length > 1)
    throw new UsageError('Usage: pnpm cost:engine <engine>');
  const pkg = enginePackage(id);
  const engine = await loadEngine(pkg);
  const unit = await loadCostUnit(pkg);
  const presets = engine.manifest.presets?.length
    ? engine.manifest.presets.map((p) => ({ id: p.id, params: p.params, model: p.model }))
    : [{ id: '(defaults)', params: {}, model: undefined }];
  // An engine with a structured model (ADR 0027) runs each preset at its example model, and
  // its `init`, which sets up the model (Pipe Network's sparse order and first solve), is timed
  // too.
  const hasModel = !!engine.manifest.modelInput;
  const modelOf = (id: string | undefined) =>
    hasModel
      ? prepareModel(
          engine.manifest,
          id === undefined ? undefined : exampleModel(engine.manifest, id)!.model,
        )
      : undefined;

  console.log(`Machine: ${machine()}`);
  console.log(
    `Engine:  ${pkg.name} ${pkg.version}; unit of work: ${unit.per}` +
      (unit.declared ? ' (src/cost.ts)' : ' (no src/cost.ts, so one step)'),
  );
  console.log();
  console.log(
    `${'preset'.padEnd(28)} ${'units/step'.padStart(10)} ${'µs/step'.padStart(10)} ${`ns/${unit.per}`.padStart(14)} ${'observe µs'.padStart(11)} ${'snapshot µs'.padStart(12)}${hasModel ? ` ${'init µs'.padStart(10)}` : ''}`,
  );
  const inits: number[] = [];
  const perUnit: number[] = [];
  const observe: number[] = [];
  const snapshot: number[] = [];
  for (const preset of presets) {
    const model = modelOf(preset.model);
    const { p, rng, dt } = setup(engine, preset.params, model);
    let { s } = setup(engine, preset.params, model);
    const count = unit.count(p, model);
    if (!(count > 0)) throw new UsageError(`cost.count gave ${count} for preset ${preset.id}`);
    const sec = time(
      () => engine.step(s, p, dt, rng),
      () => (s = model === undefined ? engine.init(p, rng) : engine.init(p, rng, model)),
    );
    s = setup(engine, preset.params, model).s;
    const init = hasModel ? time(() => engine.init(p, rng, model)) : NaN;
    if (hasModel) inits.push(init * 1e6);
    const obs = time(() => engine.observe(s, p));
    const snap = engine.snapshot ? time(() => engine.snapshot!(s)) : NaN;
    perUnit.push((sec * 1e9) / count);
    observe.push(obs * 1e6);
    if (engine.snapshot) snapshot.push(snap * 1e6);
    console.log(
      `${preset.id.padEnd(28)} ${String(count).padStart(10)} ${fmt(sec * 1e6).padStart(10)} ${fmt((sec * 1e9) / count).padStart(14)} ${fmt(obs * 1e6).padStart(11)} ${(engine.snapshot ? fmt(snap * 1e6) : '—').padStart(12)}${hasModel ? ` ${fmt(init * 1e6).padStart(10)}` : ''}`,
    );
  }
  // Widen by 10 % each way: a second run on the same machine differs by a few per cent.
  const [lo, hi] = roundRange(Math.min(...perUnit) * 0.9, Math.max(...perUnit) * 1.1);
  const range = (xs: number[]) =>
    xs.length ? `${fmt(Math.min(...xs), 2)}–${fmt(Math.max(...xs), 2)} µs` : 'none';
  const block = {
    per: unit.per,
    ns: [lo, hi],
    machine: machine(),
    measured: today(),
    notes: `observe ${range(observe)}, snapshot ${range(snapshot)}${hasModel ? `, init ${range(inits)}` : ''}, over the presets.`,
  };
  console.log();
  console.log('For the manifest (edit `notes` to say what else costs time):');
  console.log(`  cost: ${JSON.stringify(block, null, 2).replaceAll('\n', '\n  ')},`);
}

await runMain(main);
