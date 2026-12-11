import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  type Disk,
  collision1d,
  collisionEnergyLoss,
  elasticCollision1d,
  elasticCollision2d,
  kineticEnergy2d,
  momentum2d,
  timeToContact,
} from './collision.js';

const mass = fc.double({ min: 0.01, max: 100, noNaN: true });
const vel = fc.double({ min: -100, max: 100, noNaN: true });
const rel = (a: number, b: number, scale: number) => Math.abs(a - b) / Math.max(scale, 1e-12);

describe('elastic collisions @concept:mechanics-refresher @concept:particles-in-a-box', () => {
  it('1D: momentum and kinetic energy are conserved', () => {
    fc.assert(
      fc.property(mass, vel, mass, vel, (m1, u1, m2, u2) => {
        const [v1, v2] = elasticCollision1d(m1, u1, m2, u2);
        const pScale = m1 * Math.abs(u1) + m2 * Math.abs(u2);
        const eScale = m1 * u1 * u1 + m2 * u2 * u2;
        expect(rel(m1 * u1 + m2 * u2, m1 * v1 + m2 * v2, pScale)).toBeLessThan(1e-12);
        expect(rel(m1 * u1 * u1 + m2 * u2 * u2, m1 * v1 * v1 + m2 * v2 * v2, eScale)).toBeLessThan(
          1e-12,
        );
      }),
    );
  });

  it('1D: equal masses swap velocities; a very heavy wall reflects', () => {
    expect(elasticCollision1d(1, 3, 1, -2)).toEqual([-2, 3]);
    const [v] = elasticCollision1d(1, 5, 1e12, 0);
    expect(v).toBeCloseTo(-5, 9);
  });

  it('1D: the relative velocity reverses (the defining property of elastic)', () => {
    fc.assert(
      fc.property(mass, vel, mass, vel, (m1, u1, m2, u2) => {
        const [v1, v2] = elasticCollision1d(m1, u1, m2, u2);
        expect(Math.abs(v1 - v2 + (u1 - u2))).toBeLessThan(1e-9 * (1 + Math.abs(u1 - u2)));
      }),
    );
  });

  it('2D: momentum and energy are conserved; tangential velocities are unchanged', () => {
    fc.assert(
      fc.property(
        mass,
        mass,
        fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
        vel,
        vel,
        vel,
        vel,
        (ma, mb, angle, avx, avy, bvx, bvy) => {
          const a: Disk = { m: ma, x: 0, y: 0, vx: avx, vy: avy };
          const b: Disk = { m: mb, x: Math.cos(angle), y: Math.sin(angle), vx: bvx, vy: bvy };
          const out = elasticCollision2d(a, b);
          const a2 = { ...a, vx: out.a[0], vy: out.a[1] };
          const b2 = { ...b, vx: out.b[0], vy: out.b[1] };
          const [px, py] = momentum2d([a, b]);
          const [qx, qy] = momentum2d([a2, b2]);
          const pScale = ma * Math.hypot(avx, avy) + mb * Math.hypot(bvx, bvy);
          expect(Math.abs(px - qx) + Math.abs(py - qy)).toBeLessThan(1e-9 * (1 + pScale));
          const E = kineticEnergy2d([a, b]);
          expect(Math.abs(kineticEnergy2d([a2, b2]) - E)).toBeLessThan(1e-9 * (1 + E));
          // tangential components (perpendicular to the line of centres)
          const tx = -Math.sin(angle);
          const ty = Math.cos(angle);
          expect(out.a[0] * tx + out.a[1] * ty).toBeCloseTo(avx * tx + avy * ty, 6);
        },
      ),
    );
  });

  it('2D: separating disks do not collide', () => {
    const a: Disk = { m: 1, x: 0, y: 0, vx: -1, vy: 0 };
    const b: Disk = { m: 1, x: 1, y: 0, vx: 1, vy: 0 };
    expect(elasticCollision2d(a, b)).toEqual({ a: [-1, 0], b: [1, 0] });
  });

  it('time to contact: head-on, glancing and missing', () => {
    const a: Disk = { m: 1, x: 0, y: 0, vx: 1, vy: 0 };
    expect(timeToContact(a, { m: 1, x: 5, y: 0, vx: -1, vy: 0 }, 1)).toBeCloseTo(2, 12);
    expect(timeToContact(a, { m: 1, x: 5, y: 0.6, vx: 0, vy: 0 }, 1)).toBeCloseTo(5 - 0.8, 12);
    expect(timeToContact(a, { m: 1, x: 5, y: 2, vx: 0, vy: 0 }, 1)).toBe(Infinity);
    expect(timeToContact(a, { m: 1, x: -5, y: 0, vx: 0, vy: 0 }, 1)).toBe(Infinity);
  });

  it('inelastic: momentum is still conserved, and the energy lost is ½μ(1 − e²)Δu²', () => {
    fc.assert(
      fc.property(
        mass,
        vel,
        mass,
        vel,
        fc.double({ min: 0, max: 1, noNaN: true }),
        (m1, u1, m2, u2, e) => {
          const [v1, v2] = collision1d(m1, u1, m2, u2, e);
          const pScale = m1 * Math.abs(u1) + m2 * Math.abs(u2);
          expect(rel(m1 * u1 + m2 * u2, m1 * v1 + m2 * v2, pScale)).toBeLessThan(1e-12);
          const before = 0.5 * (m1 * u1 * u1 + m2 * u2 * u2);
          const after = 0.5 * (m1 * v1 * v1 + m2 * v2 * v2);
          expect(Math.abs(before - after - collisionEnergyLoss(m1, u1, m2, u2, e))).toBeLessThan(
            1e-9 * (1 + before),
          );
        },
      ),
    );
    // e = 1 is the elastic case; e = 0 sticks
    const [e1, e2] = elasticCollision1d(2, 3, 1, -1);
    const [c1, c2] = collision1d(2, 3, 1, -1, 1);
    expect(c1).toBeCloseTo(e1, 12);
    expect(c2).toBeCloseTo(e2, 12);
    const [a, b] = collision1d(2, 3, 1, -1, 0);
    expect(a).toBeCloseTo(b, 12);
  });
});
