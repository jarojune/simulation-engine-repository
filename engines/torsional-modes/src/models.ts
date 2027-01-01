/**
 * Random shaft lines for the conformance suite's random runs (ADR 0027, G6), and for the claims
 * that hold on any line. Dev-only, like `src/cases.ts`: the build leaves it out.
 *
 * Each is a row of 2 to 12 inertias joined by springs and gears, a quarter of them gears, with
 * sizes drawn evenly in their logarithms: inertias over four decades, stiffnesses over three. The
 * model lists the inertias in a shuffled order and turns half of the springs and gears round.
 */

import { exact } from '@simengr/kernel';
import type { JsonValue, Rng } from '@simengr/kernel';
import type { Gear, Order, ShaftLine, Spring } from './line.js';

export function randomLine(rng: Rng, size?: number): ShaftLine {
  const n = size ?? 2 + Math.floor(rng.next() * 11);
  const between = (lo: number, hi: number) => lo * exact.pow(hi / lo, rng.next());
  const row = Array.from({ length: n }, (_, i) => ({
    id: `J${i + 1}`,
    inertia: between(0.01, 100),
  }));
  const springs: Spring[] = [];
  const gears: Gear[] = [];
  for (let i = 1; i < n; i++) {
    const turned = rng.next() < 0.5;
    const from = row[turned ? i : i - 1]!.id;
    const to = row[turned ? i - 1 : i]!.id;
    // Every line has a spring: the last joint is one if none came before it.
    if (rng.next() < 0.25 && (springs.length > 0 || i < n - 1))
      gears.push({
        id: `G${i}`,
        from,
        to,
        ratio: between(0.2, 5) * (rng.next() < 0.7 ? -1 : 1),
      });
    else springs.push({ id: `S${i}`, from, to, stiffness: between(1e3, 1e6) });
  }
  const orders: Order[] = Array.from({ length: 1 + Math.floor(rng.next() * 4) }, (_, j) => ({
    id: `O${j + 1}`,
    at: row[Math.floor(rng.next() * n)]!.id,
    order: 0.5 * (1 + Math.floor(rng.next() * 24)),
    torque: between(0.1, 1000),
  }));
  const inertias = [...row];
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [inertias[i], inertias[j]] = [inertias[j]!, inertias[i]!];
  }
  return { inertias, springs, gears, orders };
}

export const randomLines = (rng: Rng): JsonValue => randomLine(rng) as unknown as JsonValue;
