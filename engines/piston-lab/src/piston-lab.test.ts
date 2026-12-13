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

// Molecular dynamics runs of a few hundred thousand steps: seconds each, not milliseconds.
vi.setConfig({ testTimeout: 30_000 });

const U = reducedUnits(ARGON);
const sigma = (x: number) => U.toSI(x, DIM.length);

function params(over: Partial<PistonLabParams> = {}): PistonLabParams {
  return { ...defaultParams(lab.params), ...over } as PistonLabParams;
}

/** A running lab with helpers to advance it and change its settings mid-run. */
function start(p: PistonLabParams, seed = 1) {
  const rng = createRng(seed);
  const s = lab.init(p, rng);
  let cur = p;
  const obs = () => lab.observe(s, cur);
  return {
    s,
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
  it('insulated cylinder: the gas energy changes by exactly the work the piston does @concept:heat-and-work', () => {
    const lab1 = start(params({ N: 100, H: sigma(80), u: 60 }));
    lab1.set({ H: sigma(40) });
    lab1.settlePiston(2000);
    const o = lab1.obs();
    expect(o.W).toBeGreaterThan(0); // compression: work done on the gas
    expect(o.Q).toBe(0);
    expect(Math.abs(o.ledger) / o.W).toBeLessThan(2e-3);
    expect(o.dE).toBeCloseTo(o.W, 21);
  });

  it('thermal walls and a moving piston: ΔE = Q + W', () => {
    const lab1 = start(
      params({ N: 100, H: sigma(80), u: 30, walls: PISTON_WALLS.thermal, Tw: 300 }),
    );
    lab1.set({ H: sigma(40) });
    lab1.settlePiston(5000);
    lab1.set({ H: sigma(70) });
    lab1.settlePiston(5000);
    const o = lab1.obs();
    expect(Math.abs(o.Q)).toBeGreaterThan(0);
    const scale = Math.abs(o.Q) + Math.abs(o.W);
    expect(Math.abs(o.ledger) / scale).toBeLessThan(5e-3);
  });

  it('the piston’s work equals −∫P dA, with P measured from the hits on the piston @concept:heat-and-work', () => {
    const lab1 = start(params({ N: 100, H: sigma(90), u: 60 }));
    lab1.set({ H: sigma(45) });
    let integral = 0;
    while (lab1.s.Y !== lab1.s.target) {
      lab1.run(20, (o, prev) => {
        integral -= lab.measure!(prev, o).P2! * (o.A - prev.A);
      });
    }
    const o = lab1.obs();
    // Each hit transfers energy −U·Δp to the gas, so the sum is exact up to how finely the
    // pressure is sampled while the piston moves.
    expect(integral / o.W).toBeGreaterThan(0.99);
    expect(integral / o.W).toBeLessThan(1.01);
  });
});

describe('Piston Lab: processes @concept:processes-and-heat-capacities', () => {
  it('slow adiabatic compression of the 2D gas follows T·A = constant (γ = 2)', () => {
    const lab1 = start(params({ N: 80, H: sigma(100), u: 40, T: 200 }));
    const before = lab1.obs();
    lab1.set({ H: sigma(50) });
    lab1.settlePiston(5000);
    const after = lab1.obs();
    // Average over a short window: one snapshot of T fluctuates by ~1/√N.
    let T = 0;
    lab1.run(20_000, (o) => (T += o.T));
    T /= 1000;
    // Ideal: 2. The disks' own area makes the measured ratio a few percent higher.
    expect(T / before.T).toBeGreaterThan(1.9);
    expect(T / before.T).toBeLessThan(2.2);
    expect(after.Q).toBe(0);
  });

  it('isothermal compression with thermal walls: W approaches NkT ln(A₁/A₂) as the piston slows, and the heat leaves', () => {
    const Tw = 300;
    const N = 60;
    const compress = (u: number) => {
      const lab1 = start(params({ N, H: sigma(100), u, walls: PISTON_WALLS.thermal, Tw, T: Tw }));
      lab1.set({ H: sigma(50) });
      let T = 0;
      let k = 0;
      while (lab1.s.Y !== lab1.s.target) {
        lab1.run(200, (o) => {
          T += o.T;
          k++;
        });
      }
      return { o: lab1.obs(), T: T / k };
    };
    const ideal = N * k_B.value * Tw * Math.log(2);
    const fast = compress(40);
    const slow = compress(10);
    // A moving piston meets the gas harder than a still one (pressure rises by ~2u/v̄), and the
    // gas runs a little warm because heat needs time to leave: both fade as u → 0. The disks'
    // own area adds a few percent that does not.
    expect(fast.o.W).toBeGreaterThan(slow.o.W);
    expect(slow.o.W / ideal).toBeGreaterThan(0.97);
    expect(slow.o.W / ideal).toBeLessThan(1.15);
    expect(slow.T / Tw).toBeGreaterThan(0.97);
    expect(slow.T / Tw).toBeLessThan(1.08);
    // The heat leaves through the walls: (almost) all the work, give or take the gas's own
    // energy fluctuations (about √N k_B T).
    expect(Math.abs(slow.o.W + slow.o.Q)).toBeLessThan(3 * Math.sqrt(N) * k_B.value * Tw);
  });
});

describe('Piston Lab: chambers @concept:zeroth-law', () => {
  it('an insulating partition keeps a hot and a cold gas apart; a conducting one brings them to one temperature', () => {
    const base = { N: 80, H: sigma(60), T: 600, T2: 200 };
    const ins = start(params({ ...base, partition: PARTITION.adiabatic }));
    ins.run(60_000);
    const a = ins.obs();
    expect(a.TL).toBeGreaterThan(450);
    expect(a.TR).toBeLessThan(300);
    expect(a.NL).toBe(40); // nobody crossed

    const dia = start(params({ ...base, partition: PARTITION.diathermal }));
    dia.run(100_000);
    let TL = 0;
    let TR = 0;
    let k = 0;
    // Two gases of 40 sharing energy fluctuate by ~10 % about equality: average a long window.
    dia.run(400_000, (o) => {
      TL += o.TL;
      TR += o.TR;
      k++;
    });
    TL /= k;
    TR /= k;
    expect(Math.abs(TL - TR) / ((TL + TR) / 2)).toBeLessThan(0.1);
    expect((TL + TR) / 2).toBeGreaterThan(370);
    expect((TL + TR) / 2).toBeLessThan(430);
    const o = dia.obs();
    expect(o.Qpart).toBeGreaterThan(0); // heat went from the hot left to the cold right
    expect(Math.abs(o.ledger) / Math.abs(o.Qpart)).toBeLessThan(5e-3);
  });
});

describe('Piston Lab: free expansion and mixing @concept:entropy-as-counting', () => {
  it('free expansion: the gas spreads to fill the cylinder, with no work, no heat and (almost) no change in temperature', () => {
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
  });

  it('mixing: two gases, once the partition goes, end up evenly spread', () => {
    const lab1 = start(
      params({ N: 120, H: sigma(60), partition: PARTITION.adiabatic, species: 1 }),
    );
    expect(lab1.obs().fAL).toBe(1);
    lab1.act('removePartition');
    lab1.run(200_000);
    let f = 0;
    let k = 0;
    lab1.run(50_000, (o) => {
      f += o.fAL;
      k++;
    });
    expect(f / k).toBeGreaterThan(0.38);
    expect(f / k).toBeLessThan(0.62);
  });
});

describe('Piston Lab: irreversibility @concept:entropy-and-irreversibility', () => {
  it('a fast compression and expansion leaves the gas hotter; a slow one returns it (nearly) to where it started', () => {
    const cycle = (u: number) => {
      const lab1 = start(params({ N: 80, H: sigma(80), u, T: 300 }));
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
  it('the door sorts fast from slow: the right warms, the left cools, and no work is done', () => {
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
  });

  it('the gas loses entropy, but less than the demon’s records cost to erase', () => {
    const lab1 = start(params({ N: 200, partition: PARTITION.demon, T: 300, Td: 300 }), 4);
    lab1.run(50_000);
    const o = lab1.obs();
    expect(o.dSgas).toBeLessThan(0);
    // second law for gas + memory: ΔS_gas + N_bits k ln 2 ≥ 0, here by a wide margin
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
