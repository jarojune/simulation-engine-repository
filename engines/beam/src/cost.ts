/**
 * The unit of work for `pnpm cost:engine beam` (P4-D12): what the manifest's `cost.per` counts,
 * and how many of those units one step of a given set of params does. The tool times `step` at
 * every preset and divides by `count`. Dev-only: the build leaves this file out, so the contract
 * does not change.
 *
 * A step is one solve with a band matrix whose size is the number of nodes, so it costs the same
 * for every element.
 */

export const cost = {
  per: 'element',
  count: (params: Readonly<Record<string, number>>): number => params.elements!,
};
