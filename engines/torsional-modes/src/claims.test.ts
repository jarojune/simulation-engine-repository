import { type Rng, createRng } from '@simengr/kernel';
import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import { EXAMPLES } from './examples.js';
import type { ShaftLine } from './line.js';
import { randomLine } from './models.js';
import { run, setSpeed, setup, walk } from './test-support.js';
import { type TorsionalModesState, torsionalModes as engine } from './torsional-modes.js';

/**
 * Torsional Modes' claims (ADR 0017): each test carries one `@claim:torsional-modes/<id>` tag. The
 * two against other programs are in reference.test.ts.
 *
 * Most errors here are rounding, and the eigensolver sets its size: an eigenvalue λ = ω² may be out
 * by `resolution`, 8 √n 2⁻⁵² λ_max for n rigid groups (docs/spikes/eigensolver.md), and a mode by
 * about `resolution` over the distance to the nearest other eigenvalue. The tests build what they
 * compare with from the model's own lists, not from the engine's arrays.
 */

/** The unit roundoff of a double, 2⁻⁵³. */
const U = 2 ** -53;

const shaken = { at: 'a', order: 1, torque: 1 } as const;
const order = [{ id: 'o', ...shaken }];
const draw = (rng: Rng, lo: number, hi: number) => lo * (hi / lo) ** rng.next();

/** Smallest distance between two of the line's eigenvalues, the rigid mode's 0 among them. */
function gap(s: TorsionalModesState): number {
  let least = s.lambda[0]!;
  for (let k = 1; k < s.ns; k++) least = Math.min(least, s.lambda[k]! - s.lambda[k - 1]!);
  return least;
}

/**
 * How far a mode's shape may be out, in the norm weighted by the inertias: the eigenvalue error over
 * the gap, and 10⁻¹³, the bound the eigensolver's own tests hold for its modes being orthonormal.
 */
const shapeError = (s: TorsionalModesState) => s.resolution / gap(s) + 1e-13;

/** Random lines whose modes are far enough apart that each one's shape is settled to 10⁻⁹. */
function* settledLines(seed: number, count: number): Generator<ShaftLine> {
  const rng = createRng(testSeed(seed));
  for (let found = 0; found < count;) {
    const line = randomLine(rng);
    const s = run(line);
    if (s.resolution > 1e-9 * gap(s)) continue;
    found++;
    yield line;
  }
}

describe('Torsional Modes: closed forms', () => {
  // A line with one spring is one oscillator, and with two, a quadratic in ω². Gears only change
  // the inertias and stiffnesses: behind a ratio r = ω_far/ω_near each is worth r² times itself.
  const draws: [string, (rng: Rng) => { line: ShaftLine; lambda: number[] }][] = [
    [
      'two inertias',
      (rng) => {
        const [Ja, Jb, k] = [draw(rng, 0.01, 100), draw(rng, 0.01, 100), draw(rng, 1e3, 1e6)];
        return {
          line: {
            inertias: [
              { id: 'a', inertia: Ja },
              { id: 'b', inertia: Jb },
            ],
            springs: [{ id: 's', from: 'b', to: 'a', stiffness: k }],
            gears: [],
            orders: order,
          },
          lambda: [k / Ja + k / Jb],
        };
      },
    ],
    [
      'a spring and a gear pair',
      (rng) => {
        const [Ja, Jb, Jc] = [draw(rng, 0.01, 100), draw(rng, 0.01, 100), draw(rng, 0.01, 100)];
        const k = draw(rng, 1e3, 1e6);
        const n = -draw(rng, 0.2, 5);
        return {
          line: {
            inertias: [
              { id: 'c', inertia: Jc },
              { id: 'a', inertia: Ja },
              { id: 'b', inertia: Jb },
            ],
            springs: [{ id: 's', from: 'a', to: 'b', stiffness: k }],
            gears: [{ id: 'g', from: 'b', to: 'c', ratio: n }],
            orders: order,
          },
          lambda: [k / Ja + k / (Jb + Jc / (n * n))],
        };
      },
    ],
    [
      'three inertias, the middle one a gear pair',
      (rng) => {
        const J = Array.from({ length: 4 }, () => draw(rng, 0.01, 100));
        const [k1, k2] = [draw(rng, 1e3, 1e6), draw(rng, 1e3, 1e6)];
        const n = draw(rng, 0.2, 5);
        const [A, B, C] = [J[0]!, J[1]! + J[2]! / (n * n), J[3]! / (n * n)];
        const K2 = k2 / (n * n);
        const [one, two] = [k1 / A + k1 / B, K2 / B + K2 / C];
        const product = (k1 * K2 * (A + B + C)) / (A * B * C);
        // The discriminant as a sum of squares, which keeps its digits when the roots are close.
        const high = 0.5 * (one + two) + Math.hypot(0.5 * (one - two), Math.sqrt(k1 * K2) / B);
        return {
          line: {
            inertias: [
              { id: 'a', inertia: J[0]! },
              { id: 'b', inertia: J[1]! },
              { id: 'c', inertia: J[2]! },
              { id: 'd', inertia: J[3]! },
            ],
            springs: [
              { id: 's1', from: 'a', to: 'b', stiffness: k1 },
              { id: 's2', from: 'c', to: 'd', stiffness: k2 },
            ],
            gears: [{ id: 'g', from: 'b', to: 'c', ratio: n }],
            orders: order,
          },
          lambda: [product / high, high],
        };
      },
    ],
  ];

  it.for(draws)(
    'natural frequencies of %s, 300 random lines @claim:torsional-modes/closed-forms',
    ([, make], ctx) => {
      // Tolerance: the eigensolver's `resolution`, which is absolute in ω², plus the rounding of the
      // closed form itself, under 20 units.
      const rng = createRng(testSeed(1));
      let worst = 0;
      for (let i = 0; i < 300; i++) {
        const { line, lambda } = make(rng);
        const s = run(line);
        expect(s.ns).toBe(lambda.length);
        lambda.forEach((l, k) => {
          const allowed = s.resolution + 20 * U * lambda.at(-1)!;
          worst = Math.max(worst, Math.abs(s.out.frequencies[k]! ** 2 - l) / allowed);
        });
      }
      claim(ctx, {
        measured: worst,
        tolerance: 1,
        note: 'largest error in ω², over the eigensolver’s stated resolution plus 20 units of rounding',
      });
    },
  );
});

describe('Torsional Modes: independent routes', () => {
  /**
   * Holzer's method: swing one end by 1 rad at frequency ω and carry angle and torque from
   * inertia to inertia. The torque left over at the far end is zero at a natural frequency and
   * nowhere else. Returns it, over the sum of the sizes of what was added up.
   */
  function holzer(line: ShaftLine, lambda: number): number {
    const { first, joints } = walk(line);
    let angle = 1;
    let torque = lambda * line.inertias[first]!.inertia;
    let size = torque;
    for (const { b, spring, ratio } of joints) {
      if (spring) angle -= torque / spring.k;
      else {
        angle *= ratio;
        torque /= ratio;
        size /= Math.abs(ratio);
      }
      const add = lambda * line.inertias[b]!.inertia * angle;
      torque += add;
      size += Math.abs(add);
    }
    return torque / size;
  }

  it('Holzer’s method finds every frequency and no other, 200 random lines of up to 20 inertias @claim:torsional-modes/holzer', (ctx) => {
    // The leftover torque, divided by ω², is a polynomial in ω² of degree equal to the number of
    // springs. It changes sign across each of that many separate intervals, so each holds exactly
    // one root and there are no others. The claim measures the widest interval needed, in units of
    // the eigensolver's resolution: a root may be that far off, and Holzer's sum rounds too.
    const rng = createRng(testSeed(2));
    let widest = 0;
    let checked = 0;
    while (checked < 200) {
      const line = randomLine(rng, 2 + Math.floor(rng.next() * 19));
      const s = run(line);
      if (gap(s) < 20 * s.resolution) continue; // intervals would overlap
      checked++;
      for (let k = 0; k < s.ns; k++) {
        let width = 2 ** -6;
        const changes = () =>
          holzer(line, s.lambda[k]! - width * s.resolution) *
            holzer(line, s.lambda[k]! + width * s.resolution) <
          0;
        while (width < 9 && !changes()) width *= 2;
        widest = Math.max(widest, width);
      }
    }
    claim(ctx, {
      measured: widest,
      tolerance: 2,
      note: 'half-width in ω² of the interval holding Holzer’s root, over the eigensolver’s resolution',
    });
  });

  it('the response satisfies the equations of motion of the line as described, 200 random lines at random speeds @claim:torsional-modes/equations-of-motion', (ctx) => {
    // Cut the line at a spring. Everything on one side must be driven by the spring's torque, the
    // order's torque and the damping. The engine gives the twists; the angles follow from them
    // joint by joint, and their common part from the whole line's balance. The damping torque on
    // an inertia is J Σ_k φ_k 2ζω_k q_k′, with q_k the angles' share of mode k.
    //
    // Tolerance: a mode's shape may be out by ρ (`shapeError`), so its torques on any part of the line,
    // of total inertia M, by ρ√M(w² + ω²)|q| (Cauchy and Schwarz), and q itself by ρ of its largest,
    // T/√J over the distance from resonance, where the order acts on inertia J. So each mode may
    // leave 2 T ρ √(M/J) (w² + ω²)/|ω² − w² + 2iζωw|, everything referred to the first inertia.
    // Beside them, 200 units of the torques for the sums.
    const rng = createRng(testSeed(3));
    let worst = 0;
    for (const line of settledLines(4, 200)) {
      let left = 0;
      let size = 0; // the torques of the whole line, referred to the first inertia, sizes added
      const s = run({ ...line, orders: [line.orders[0]!] }, { dampingRatio: draw(rng, 0.01, 0.2) });
      setSpeed(s, Math.min(5000, (draw(rng, 0.2, 2) * s.out.frequencies.at(-1)!) / s.slope[0]!));
      const w = s.out.orderFrequencies[0]!;
      const { at, torque: T } = line.orders[0]!;
      const { first, joints } = walk(line);
      const J = line.inertias.map((x) => x.inertia);
      const g = new Array<number>(J.length).fill(1);
      // Angles as [in phase, a quarter turn ahead], from the first inertia's zero.
      const angle = J.map(() => [0, 0]);
      for (const { a, b, spring, ratio } of joints) {
        g[b] = g[a]! * ratio;
        for (const [c, twist] of [s.re[spring?.index ?? 0]!, -s.im[spring?.index ?? 0]!].entries())
          angle[b]![c] = angle[a]![c]! * ratio - (spring ? spring.sign * twist : 0);
      }
      const load = J.map((_, i) => (line.inertias[i]!.id === at ? T : 0));
      // The line as a whole: −w² Σ J g θ = Σ g T. The damping takes nothing from it.
      const whole = J.reduce((m, Ji, i) => m + Ji * g[i]! * g[i]!, 0);
      for (const c of [0, 1]) {
        const now = J.reduce((m, Ji, i) => m + Ji * g[i]! * angle[i]![c]!, 0);
        const push = c === 0 ? load.reduce((m, Ti, i) => m + g[i]! * Ti, 0) : 0;
        const shift = (-push / (w * w) - now) / whole;
        angle.forEach((x, i) => (x[c]! += g[i]! * shift));
      }
      const shape = (k: number, i: number) => s.out.modeShapes[k * s.ni + i]!;
      const damping = J.map(() => [0, 0]);
      for (let k = 0; k < s.ns; k++) {
        const mass = J.reduce((m, Ji, i) => m + Ji * shape(k, i) ** 2, 0);
        const q = [0, 1].map(
          (c) => J.reduce((m, Ji, i) => m + Ji * shape(k, i) * angle[i]![c]!, 0) / mass,
        );
        const c = 2 * s.zeta * s.out.frequencies[k]! * w;
        damping.forEach((d, i) => {
          d[0]! -= J[i]! * shape(k, i) * c * q[1]!; // the torque of i w c q, c q its part ahead
          d[1]! += J[i]! * shape(k, i) * c * q[0]!;
        });
      }
      for (const c of [0, 1]) {
        const terms = J.map((Ji, i) =>
          [-w * w * Ji * angle[i]![c]!, damping[i]![c]!, c === 0 ? -load[i]! : 0].map(
            (x) => g[i]! * x,
          ),
        );
        let side = 0;
        const gather = (i: number) => (side += terms[i]!.reduce((a, b) => a + b, 0));
        gather(first);
        for (const { a, b, spring } of joints) {
          if (spring) {
            const twist = spring.sign * (c === 0 ? s.re : s.im)[spring.index]! * (c === 0 ? 1 : -1);
            const torque = g[a]! * spring.k * twist;
            left = Math.max(left, Math.abs(side + torque));
          }
          gather(b);
        }
        for (const x of terms.flat()) size += Math.abs(x);
      }
      const o = line.inertias.findIndex((x) => x.id === at);
      let modes = 0;
      for (const own of s.out.frequencies)
        modes += (w * w + own * own) / Math.hypot(own * own - w * w, 2 * s.zeta * own * w);
      const uneven = Math.sqrt(whole / J[o]!); // √(M/J), times the 1/g that refers T
      worst = Math.max(worst, left / (2 * T * shapeError(s) * uneven * modes + 200 * U * size));
    }
    claim(ctx, {
      measured: worst,
      tolerance: 1,
      note: 'largest torque left over at any spring, over what the eigensolver’s resolution allows',
    });
  });
});

describe('Torsional Modes: modes', () => {
  it('mode shapes are orthogonal in the inertias, to each other and to the line turning as a whole, 200 random lines @claim:torsional-modes/orthogonality', (ctx) => {
    // Jacobi rotations keep the modes orthonormal to each other to rounding, whatever the gaps
    // between them: 10⁻¹³ is the bound the eigensolver's own tests hold over random matrices of up
    // to 24 rows. The line turning as a whole is taken from the gears here, not from the solver, so
    // a mode may also lean towards it by the solver's error in a shape, `resolution` over ω².
    const rng = createRng(testSeed(5));
    let worst = 0;
    for (let i = 0; i < 200; i++) {
      const line = randomLine(rng);
      const s = run(line);
      const { joints } = walk(line);
      const whole = line.inertias.map(() => 1);
      for (const { a, b, ratio } of joints) whole[b] = whole[a]! * ratio;
      const shapes = [
        whole,
        ...Array.from({ length: s.ns }, (_, k) =>
          Array.from(s.out.modeShapes.subarray(k * s.ni, (k + 1) * s.ni)),
        ),
      ];
      const product = (a: number[], b: number[]) =>
        line.inertias.reduce((m, x, e) => m + x.inertia * a[e]! * b[e]!, 0);
      shapes.forEach((a, j) =>
        shapes.slice(0, j).forEach((b, i) => {
          const cosine = Math.abs(product(a, b)) / Math.sqrt(product(a, a) * product(b, b));
          const allowed = 1e-13 + (i === 0 ? s.resolution / s.lambda[j - 1]! : 0);
          worst = Math.max(worst, cosine / allowed);
        }),
      );
    }
    claim(ctx, {
      measured: worst,
      tolerance: 1,
      note: 'largest cosine between two modes, over what is allowed: 10⁻¹³, and the eigensolver’s error in a shape for the line turning as a whole',
    });
  });
});

describe('Torsional Modes: the forced response', () => {
  it('a line with one spring answers as a damped oscillator, through resonance, 300 random lines @claim:torsional-modes/one-spring-response', (ctx) => {
    // The twist x of a spring between Ja, which is shaken, and Jb obeys
    // x″ + 2ζω x′ + ω² x = (T/Ja) sin(wt), so its amplitude is (T/Ja) / |ω² − w² + 2iζωw|.
    // Tolerance: the error in ω² is at most `resolution` plus rounding, under 40 U ω² for two
    // groups. At resonance it is divided by 2ζ ≥ 0.002, and the rest is a few units.
    const rng = createRng(testSeed(6));
    let worst = 0;
    for (let i = 0; i < 300; i++) {
      const [Ja, Jb, k] = [draw(rng, 0.01, 100), draw(rng, 0.01, 100), draw(rng, 1e3, 1e6)];
      const n = draw(rng, 0.2, 5) * (rng.next() < 0.5 ? -1 : 1);
      const zeta = draw(rng, 0.001, 0.2);
      // The running speed is that of b, behind the gear's near side, which has little inertia.
      const line: ShaftLine = {
        inertias: [
          { id: 'far', inertia: Jb },
          { id: 'near', inertia: 1e-3 * Ja },
          { id: 'a', inertia: Ja },
        ],
        springs: [{ id: 's', from: 'a', to: 'near', stiffness: k }],
        gears: [{ id: 'g', from: 'far', to: 'near', ratio: n }],
        orders: [{ id: 'o', at: 'a', order: 2.5, torque: 7 }],
      };
      const B = 1e-3 * Ja + Jb * n * n;
      const w0 = Math.sqrt(k / Ja + k / B);
      const s = run(line, { dampingRatio: zeta });
      for (const r of [0, 0.1, 0.5, 0.999, 1, 1.001, 2, 10]) {
        const speed = (r * w0 * Math.abs(n)) / 2.5;
        if (speed > 5000) continue;
        setSpeed(s, speed);
        const w = r * w0;
        const x = 7 / Ja / Math.hypot(w0 * w0 - w * w, 2 * zeta * w0 * w);
        worst = Math.max(worst, Math.abs(s.out.springTwists[0]! / x - 1) * zeta);
        expect(s.out.springTorques[0]).toBeCloseTo(k * s.out.springTwists[0]!, 12);
      }
    }
    claim(ctx, {
      measured: worst,
      tolerance: 50 * U,
      note: 'largest relative error in the twist, times the damping ratio',
    });
  });

  it('at no speed each spring carries the torque that turns the inertias beyond it, and close to it the response is that but for (w/ω₁)² + 2ζw/ω₁ @claim:torsional-modes/static-twist', (ctx) => {
    // A steady torque T speeds the whole line up together, so a spring carries T's share for the
    // inertia beyond it. At frequency w each mode's part of that is divided by 1 − r² + 2iζr with
    // r = w/ω_k, which changes it by at most r² + 2ζr, and 1 % more: 3 × 10⁻⁶ of the parts, sizes
    // added, at w = ω₁/1000 and ζ = 0.001.
    //
    // Beside that there is rounding. A mode's shape may be out by ρ (`shapeError`). So the torque it
    // puts on a spring with inertia m on its lighter side may be out by ρ√m (Cauchy and Schwarz), and
    // its angle where the order acts, on inertia J, by ρ/√J, where neither angle is itself above
    // 1/√J: 2 T ρ √(m/J) for each mode, everything referred to the first inertia.
    let worst = 0;
    for (const line of settledLines(7, 200)) {
      const o = line.orders[0]!;
      const s = run({ ...line, orders: [o] }, { dampingRatio: 0.001, speed: 0 });
      const { first, joints } = walk(line);
      const g = line.inertias.map(() => 1);
      for (const { a, b, ratio } of joints) g[b] = g[a]! * ratio;
      const weight = line.inertias.map((x, i) => x.inertia * g[i]! * g[i]!);
      const total = weight.reduce((a, b) => a + b, 0);
      const at = line.inertias.findIndex((x) => x.id === o.at);
      const size = line.springs.map((x, e) => {
        let sum = 0;
        for (let k = 0; k < s.ns; k++)
          sum += Math.abs((s.phi[k * s.ni + at]! * s.twist[k * s.ns + e]!) / s.lambda[k]!);
        return x.stiffness * o.torque * sum;
      });
      const expected = new Map<number, { torque: number; rounding: number }>();
      let before = weight[first]!;
      let passed = first === at;
      for (const { a, b, spring } of joints) {
        if (spring) {
          const beyond = passed ? (total - before) / total : before / total;
          const applied = Math.abs(g[at]! / g[a]!) * o.torque;
          const lighter = Math.min(before, total - before);
          expected.set(spring.index, {
            torque: applied * beyond,
            rounding: 2 * s.ns * shapeError(s) * applied * Math.sqrt(lighter / weight[at]!),
          });
        }
        before += weight[b]!;
        passed ||= b === at;
      }
      for (const r of [0, 1e-3]) {
        setSpeed(s, (r * s.out.frequencies[0]!) / s.slope[0]!);
        const change = 1.01 * (r * r + 2 * s.zeta * r);
        for (const [e, { torque, rounding }] of expected)
          worst = Math.max(
            worst,
            Math.abs(s.out.springTorques[e]! - torque) / (change * size[e]! + rounding),
          );
      }
    }
    claim(ctx, {
      measured: worst,
      tolerance: 1,
      note: 'largest error in a spring’s torque, over what the speed and the eigensolver’s resolution allow',
    });
  });

  it('a spring’s torque peaks at the critical speed, and at √(1 − 2ζ²) of it with damping, whichever side of a gear the order is on @claim:torsional-modes/critical-speeds', (ctx) => {
    // The twist of a one-spring line is largest at w = ω√(1 − 2ζ²) (the closed form above,
    // differentiated). The search compares amplitudes, which near the peak differ by (δ/ζ)² for
    // a speed δ off it, so rounding hides δ below about ζ √U = 10⁻⁸ ζ. The tolerance is ten times it.
    let worst = 0;
    for (const at of ['motor', 'wheel', 'pinion'])
      for (const ratio of [-0.25, 3])
        for (const dampingRatio of [0.001, 0.01, 0.1, 0.2]) {
          const s = run(
            {
              inertias: [
                { id: 'motor', inertia: 2 },
                { id: 'wheel', inertia: 1 },
                { id: 'pinion', inertia: 0.3 },
              ],
              springs: [{ id: 's', from: 'motor', to: 'wheel', stiffness: 1e5 }],
              gears: [{ id: 'g', from: 'wheel', to: 'pinion', ratio }],
              orders: [{ id: 'o', at, order: 3, torque: 1 }],
            },
            { dampingRatio },
          );
          const peak = s.out.criticalSpeeds[0]! * Math.sqrt(1 - 2 * dampingRatio ** 2);
          const torque = (speed: number) => (setSpeed(s, speed), s.out.springTorques[0]!);
          let [lo, hi] = [0.5 * peak, 1.5 * peak];
          for (let i = 0; i < 90; i++) {
            const third = (hi - lo) / 3;
            if (torque(lo + third) < torque(hi - third)) lo += third;
            else hi -= third;
          }
          worst = Math.max(worst, Math.abs((0.5 * (lo + hi)) / peak - 1) / dampingRatio);
        }
    claim(ctx, {
      measured: worst,
      tolerance: 1e-7,
      note: 'largest relative error in the speed of the peak, over the damping ratio',
    });
  });

  it('the orders put in the power the damping takes out, example lines and 200 random ones, at rest, at every critical speed and between @claim:torsional-modes/power', (ctx) => {
    // Every term of both sums is positive, so nothing cancels: each is right to about as many units
    // of rounding as it has terms, at most one per order and mode: 4 × 11 here. Allow 10 each.
    const rng = createRng(testSeed(8));
    const lines = [
      ...EXAMPLES.map((e) => e.model),
      ...Array.from({ length: 200 }, () => randomLine(rng)),
    ];
    let worst = 0;
    for (const line of lines) {
      const { s, p } = setup(line, { dampingRatio: draw(rng, 0.001, 0.2) });
      for (const speed of [0, ...s.out.criticalSpeeds, 5000 * rng.next()]) {
        if (speed > 5000) continue;
        setSpeed(s, speed);
        const o = engine.observe(s, p);
        if (speed === 0) expect(o.powerIn).toBe(0);
        else worst = Math.max(worst, Math.abs(o.powerBalance) / o.powerLost);
      }
    }
    claim(ctx, {
      measured: worst,
      tolerance: 440 * U,
      note: 'largest imbalance, over the power lost',
    });
  });

  it('an order at a node of a mode does not excite it, though the critical speed is listed', () => {
    const line: ShaftLine = {
      inertias: ['a', 'b', 'c'].map((id) => ({ id, inertia: 1 })),
      springs: [
        { id: 's1', from: 'a', to: 'b', stiffness: 1e4 },
        { id: 's2', from: 'b', to: 'c', stiffness: 1e4 },
      ],
      gears: [],
      orders: [{ id: 'o', at: 'b', order: 1, torque: 10 }],
    };
    const s = run(line, { dampingRatio: 0.001 });
    setSpeed(s, s.out.criticalSpeeds[0]!); // the ends swing against each other, the middle is still
    expect(s.out.springTorques[0]).toBeLessThan(10);
    setSpeed(s, s.out.criticalSpeeds[1]!);
    expect(s.out.springTorques[0]).toBeGreaterThan(1000);
  });
});
