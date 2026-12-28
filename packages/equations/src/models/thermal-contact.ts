/**
 * Thermal contact between bodies (curriculum 2.1, 2.5): the zeroth law and entropy production.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { exact, integrateRK45 } from '@simengr/kernel';

export interface Body {
  /** Heat capacity, J/K (constant). */
  readonly C: number;
  /** Temperature, K. */
  readonly T: number;
}

export interface Link {
  readonly a: number;
  readonly b: number;
  /** Thermal conductance, W/K. */
  readonly G: number;
}

/** Common final temperature once all bodies have equilibrated (energy conservation). */
export function equilibriumTemperature(bodies: readonly Body[]): number {
  let num = 0,
    den = 0;
  for (const b of bodies) {
    num += b.C * b.T;
    den += b.C;
  }
  return num / den;
}

/** Entropy change of each body, and the total, for full equilibration at constant C. */
export function equilibrationEntropy(bodies: readonly Body[]): {
  perBody: number[];
  total: number;
} {
  const Tf = equilibriumTemperature(bodies);
  const perBody = bodies.map((b) => b.C * exact.log(Tf / b.T));
  return { perBody, total: perBody.reduce((s, x) => s + x, 0) };
}

/** Right-hand side of C_i dT_i/dt = Σ_j G_ij (T_j − T_i). */
export function networkRhs(bodies: readonly Body[], links: readonly Link[]) {
  return (_t: number, T: readonly number[]): number[] => {
    const dT = new Array<number>(T.length).fill(0);
    for (const { a, b, G } of links) {
      const q = G * (T[b]! - T[a]!); // heat flow a ← b, W
      dT[a]! += q / bodies[a]!.C;
      dT[b]! -= q / bodies[b]!.C;
    }
    return dT;
  };
}

/** Temperatures after time t of a thermal network (bodies' own T are the initial values). */
export function evolveNetwork(
  bodies: readonly Body[],
  links: readonly Link[],
  t: number,
): number[] {
  return integrateRK45(
    networkRhs(bodies, links),
    bodies.map((b) => b.T),
    0,
    t,
    { rtol: 1e-10, atol: 1e-10 },
  ).y;
}
