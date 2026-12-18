/**
 * The unit of work for `pnpm cost:engine vibration-lab` (P4-D12): what the manifest's `cost.per`
 * counts, and how many of those units one step of a given set of params does. The tool times
 * `step` at every preset and divides by `count`. Dev-only: the build leaves this file out, so
 * the contract does not change.
 *
 * The oscillator does the same work every step. An engine whose step grows with its size
 * counts that: Heat Grid would count cells × substeps.
 */

export const cost = {
  per: 'step',
  count: (_params: Readonly<Record<string, number>>): number => 1,
};
