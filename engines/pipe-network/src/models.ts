/**
 * Random networks for the conformance suite's random runs (ADR 0027, G6), and for the claims
 * that hold on any network. Dev-only, like `src/cases.ts`: the build leaves it out.
 *
 * Each network is a random tree of 1 to 15 junctions grown from one or two reservoirs, plus up
 * to five extra pipes that close loops, under a random head-loss law, with sizes, roughnesses
 * and demands drawn inside the envelope. Every junction draws water, so water always flows.
 */

import { exact } from '@simengr/kernel';
import type { JsonValue, Rng } from '@simengr/kernel';
import type { HeadLossLaw, Network, Pipe } from './network.js';

const LAWS: readonly HeadLossLaw[] = ['hazen-williams', 'darcy-weisbach', 'chezy-manning'];

function roughness(law: HeadLossLaw, u: number): number {
  if (law === 'hazen-williams') return 80 + 70 * u; // C
  if (law === 'darcy-weisbach') return 1e-5 * exact.pow(500, u); // ε, 0.01 to 5 mm
  return 0.009 + 0.011 * u; // n
}

export function randomNetwork(rng: Rng): Network {
  const law = LAWS[Math.floor(rng.next() * LAWS.length)]!;
  const nj = 1 + Math.floor(rng.next() * 15);
  const nr = 1 + Math.floor(rng.next() * 2);
  const reservoirs = Array.from({ length: nr }, (_, r) => ({
    id: `R${r + 1}`,
    head: 60 + 40 * rng.next(),
  }));
  const junctions = Array.from({ length: nj }, (_, i) => ({
    id: `J${i + 1}`,
    elevation: 20 * rng.next(),
    demand: 0.002 + 0.02 * rng.next(),
  }));
  const node = (k: number) => (k < nr ? reservoirs[k]!.id : junctions[k - nr]!.id);
  const pipes: Pipe[] = [];
  const pipe = (from: string, to: string) =>
    pipes.push({
      id: `P${pipes.length + 1}`,
      from,
      to,
      length: 100 + 1900 * rng.next(),
      diameter: 0.1 + 0.4 * rng.next(),
      roughness: roughness(law, rng.next()),
      ...(rng.next() < 0.2 && { minorLoss: 5 * rng.next() }),
    });
  // A tree: each junction joins a node before it, so every junction reaches a reservoir.
  for (let k = nr; k < nr + nj; k++) {
    const other = Math.floor(rng.next() * k);
    if (rng.next() < 0.5) pipe(node(other), node(k));
    else pipe(node(k), node(other));
  }
  const loops = Math.floor(rng.next() * Math.min(6, nj));
  for (let l = 0; l < loops; l++) {
    const a = nr + Math.floor(rng.next() * nj);
    const b = Math.floor(rng.next() * (nr + nj));
    if (a !== b) pipe(node(a), node(b));
  }
  return { headLoss: law, junctions, reservoirs, pipes };
}

export const randomNetworks = (rng: Rng): JsonValue => randomNetwork(rng) as unknown as JsonValue;
