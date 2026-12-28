/**
 * Elastic collisions (curriculum 0.2): the rule every Particle Lab collision obeys. Momentum
 * and kinetic energy are both conserved; for disks, only the velocity components along the
 * line of centres change.
 * Source: thermo-explore at 4d11e58; curriculum and architecture sections are in its docs/.
 */

import { exact } from '@simengr/kernel';

/** Final velocities of a head-on (1D) elastic collision. */
export function elasticCollision1d(
  m1: number,
  u1: number,
  m2: number,
  u2: number,
): [v1: number, v2: number] {
  const M = m1 + m2;
  return [((m1 - m2) * u1 + 2 * m2 * u2) / M, ((m2 - m1) * u2 + 2 * m1 * u1) / M];
}

/**
 * Head-on collision with coefficient of restitution e (1 = elastic, 0 = the bodies stick):
 * the relative velocity reverses and shrinks by e. Momentum is conserved for every e; kinetic
 * energy only for e = 1. The loss is ½ μ (1 − e²)(u₁ − u₂)², with μ = m₁m₂/(m₁ + m₂).
 */
export function collision1d(
  m1: number,
  u1: number,
  m2: number,
  u2: number,
  e = 1,
): [v1: number, v2: number] {
  const M = m1 + m2;
  const du = u1 - u2;
  return [u1 - ((1 + e) * m2 * du) / M, u2 + ((1 + e) * m1 * du) / M];
}

/** Kinetic energy lost in a head-on collision with restitution e. */
export function collisionEnergyLoss(m1: number, u1: number, m2: number, u2: number, e: number) {
  const mu = (m1 * m2) / (m1 + m2);
  return 0.5 * mu * (1 - e * e) * (u1 - u2) ** 2;
}

export interface Disk {
  m: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/**
 * Final velocities of two smooth disks colliding while touching (elastically unless a
 * restitution e < 1 is given). The impulse acts along the line of centres; the tangential
 * components are unchanged. If the disks are moving
 * apart there is no collision and the velocities are returned unchanged.
 */
export function elasticCollision2d(
  a: Disk,
  b: Disk,
  e = 1,
): { a: [vx: number, vy: number]; b: [vx: number, vy: number] } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = exact.hypot(dx, dy);
  if (d === 0) return { a: [a.vx, a.vy], b: [b.vx, b.vy] };
  const nx = dx / d;
  const ny = dy / d;
  const ua = a.vx * nx + a.vy * ny;
  const ub = b.vx * nx + b.vy * ny;
  if (ua - ub <= 0) return { a: [a.vx, a.vy], b: [b.vx, b.vy] }; // separating
  const [va, vb] = collision1d(a.m, ua, b.m, ub, e);
  return {
    a: [a.vx + (va - ua) * nx, a.vy + (va - ua) * ny],
    b: [b.vx + (vb - ub) * nx, b.vy + (vb - ub) * ny],
  };
}

/**
 * Time until two disks moving in straight lines first touch (centres `diameter` apart), or
 * Infinity if they never do. Used by the event-driven collision sandbox.
 */
export function timeToContact(a: Disk, b: Disk, diameter: number): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dvx = b.vx - a.vx;
  const dvy = b.vy - a.vy;
  const bdot = dx * dvx + dy * dvy;
  if (bdot >= 0) return Infinity; // not approaching
  const vv = dvx * dvx + dvy * dvy;
  const rr = dx * dx + dy * dy - diameter * diameter;
  const disc = bdot * bdot - vv * rr;
  if (disc < 0) return Infinity; // miss
  return Math.max(0, (-bdot - Math.sqrt(disc)) / vv);
}

export function momentum2d(disks: readonly Disk[]): [px: number, py: number] {
  let px = 0;
  let py = 0;
  for (const d of disks) {
    px += d.m * d.vx;
    py += d.m * d.vy;
  }
  return [px, py];
}

export function kineticEnergy2d(disks: readonly Disk[]): number {
  return disks.reduce((s, d) => s + 0.5 * d.m * (d.vx * d.vx + d.vy * d.vy), 0);
}
