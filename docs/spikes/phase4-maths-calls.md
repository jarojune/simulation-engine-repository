# Phase 4 planning: where the engines call approximated maths

Phase 3 found that a run in Chromium and the same run in Node can differ in the last bit,
because V8's `Math.exp`, `Math.log`, `Math.cos` and `Math.pow` give different results in
Chromium 158 and Node 22 (V8 12.4): over 20,000 inputs, 2,007, 1,135, 662 and 1,884 last
bits differed ([phase 3 plan](../phase-3-plan.md#step-7-gallery), step 7). ECMAScript allows
this: those functions are "implementation-approximated". `Math.sqrt` and the arithmetic
operators are exactly rounded by IEEE 754, so they never differ.

The owner decides at the start of phase 4 whether the kernel should supply exact versions of
those functions, after measuring the cost ([phase 4 plan](../phase-4-plan.md), P4-D1). Before
the cost of one call can be measured, this records how many calls there are, and where.

Measured on 2026-12-15 with [`tools/phase4-maths-calls.ts`](../../tools/phase4-maths-calls.ts)
(`pnpm maths-calls`), at `9d6c54d`, on Node 22.23.5. It replaces each function with a
counting wrapper and runs each engine at its defaults and every preset: `init`, 200 steps,
one `observe`, then 2,000 counted steps, and times 2,000 more uncounted steps. The exponent
operator (`**`) cannot be wrapped, so it is not counted.

## Result

**Stepping almost never calls them.** Per step, Particle Lab and Piston Lab call `Math.pow`
once, and `Math.log` about once in 100 steps where thermal walls draw a speed; the other four
engines call none. In the same run, a step took 0.07 µs (Quanta Exchange's reservoir) to 274 µs
(Monte Carlo at high temperature), and 9 to 40 µs in Particle Lab and Piston Lab, so even a
slow exact function would add little to stepping.

**The calls are in `init` and `observe`.**

- `init` draws Maxwell–Boltzmann speeds (`Math.log`, 100 to 300 calls), builds Quanta
  Exchange's tables of $\ln\Omega$ (up to 36,240 `Math.log` and 2,001 `Math.exp` for two
  unequal solids) and Monte Carlo's acceptance table (4 or 5 `Math.exp`).
- `observe` computes entropies (Heat Grid, 2,480 to 2,560 `Math.log`, one per cell, and
  Thermal Network, 3), and powers in Particle Lab's and Piston Lab's reduced-unit conversions
  (about 50 and 31 `Math.pow`).

So a run in a chaotic engine (Particle Lab, Piston Lab) can diverge from its first frame,
because the starting velocities differ in the last bit; a run in Heat Grid, Thermal Network
or Quanta Exchange keeps the same state and differs only in observables that take a
logarithm. This matches phase 3's comparison, where those engines first differed at frames 0
to 35.

**Not yet known:** the exponent operator's share. It is used in Heat Grid's `init`
(`(i - ci) ** 2`), Piston Lab's `step` (`v ** 2`, at every wall collision) and some
equations. V8 compiles `x ** 2` through its `pow`, so it is in scope for P4-D1; step 0 of the
phase 4 plan checks it, and an exact replacement (`x * x`) changes no number where `pow` is
already exact for squares.

**Answered (2026-12-15):** `x ** 2` equalled `x * x` on every one of 1,000,000 inputs in Node,
Chromium, Firefox and WebKit ([step 0](phase4-baseline/README.md#the-exponent-operator)).

## Calls

| Engine          | Preset                | `init`              | one `observe`   | per `step` (2000 steps) | µs per step, uncounted |
| --------------- | --------------------- | ------------------- | --------------- | ----------------------- | ---------------------: |
| heat-grid       | defaults              | log 2480            | log 2480        | –                       |                     61 |
| heat-grid       | slab                  | log 2480            | log 2480        | –                       |                     80 |
| heat-grid       | hot-spot              | log 2560            | log 2560        | –                       |                     74 |
| heat-grid       | series                | log 2480            | log 2480        | –                       |                     80 |
| heat-grid       | parallel              | log 2480            | log 2480        | –                       |                     68 |
| heat-grid       | block-in-air          | log 2560            | log 2560        | –                       |                     52 |
| thermal-network | defaults              | –                   | log 3           | –                       |                   4.11 |
| thermal-network | pair                  | –                   | log 3           | –                       |                   2.51 |
| thermal-network | chain                 | –                   | log 3           | –                       |                   1.97 |
| thermal-network | triangle              | –                   | log 3           | –                       |                   1.40 |
| thermal-network | thermometer           | –                   | log 3           | –                       |                   1.45 |
| particle-lab    | defaults              | log 150, pow 6      | pow 50          | pow 1                   |                     12 |
| particle-lab    | argon                 | log 150, pow 6      | pow 50          | pow 1                   |                     11 |
| particle-lab    | maxwell-boltzmann     | log 300, pow 6      | pow 50          | pow 1                   |                     40 |
| particle-lab    | hot-walls             | log 100, pow 6      | pow 50          | log 0.01, pow 1         |                     13 |
| particle-lab    | atmosphere            | log 100, pow 6      | pow 50          | log 0.01, pow 1         |                     13 |
| particle-lab    | lennard-jones         | log 150, pow 6      | pow 49          | pow 1                   |                     22 |
| particle-lab    | condensation          | log 150, pow 6      | pow 50          | log 0.04, pow 1         |                     27 |
| piston-lab      | defaults              | log 124, pow 7      | log 4, pow 31   | pow 1                   |                     16 |
| piston-lab      | insulated             | log 124, pow 7      | log 4, pow 31   | pow 1                   |                   8.95 |
| piston-lab      | adiabatic-compression | log 124, pow 7      | log 4, pow 31   | pow 1                   |                   8.63 |
| piston-lab      | thermal-walls         | log 124, pow 7      | log 4, pow 31   | log 0, pow 1            |                     12 |
| piston-lab      | conducting-partition  | log 124, pow 10     | log 4, pow 32   | log 0.01, pow 1         |                     15 |
| piston-lab      | free-expansion        | log 122, pow 8      | log 2, pow 30   | pow 1                   |                     16 |
| piston-lab      | mixing                | log 124, pow 9      | log 4, pow 31   | pow 1                   |                     15 |
| piston-lab      | demon                 | log 204, pow 8      | log 4, pow 31   | pow 1                   |                     25 |
| quanta-exchange | defaults              | exp 81, log 1680    | log 30, log1p 2 | –                       |                   0.38 |
| quanta-exchange | two-solids            | exp 81, log 1680    | log 30, log1p 2 | –                       |                   0.27 |
| quanta-exchange | few-quanta            | exp 5, log 72       | log 14, log1p 2 | –                       |                   0.20 |
| quanta-exchange | unequal-solids        | exp 2001, log 36240 | log 18, log1p 2 | –                       |                   0.07 |
| quanta-exchange | reservoir             | exp 1001, log 15348 | log 9, log1p 1  | –                       |                   0.07 |
| quanta-exchange | ehrenfest-urn         | exp 101, log 1140   | log 9           | –                       |                   0.20 |
| monte-carlo     | defaults              | exp 4               | –               | –                       |                    162 |
| monte-carlo     | ising                 | exp 4               | –               | –                       |                    185 |
| monte-carlo     | near-critical         | exp 4               | –               | –                       |                    206 |
| monte-carlo     | hot                   | exp 4               | –               | –                       |                    274 |
| monte-carlo     | paramagnet            | exp 5               | –               | –                       |                    200 |
