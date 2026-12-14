/**
 * Piston Lab: the first law, processes, chambers, free expansion, irreversibility and the
 * demon. Each claim is tagged @claim:piston-lab/<id> and records its measured error; tags
 * @concept:… map tests to thermo-explore's "Verified" panels.
 *
 * Every seed goes through testSeed, so SIMENGR_SEEDS=random runs the same tests at other
 * seeds (P3-D7). A statistical claim is designed to fail by chance in at most 1 run in 1,000
 * (P3-D9); docs/phase-3-plan.md (step 5) has the seed sweeps behind each design.
 */

import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it, vi } from 'vitest';
import { createRng } from '@simengr/kernel';
import { defaultParams } from '@simengr/kernel';
import {
  PARTITION,
  PISTON_LAB_WIDTH,
  PISTON_WALLS,
  type PistonLabObservables,
  type PistonLabParams,
  decodePistonSnapshot,
  pistonLab as lab,
} from './piston-lab.js';
import { ARGON, reducedUnits } from '@simengr/kernel';
import { DIM } from '@simengr/kernel';
import { k_B } from '@simengr/kernel/constants';

// Molecular dynamics runs of a few hundred thousand steps: seconds each, not milliseconds. The
// claims that average several runs take up to half a minute alone, more on a busy machine.
vi.setConfig({ testTimeout: 120_000 });

const U = reducedUnits(ARGON);
const sigma = (x: number) => U.toSI(x, DIM.length);

function params(over: Partial<PistonLabParams> = {}): PistonLabParams {
  return { ...defaultParams(lab.params), ...over } as PistonLabParams;
}

/** A running lab, from the seed `testSeed(n)`, with helpers to advance it and change it. */
function start(p: PistonLabParams, n = 1) {
  const seed = testSeed(n);
  const rng = createRng(seed);
  const s = lab.init(p, rng);
  let cur = p;
  const obs = () => lab.observe(s, cur);
  return {
    s,
    seed,
    obs,
    run(steps: number, each?: (o: PistonLabObservables, prev: PistonLabObservables) => void) {
      const dt = lab.timestep(cur);
      let prev = obs();
      for (let i = 0; i < steps; i++) {
        lab.step(s, cur, dt, rng);
        if (each && i % 20 === 19) {
          const o = obs();
          each(o, prev);
          prev = o;
        }
      }
    },
    /** Run until the piston has reached its target. */
    settlePiston(extra = 0) {
      const dt = lab.timestep(cur);
      while (s.Y !== s.target) lab.step(s, cur, dt, rng);
      for (let i = 0; i < extra; i++) lab.step(s, cur, dt, rng);
    },
    set(next: Partial<PistonLabParams>) {
      const n = { ...cur, ...next } as PistonLabParams;
      expect(lab.reconfigure!(s, cur, n, rng)).toBe(true);
      cur = n;
    },
    act(name: string) {
      lab.actions![name]!(s, cur, rng);
    },
  };
}

describe('Piston Lab: the first law @concept:first-law', () => {
  it('insulated cylinder: the gas energy changes by exactly the work the piston does @claim:piston-lab/insulated-first-law @concept:heat-and-work', (ctx) => {
    const lab1 = start(params({ N: 100, H: sigma(80), u: 60 }));
    lab1.set({ H: sigma(40) });
    lab1.settlePiston(2000);
    const o = lab1.obs();
    expect(o.W).toBeGreaterThan(0); // compression: work done on the gas
    expect(o.Q).toBe(0);
    // The residual ΔE − W is the integrator's error, which jumps in rare hard collisions: over
    // 1000 seeds it passed 2e-3 of W in 2.6 %, and its tail puts 1 run in 1000 at 4e-3.
    const error = Math.abs(o.ledger) / o.W;
    expect(error).toBeLessThan(5e-3);
    claim(ctx, {
      measured: error,
      tolerance: 5e-3,
      seeds: [lab1.seed],
      statistical: true,
      note: 'relative to W',
    });
  });

  it('thermal walls and a moving piston: ΔE = Q + W @claim:piston-lab/first-law', (ctx) => {
    const lab1 = start(
      params({ N: 100, H: sigma(80), u: 30, walls: PISTON_WALLS.thermal, Tw: 300 }),
    );
    lab1.set({ H: sigma(40) });
    lab1.settlePiston(5000);
    lab1.set({ H: sigma(70) });
    lab1.settlePiston(5000);
    const o = lab1.obs();
    expect(Math.abs(o.Q)).toBeGreaterThan(0);
    // The integrator's error again, now against |Q| + |W|, which partly cancel: over 400 seeds
    // it passed 5e-3 in 1.5 %, and its tail puts 1 run in 1000 at 9e-3.
    const scale = Math.abs(o.Q) + Math.abs(o.W);
    const error = Math.abs(o.ledger) / scale;
    expect(error).toBeLessThan(1e-2);
    claim(ctx, {
      measured: error,
      tolerance: 1e-2,
      seeds: [lab1.seed],
      statistical: true,
      note: 'relative to |Q| + |W|',
    });
  });

  it('the piston’s work equals −∫P dA, with P measured from the hits on the piston @claim:piston-lab/piston-work @concept:heat-and-work', (ctx) => {
    const lab1 = start(params({ N: 100, H: sigma(90), u: 60 }));
    lab1.set({ H: sigma(45) });
    let integral = 0;
    let prev = lab1.obs();
    while (lab1.s.Y !== lab1.s.target) {
      lab1.run(1);
      const o = lab1.obs();
      integral -= lab.measure!(prev, o).P2! * (o.A - prev.A);
      prev = o;
    }
    const o = lab1.obs();
    // Each hit transfers energy −U·Δp to the gas, at the piston's velocity U in that step. With
    // the pressure sampled every step, the sum is exact up to rounding: W and −∫P dA come from
    // the same impulses and step velocities, so this is an identity, a check of the
    // bookkeeping, not an independent route (physics review, 2026-12-14). (Sampled every 20
    // steps, the last interval, in which the piston stops partway, was off by up to 1.5 %.)
    const error = Math.abs(integral / o.W - 1);
    expect(error).toBeLessThan(1e-9);
    claim(ctx, { measured: error, tolerance: 1e-9, seeds: [lab1.seed], note: 'relative' });
  });
});

describe('Piston Lab: the integrator', () => {
  it('the energy error falls as dt², as velocity Verlet’s should @claim:piston-lab/energy-order', (ctx) => {
    // A dense cylinder (200 disks, piston at 30 σ), run for 100 steps at dt, 200 at dt/2 and
    // 400 at dt/4 from the same start. The energy's r.m.s. fluctuation about its mean is the
    // integrator's error. Over so short a run some replicas see no hard collision, and their
    // fluctuation is rounding; so the claim pools the variance of 16 replicas, then takes the
    // order, log₂ of the ratio of the pooled r.m.s., for each halving of the step.
    const p = params({ N: 200, H: sigma(30) });
    const dt = lab.timestep(p);
    const ns = Array.from({ length: 16 }, (_, i) => 61 + i);
    const pooled = [1, 2, 4].map((f) => {
      let sum = 0;
      for (const n of ns) {
        const rng = createRng(testSeed(n));
        const s = lab.init(p, rng);
        const E = new Float64Array(100 * f);
        for (let i = 0; i < E.length; i++) {
          lab.step(s, p, dt / f, rng);
          E[i] = lab.observe(s, p).E;
        }
        let mean = 0;
        for (const e of E) mean += e / E.length;
        for (const e of E) sum += (e - mean) ** 2 / E.length;
      }
      return Math.sqrt(sum);
    }) as [number, number, number];
    const error = Math.max(
      Math.abs(Math.log2(pooled[0] / pooled[1]) - 2),
      Math.abs(Math.log2(pooled[1] / pooled[2]) - 2),
    );
    expect(error).toBeLessThan(0.3);
    claim(ctx, {
      measured: error,
      tolerance: 0.3,
      seeds: ns.map((n) => testSeed(n)),
      statistical: true,
      note: 'the larger of the two measured orders’ distances from 2',
    });
  });
});

describe('Piston Lab: processes @concept:processes-and-heat-capacities', () => {
  it('slow adiabatic compression of the 2D gas follows T times A = constant (γ = 2), within a finite-speed, finite-area band @claim:piston-lab/adiabatic', (ctx) => {
    // How much T rises depends on the run: the work a piston moving at 40 m/s does varies
    // from one microstate to the next, so T₂/T₁ spreads by 0.058 between runs (200 seeds) and
    // by only 0.003 within one. The claim averages six independent compressions.
    const seeds: number[] = [];
    let ratio = 0;
    for (const n of [1, 2, 3, 4, 5, 6]) {
      const lab1 = start(params({ N: 80, H: sigma(100), u: 40, T: 200 }), n);
      seeds.push(lab1.seed);
      const before = lab1.obs();
      lab1.set({ H: sigma(50) });
      lab1.settlePiston(5000);
      expect(lab1.obs().Q).toBe(0);
      // Average over a short window: one snapshot of T fluctuates by ~1/√N.
      let T = 0;
      lab1.run(5_000, (o) => (T += o.T));
      ratio += T / 250 / before.T / 6;
    }
    // Ideal: 2. The disks' own area makes the measured ratio a few percent higher.
    expect(ratio).toBeGreaterThan(1.9);
    expect(ratio).toBeLessThan(2.2);
    claim(ctx, {
      measured: ratio - 2.05,
      tolerance: 0.15,
      seeds,
      statistical: true,
      note: 'T₂/T₁ minus 2.05, so the band is 1.9 to 2.2',
    });
  });

  it('isothermal compression with thermal walls: W falls towards NkT ln(A₁/A₂) as the piston slows, staying a few per cent above it at finite density, and the heat leaves @claim:piston-lab/isothermal', (ctx) => {
    const Tw = 300;
    const N = 60;
    const seeds: number[] = [];
    /** The mean over independent compressions at speed u, from the seeds testSeed(n). */
    const compress = (u: number, ns: number[]) => {
      const sum = { W: 0, Q: 0, T: 0 };
      for (const n of ns) {
        const lab1 = start(
          params({ N, H: sigma(100), u, walls: PISTON_WALLS.thermal, Tw, T: Tw }),
          n,
        );
        seeds.push(lab1.seed);
        lab1.set({ H: sigma(50) });
        let T = 0;
        let k = 0;
        while (lab1.s.Y !== lab1.s.target) {
          lab1.run(200, (o) => {
            T += o.T;
            k++;
          });
        }
        const o = lab1.obs();
        sum.W += o.W / ns.length;
        sum.Q += o.Q / ns.length;
        sum.T += T / k / ns.length;
      }
      return sum;
    };
    const ideal = N * k_B.value * Tw * Math.log(2);
    // One compression's work spreads by 0.11 (fast) and 0.05 (slow) of the ideal between seeds,
    // and the gas's mean temperature by 0.029 of Tw (200 seeds): average eight fast and six
    // slow compressions.
    const fast = compress(40, [1, 2, 3, 4, 5, 6, 7, 8]);
    const slow = compress(10, [1, 2, 3, 4, 5, 6]);
    // A moving piston meets the gas harder than a still one (pressure rises by ~2u/v̄), and the
    // gas runs a little warm because heat needs time to leave: both fade as u → 0. The disks'
    // own area adds a few percent that does not: even the quasistatic work of WCA disks is
    // above the ideal gas's N k_B T ln 2.
    expect(fast.W).toBeGreaterThan(slow.W);
    expect(slow.W / ideal).toBeGreaterThan(0.97);
    expect(slow.W / ideal).toBeLessThan(1.15);
    expect(slow.T / Tw).toBeGreaterThan(0.97);
    expect(slow.T / Tw).toBeLessThan(1.08);
    // The heat leaves through the walls: (almost) all the work, give or take the gas's own
    // energy fluctuations (about √N k_B T in one run).
    expect(Math.abs(slow.W + slow.Q)).toBeLessThan(3 * Math.sqrt(N) * k_B.value * Tw);
    claim(ctx, {
      measured: slow.W / ideal - 1.06,
      tolerance: 0.09,
      seeds,
      statistical: true,
      note: 'W/(NkT ln 2) of the slow compressions minus 1.06, so the band is 0.97 to 1.15',
    });
  });
});

describe('Piston Lab: chambers @concept:zeroth-law', () => {
  it('an insulating partition keeps a hot and a cold gas apart; a conducting one brings them to one temperature @claim:piston-lab/zeroth-law', (ctx) => {
    const base = { N: 80, H: sigma(60), T: 600, T2: 200 };
    const ins = start(params({ ...base, partition: PARTITION.adiabatic }));
    ins.run(60_000);
    const a = ins.obs();
    expect(a.TL).toBeGreaterThan(450);
    expect(a.TR).toBeLessThan(300);
    expect(a.NL).toBe(40); // nobody crossed

    // Two gases of 40 sharing energy through the partition fluctuate by ~16 % each, and slowly:
    // one run's T_L − T_R, averaged over 400 000 steps, still spreads by 7 % of T between seeds
    // (200 seeds). So the claim averages the difference over eight independent runs.
    const seeds: number[] = []; // the first conducting run shares the insulating run's seed
    let difference = 0;
    let mean = 0;
    let partition = 0;
    for (let r = 0; r < 8; r++) {
      const dia = start(params({ ...base, partition: PARTITION.diathermal }), 1 + r);
      seeds.push(dia.seed);
      dia.run(100_000);
      let TL = 0;
      let TR = 0;
      let Tp = 0;
      let k = 0;
      dia.run(400_000, (o) => {
        TL += o.TL;
        TR += o.TR;
        Tp += o.Tp;
        k++;
      });
      difference += (TL - TR) / ((TL + TR) / 2) / 8;
      mean += (TL + TR) / 2 / k / 8;
      partition += Tp / k / 8;
      const o = dia.obs();
      expect(o.Qpart).toBeGreaterThan(0); // heat went from the hot left to the cold right
      // The first law, up to the integrator's error, which wanders like a random walk over a
      // run this long: after 500 000 steps its median is 4.4e-4 of E, its largest 4.5e-3 (200
      // seeds).
      expect(Math.abs(o.ledger) / Math.abs(o.E)).toBeLessThan(1e-2);
    }
    expect(Math.abs(difference)).toBeLessThan(0.1);
    expect(mean).toBeGreaterThan(370);
    expect(mean).toBeLessThan(430);
    // The partition reaches the same temperature as the gases (physics review, 2026-12-14).
    // One run's time-averaged T_p sits 1.2 % above the gases' mean on average, spreading by
    // 3.7 % (81 seeds, skewed upwards: −6.4 % to +12 %); the average of eight spreads by 1.3 %,
    // so 0.06 is 3.7 of its spreads above the bias.
    expect(Math.abs(partition / mean - 1)).toBeLessThan(0.06);
    claim(ctx, {
      measured: difference,
      tolerance: 0.1,
      seeds,
      statistical: true,
      note: '(T_L − T_R) over their mean, averaged over the conducting runs',
    });
  });
});

describe('Piston Lab: free expansion and mixing @concept:entropy-as-counting', () => {
  it('free expansion: the gas spreads to fill the cylinder, with no work, no heat and (almost) no change in temperature @claim:piston-lab/free-expansion', (ctx) => {
    const lab1 = start(
      params({ N: 120, H: sigma(60), partition: PARTITION.adiabatic, leftOnly: 1 }),
    );
    expect(lab1.obs().NL).toBe(120);
    const T0 = lab1.obs().T;
    lab1.act('removePartition');
    lab1.run(150_000);
    let NL = 0;
    let T = 0;
    let k = 0;
    lab1.run(50_000, (o) => {
      NL += o.NL;
      T += o.T;
      k++;
    });
    expect(NL / k / 120).toBeGreaterThan(0.42);
    expect(NL / k / 120).toBeLessThan(0.58);
    const o = lab1.obs();
    expect(o.W).toBe(0);
    expect(o.Q).toBe(0);
    // Repulsive disks spread out: their small potential energy turns into kinetic energy.
    expect(T / k / T0).toBeGreaterThan(0.99);
    expect(T / k / T0).toBeLessThan(1.04);
    claim(ctx, {
      measured: Math.abs(NL / k / 120 - 0.5),
      tolerance: 0.08,
      seeds: [lab1.seed],
      statistical: true,
      note: 'share of the gas in the left half, minus ½',
    });
  });

  it('removing the partition waits for the pairs across it to part, so the first law holds through it', () => {
    // The partition reflects centres, so disks can overlap across it; switching their repulsion
    // on at once jumped the energy by up to 690 E in the mixing preset (12 of 200 seeds after
    // 4000 steps). In a dense cylinder about a third of removals find such a pair.
    const p = params({ N: 200, H: sigma(30), partition: PARTITION.adiabatic, T: 600, T2: 600 });
    let tried = 0;
    let lab1 = start(p, 101);
    for (;;) {
      lab1.run(4000);
      const before = lab1.obs();
      lab1.act('removePartition');
      if (!lab1.s.open) {
        expect(lab1.s.opening).toBe(true);
        expect(lab1.obs().partition).toBe(PARTITION.adiabatic); // still standing
        let wait = 0;
        while (!lab1.s.open) {
          lab1.run(1);
          wait++;
        }
        // 1441 steps at most over 200 seeds (dense, 100 K)
        expect(wait).toBeLessThan(5000);
        lab1.run(2000);
        const after = lab1.obs();
        expect(Math.abs(after.ledger - before.ledger) / Math.abs(after.E)).toBeLessThan(5e-3);
        expect(after.partition).toBe(0);
        break;
      }
      tried++;
      expect(tried).toBeLessThan(40); // about 1 removal in 3 has to wait
      lab1 = start(p, 101 + tried);
    }
  });

  it('mixing: two gases, once the partition goes, end up evenly spread @claim:piston-lab/mixing', (ctx) => {
    const lab1 = start(
      params({ N: 120, H: sigma(60), partition: PARTITION.adiabatic, species: 1 }),
    );
    expect(lab1.obs().fAL).toBe(1);
    lab1.act('removePartition');
    lab1.run(200_000);
    // Two gases of equal mass, told apart by colour (the mixing preset makes B helium). Both
    // must spread: gas A's share of the left half, and gas B's, from the count on the left.
    const nA = 60;
    const nB = 60;
    // Averaged over 50 000 steps, the share spread by 0.040 between seeds (2100 seeds), so 7
    // passed 0.12; over 150 000 steps it spreads by 0.026 (800 seeds), and 0.12 is 4.7 standard
    // deviations (P3-D10, accepted by the owner on 2026-12-14).
    let f = 0;
    let fB = 0;
    let k = 0;
    lab1.run(150_000, (o) => {
      f += o.fAL;
      fB += (o.NL - o.fAL * nA) / nB;
      k++;
    });
    for (const share of [f / k, fB / k]) {
      expect(share).toBeGreaterThan(0.38);
      expect(share).toBeLessThan(0.62);
    }
    claim(ctx, {
      measured: Math.max(Math.abs(f / k - 0.5), Math.abs(fB / k - 0.5)),
      tolerance: 0.12,
      seeds: [lab1.seed],
      statistical: true,
      note: 'the larger of gas A’s and gas B’s share of the left half, minus ½',
    });
  });
});

describe('Piston Lab: irreversibility @concept:entropy-and-irreversibility', () => {
  it('a fast compression and expansion leaves the gas hotter; a slow one returns it (nearly) to where it started @claim:piston-lab/irreversibility', (ctx) => {
    const seeds: number[] = [];
    const cycle = (u: number) => {
      const lab1 = start(params({ N: 80, H: sigma(80), u, T: 300 }));
      seeds.push(lab1.seed);
      lab1.set({ H: sigma(40) });
      lab1.settlePiston();
      lab1.set({ H: sigma(80) });
      lab1.settlePiston(2000);
      return lab1.obs();
    };
    const fast = cycle(300);
    const slow = cycle(20);
    // Net work done on the gas over the round trip, in units of N k_B T.
    const fastNet = fast.W / (80 * k_B.value * 300);
    const slowNet = slow.W / (80 * k_B.value * 300);
    expect(fastNet).toBeGreaterThan(0.6);
    expect(Math.abs(slowNet)).toBeLessThan(0.15);
    claim(ctx, {
      measured: slowNet,
      tolerance: 0.15,
      seeds,
      statistical: true,
      note: 'net work of the slow cycle, in units of Nk_BT; the fast one must exceed 0.6',
    });
  });
});

describe('Piston Lab plumbing', () => {
  it('snapshots decode, and moving the piston keeps the run going', () => {
    const lab1 = start(params({ partition: PARTITION.diathermal }));
    const snap = decodePistonSnapshot(lab.snapshot!(lab1.s));
    expect(snap.width).toBe(PISTON_LAB_WIDTH);
    expect(snap.n).toBe(120);
    expect(snap.partition).toBe(PARTITION.diathermal);
    expect(snap.Tp).toBeGreaterThan(0);
    expect(snap.particles.length).toBe(5 * 120);
    lab1.set({ H: sigma(30) });
    expect(lab1.s.target).toBeCloseTo(30, 9);
    expect(lab.reconfigure!(lab1.s, params(), params({ N: 50 }), createRng(1))).toBe(false);
  });
});

describe('Piston Lab: Maxwell’s demon @concept:information-and-thermodynamics', () => {
  it('the door sorts fast from slow: the right warms, the left cools, and no work is done @claim:piston-lab/demon-sorts', (ctx) => {
    const lab1 = start(params({ N: 200, partition: PARTITION.demon, T: 300, Td: 300 }), 3);
    lab1.run(50_000);
    const o = lab1.obs();
    expect(o.bits).toBeGreaterThan(200);
    expect(o.passes).toBeGreaterThan(50);
    expect(o.TR - o.TL).toBeGreaterThan(150);
    // a frictionless door: the energy ledger stays closed up to the integrator's error
    expect(Math.abs(o.ledger)).toBeLessThan(3e-3 * Math.abs(o.E));
    expect(o.W).toBe(0);
    expect(o.Q).toBe(0);
    claim(ctx, {
      measured: 150 / (o.TR - o.TL),
      tolerance: 1,
      seeds: [lab1.seed],
      statistical: true,
      note: '150 K over the temperature difference T_R − T_L',
    });
  });

  it('the gas loses entropy, but less than the cost of erasing the demon’s records as full bits @claim:piston-lab/demon-second-law', () => {
    const lab1 = start(params({ N: 200, partition: PARTITION.demon, T: 300, Td: 300 }), 4);
    lab1.run(50_000);
    const o = lab1.obs();
    expect(o.dSgas).toBeLessThan(0);
    // second law for gas + memory: ΔS_gas + N_bits k ln 2 ≥ 0, here by a wide margin. N_bits
    // k ln 2 erases each record as a full, independent bit; the records' Shannon entropy, the
    // least cost, is about 0.98 bits per record here (100 seeds, smallest 0.92), so the margin
    // (3.6 to 7.3 times over those seeds) holds for it too.
    expect(o.Sdemon).toBeGreaterThan(-o.dSgas);
    expect(o.Sdemon).toBeCloseTo(o.bits * k_B.value * Math.LN2, 30);
  });

  it('runs reproduce from the seed, and a small gas is allowed', () => {
    const a = start(params({ N: 4, partition: PARTITION.demon }), 7);
    const b = start(params({ N: 4, partition: PARTITION.demon }), 7);
    a.run(2000);
    b.run(2000);
    expect(a.obs().bits).toBe(b.obs().bits);
    expect(a.obs().N).toBe(4);
  });
});
