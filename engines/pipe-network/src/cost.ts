/**
 * The unit of work for `pnpm cost:engine pipe-network` (P4-D12): what the manifest's `cost.per`
 * counts, and how many of those units one step does. Dev-only: the build leaves this file out.
 *
 * Every step evaluates each pipe's head loss once to check the balances; a step whose inputs
 * changed then iterates, each iteration one more evaluation per pipe and a sparse factor and
 * solve. The tool times steps of a preset run, whose inputs do not change, so it measures the
 * check: one unit is one pipe's head loss and balance. It also times `init`, which orders the
 * sparse system and solves from the start (the cost of a new network). The count follows the
 * preset's network.
 */

import type { Network } from './pipe-network.js';

export const cost = {
  per: 'pipe',
  count: (_params: Readonly<Record<string, number>>, model?: unknown): number =>
    (model as Network).pipes.length,
};
