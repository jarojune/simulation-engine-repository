/**
 * Networks that take Darcy–Weisbach and Chezy–Manning through their whole verified range (issue
 * 86, point 12), for the claims and for the EPANET recording. Dev-only: the build leaves this
 * file out. `tools/references/pipe-network-epanet.ts` records EPANET's solutions of them, and
 * `reference/epanet.json` names this file's checksum, so change it only with a new recording.
 */

import { type Rng, createRng } from '@simengr/kernel';
import { EPANET_VISCOSITY, pipeReynolds } from '@simengr/equations/models/head-loss';
import { randomNetwork } from './models.js';
import type { HeadLossLaw, Network, Pipe } from './network.js';

/** Reynolds numbers from laminar to fully turbulent flow, close together at 2000 and 4000. */
export const REYNOLDS = [
  100, 500, 1000, 1500, 1900, 1990, 1999, 2000, 2001, 2010, 2100, 2500, 3000, 3500, 3900, 3990,
  3999, 4000, 4001, 4010, 4100, 5000, 1e4, 1e5, 1e6, 1e7,
] as const;

/** ε/D of the star's pipes: smooth to rough, the last the envelope's 5 mm in a 0.1 m pipe. */
export const RELATIVE_ROUGHNESS = [1e-4, 1e-3, 1e-2, 5e-2] as const;

/** The flow, m³/s, that gives EPANET's Reynolds number `re`. */
export function flowAt(re: number, diameter: number, viscosity = EPANET_VISCOSITY): number {
  return re / pipeReynolds(1, diameter, viscosity);
}

/**
 * Pipes that each run from one reservoir to a junction of their own, so every flow is known (it
 * is the junction's demand) and every head is one pipe's loss. The reservoir is at 0 m, so a
 * small loss keeps its digits; the junctions lie 900 m lower, so no pressure is negative.
 */
function star(
  headLoss: HeadLossLaw,
  pipes: readonly Omit<Pipe, 'id' | 'from' | 'to'>[],
  flows: readonly number[],
  viscosity?: number,
): Network {
  return {
    headLoss,
    ...(viscosity !== undefined && { viscosity }),
    junctions: flows.map((demand, k) => ({ id: `J${k + 1}`, elevation: -900, demand })),
    reservoirs: [{ id: 'R', head: 0 }],
    pipes: pipes.map((p, k) => ({ id: `P${k + 1}`, from: 'R', to: `J${k + 1}`, ...p })),
  };
}

/** One pipe for every Reynolds number and relative roughness; 1 m wide from Re 10⁶. */
export function reynoldsStar(viscosity?: number): Network {
  const all = REYNOLDS.flatMap((re) =>
    RELATIVE_ROUGHNESS.map((rel) => {
      const diameter = re >= 1e6 ? 1 : 0.1;
      // ε stays inside the envelope, so a 1 m pipe is never rougher than ε/D = 0.005.
      const roughness = Math.min(5e-3, rel * diameter);
      const flow = flowAt(re, diameter, viscosity);
      return { flow, pipe: { length: 100, diameter, roughness } };
    }),
  ).filter((x) => x.flow <= 10); // the schema's largest demand, m³/s: cold water stops at Re 10⁶
  return star(
    'darcy-weisbach',
    all.map((x) => x.pipe),
    all.map((x) => x.flow),
    viscosity,
  );
}

/** Chezy–Manning over n from 0.009 to 0.02, D from 0.1 to 1 m and speeds from 1 mm/s to 5 m/s. */
export function manningStar(): Network {
  const all = [0.009, 0.013, 0.02].flatMap((roughness) =>
    [0.1, 0.3, 1].flatMap((diameter) =>
      [0.001, 0.01, 0.1, 1, 5].map((v) => ({
        pipe: { length: 100, diameter, roughness },
        flow: (v * Math.PI * diameter * diameter) / 4,
      })),
    ),
  );
  return star(
    'chezy-manning',
    all.map((x) => x.pipe),
    all.map((x) => x.flow),
  );
}

/**
 * A Hazen–Williams network under another law. C from 150 to 40 maps onto the whole of the other
 * law's range, smooth to smooth: ε from 0.01 to 5 mm on a log scale, n from 0.009 to 0.02.
 * These are not equivalent pipes, only a network of the same shape with varied roughness.
 */
export function underLaw(net: Network, law: 'darcy-weisbach' | 'chezy-manning'): Network {
  const rough = (c: number) => {
    const u = Math.min(1, Math.max(0, (150 - c) / 110));
    return law === 'darcy-weisbach' ? 1e-5 * Math.pow(500, u) : 0.009 + 0.011 * u;
  };
  return {
    ...net,
    headLoss: law,
    pipes: net.pipes.map((p) => ({ ...p, roughness: rough(p.roughness) })),
  };
}

/**
 * The same network with every head measured from the first reservoir, which is then at 0 m. The
 * flows do not change. EPANET's cases with little demand are recorded this way, because where
 * heads of 80 m differ by millimetres its rounding is larger than the claims allow.
 */
export function fromDatum(net: Network): Network {
  const datum = net.reservoirs[0]!.head;
  return {
    ...net,
    junctions: net.junctions.map((j) => ({ ...j, elevation: j.elevation - datum })),
    reservoirs: net.reservoirs.map((r) => ({ ...r, head: r.head - datum })),
  };
}

/**
 * A random network of trees and loops under one law. Under Darcy–Weisbach the demands are cut by
 * 3 to 3000 times and the reservoirs brought within 1 m, which spreads the pipes over laminar,
 * transitional and turbulent flow. The reservoirs are then near 0 m, not 80 m: EPANET does not
 * subtract a datum, and where heads of 80 m differ by microns its rounding keeps it from
 * converging. Only differences of head matter, so the flows are the same.
 */
export function regimeNetwork(rng: Rng, law: 'darcy-weisbach' | 'chezy-manning'): Network {
  const net = randomNetwork(rng);
  const cut = law === 'darcy-weisbach' ? Math.pow(10, -3.5 + 3 * rng.next()) : 1;
  const rough = net.pipes.map(() => rng.next());
  return {
    headLoss: law,
    junctions: net.junctions.map((j) => ({
      ...j,
      ...(law === 'darcy-weisbach' && { elevation: -900 }),
      demand: j.demand * cut,
    })),
    reservoirs: net.reservoirs.map((r) =>
      law === 'darcy-weisbach' ? { ...r, head: Math.pow(10, -4 + 4 * rng.next()) * rng.next() } : r,
    ),
    pipes: net.pipes.map((p, k) => ({
      ...p,
      roughness:
        law === 'darcy-weisbach' ? 1e-5 * Math.pow(500, rough[k]!) : 0.009 + 0.011 * rough[k]!,
    })),
  };
}

/** The networks above that EPANET has solved, by id. The random ones come from fixed seeds. */
export const FRICTION_NETWORKS: Readonly<Record<string, Network>> = {
  'reynolds-star': reynoldsStar(),
  'reynolds-star-hot': reynoldsStar(3e-7),
  'reynolds-star-cold': reynoldsStar(1.8e-6),
  'manning-star': manningStar(),
  ...Object.fromEntries(
    Array.from({ length: 12 }, (_, i) => [
      `random-dw-${i + 1}`,
      regimeNetwork(createRng(8600 + i), 'darcy-weisbach'),
    ]),
  ),
  ...Object.fromEntries(
    Array.from({ length: 6 }, (_, i) => [
      `random-cm-${i + 1}`,
      regimeNetwork(createRng(8650 + i), 'chezy-manning'),
    ]),
  ),
};
