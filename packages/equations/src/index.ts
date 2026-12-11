/**
 * @simengr/equations: the equation registry and analytic models.
 *
 * Exports the same names @thermo/core exported for these modules (thermo-explore 4d11e58),
 * except the equation format (`defineEquation`, `Equation`, …), which is in
 * @simengr/kernel (P1-D2), and the `dice` and `boundary` teaching toys, which stay in
 * thermo-explore. Real fluids are a separate entry: `@simengr/equations/real-fluids`.
 */

export * from './equations/index.js';
export * from './models/index.js';
