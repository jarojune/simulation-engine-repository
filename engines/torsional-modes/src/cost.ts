/**
 * The unit of work for `pnpm cost:engine torsional-modes` (P4-D12): what the manifest's `cost.per`
 * counts, and how many of those units one step does. Dev-only: the build leaves this file out.
 *
 * A step evaluates the response: for each order, every mode's share of every spring's twist. Modes
 * and springs are equal in number. The tool also times `init`, which finds the modes.
 */

import type { ShaftLine } from './line.js';

export const cost = {
  per: 'order × mode × spring',
  count: (_params: Readonly<Record<string, number>>, model?: unknown): number => {
    const { orders, springs } = model as ShaftLine;
    return orders.length * springs.length * springs.length;
  },
};
