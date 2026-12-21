# Pipe Network: the input checker and the rounding floor (2026-12-21)

The [rattle exploration](../exploration-rattle.md), section 5.3, proposed a check before `init`
that refuses degenerate networks, so that `convergence` could be a bound for every network the
check accepts. This note records what was found and built. The engine's numbers do not change:
no head, flow, iteration count or golden trace moves.

## 1. Why `convergence` fails

`convergence` compares each head at `tol` with the head of a solve at 10⁻¹², and allows 10 `tol`
of the head range. It is declared to fail in 1 run in 300, because about 1 random network in
100,000 exceeds the factor ([build notes](pipe-network.md), section 11).

The six networks of `networks/ill-conditioned.json` show the cause. In all six, the head
imbalance of every pipe at the end of the solve is below 0.01 `tol` of the head range, so the
stopping rule is not at fault; in four of the six, solves at 10⁻¹² and 10⁻¹⁴ give the same
heads to the last bit. What differs is rounding in the flows:

- A nearly still pipe sits on EPANET's straight line, where its P = 1/h′ is up to 9.3×10⁵ m²/s.
  Rounding of its end heads (u|H|, about 10⁻¹⁴ m) moves its flow by up to 10⁻¹⁰ m³/s, and
  leaves its junctions out of balance by that much. The flow balance can do no better.
- Where that imbalance has to leave through a stiff pipe (P as small as 2×10⁻⁴ m²/s, a small
  pipe carrying much more than it comfortably can), the heads move by imbalance ÷ P: in these
  six, from 6×10⁻⁷ m in a head range of 150 m to 2×10⁻⁴ m in one of 90 km.

So the error is a rounding floor, not a failure to converge: the solve at 10⁻¹² carries a floor
of the same size, and comparing two solves measures both. The six networks' errors of 13 to 39
`tol` are all floor.

## 2. The rounding floor

After each solve that iterates, the engine now computes the floor: the head change that would
balance the junctions' imbalances through the head system at the final flows,
ρ = max |A⁻¹e|, where A is the head system's matrix and e the result `imbalances`. It costs one
factorisation and one back-solve, against the two to five of each that a re-solve already does.
A step whose inputs did not change does not iterate and keeps the floor it had.

Against the exact solution: on Net3 at the default `tol`, ρ = 2.4×10⁻⁸ m, where the 50-digit
solution of the [build notes](pipe-network.md), section 11, puts the engine's largest head
error at 3.0×10⁻⁸ m.

Floors at each `tol`, as a multiple of `tol` × head range:

| Network        | 10⁻⁶      | 10⁻⁸     | 10⁻¹⁰    | 10⁻¹²    |
| -------------- | --------- | -------- | -------- | -------- |
| loop           | 2.3×10⁻¹⁰ | 4.0×10⁻⁸ | 4.0×10⁻⁶ | 4.0×10⁻⁴ |
| single-pipe    | 0         | 0        | 0        | 0        |
| series         | 0         | 0        | 0        | 9.3×10⁻⁵ |
| parallel       | 1.7×10⁻¹⁰ | 0        | 0        | 0        |
| bridge         | 6.3×10⁻⁸  | 3.4×10⁻³ | 0.34     | 34       |
| two-reservoirs | 1.5×10⁻¹⁰ | 5.1×10⁻⁹ | 5.1×10⁻⁷ | 5.1×10⁻⁵ |
| Net1           | 1.3×10⁻¹⁰ | 1.3×10⁻⁸ | 7.0×10⁻⁷ | 7.0×10⁻⁵ |
| Net2           | 2.0×10⁻⁸  | 1.6×10⁻⁶ | 1.0×10⁻⁴ | 1.0×10⁻² |
| Net3           | 3.6×10⁻⁴  | 3.6×10⁻² | 3.6      | 460      |

## 3. The claim `rounding-floor`

With both floors allowed for, the head errors that break `convergence` disappear. Over 3 million
random networks (`randomNetwork`, four seeds of 750,000, inputs drawn as `convergence` draws
them), the largest of (|H − H₁₀⁻¹²| − ρ − ρ₁₀⁻¹²) ÷ (`tol` × head range):

| `tol` | Without the floors (as `convergence`) | Networks above 10, of 3 million | Beyond the floors |
| ----- | ------------------------------------- | ------------------------------- | ----------------- |
| 10⁻⁶  | 2.84                                  | 0                               | 2.84              |
| 10⁻⁸  | 1.94                                  | 0                               | 1.94              |
| 10⁻¹⁰ | 342                                   | 31                              | 2.00              |

The new claim `rounding-floor` states this, with the factor 10 of `convergence`, on the six
ill-conditioned networks and 300 random ones at each of the three `tol`. Measured at its seed:
0.87, 0.61 and 0.23 `tol` of the head range. It also checks that, at 10⁻¹⁰, the six
ill-conditioned networks do break 10 `tol` without the floors, so the claim says something that
`convergence` cannot. Unlike `convergence`, it has held on every network drawn, so it declares
no failure rate.

## 4. The `rounding-floor` warning

`diagnostics` reports `rounding-floor` (warning, key `tol`) when ρ alone exceeds 10 `tol` of the
head range: the heads are then no more accurate than ρ, and a smaller `tol` does not help. The
message gives ρ in metres and the `tol` below which nothing is gained.

| `tol` | Random networks warned, of 100,000 |
| ----- | ---------------------------------- |
| 10⁻⁶  | 0                                  |
| 10⁻⁸  | 0                                  |
| 10⁻¹⁰ | 1                                  |
| 10⁻¹² | 390                                |

No example or benchmark network is warned at the default `tol`; at 10⁻¹², Net3 and the bridge
are. Of the 31 networks of 3 million that break `convergence` at 10⁻¹⁰, 14 are warned: in the
others neither floor passes 10 `tol` alone, but the two together do. That is a fault of the
claim's reference, the solve at 10⁻¹², which has a floor of its own, not of the solve under
test.

The threshold is the claim's factor of 10, not 1, because at 1 the default network Net3 (3.6)
would be warned at the default `tol`, though its heads are within 3×10⁻⁸ m of the exact ones.

## 5. The checker

`checkNetwork(model)` runs before any solve and returns every problem it finds, each with a code,
a JSON pointer to the element and a message. `init` throws with all of them, one a line. It
refuses five conditions, each of which leaves the network undefined or its head system singular
for every input:

| Code                | Condition                                                       |
| ------------------- | --------------------------------------------------------------- |
| `duplicate-node`    | Two nodes (junctions and reservoirs together) share an id       |
| `duplicate-pipe`    | Two pipes share an id                                           |
| `unknown-node`      | A pipe starts or ends at an id that is no node                  |
| `self-loop`         | A pipe starts and ends at the same node                         |
| `isolated-junction` | A junction reaches no reservoir (checked only if the rest pass) |

The engine refused all five before, but stopped at the first; the checker is now exported, so a
host can check a network before it starts a run, and it lists every problem.

As Rattle's `tests/flaws` do, `checker.test.ts` tests each refusal with its code and path beside
a near miss the checker must accept and the engine must solve: a pipe that shares a node's id,
ids that differ only in case, a pipe ending at a reservoir, parallel pipes, a junction joined to
the network only through another junction. It also accepts every example, benchmark and
ill-conditioned network, and 3000 random ones.

**A sixth condition was tried and dropped.** A check that each pipe's resistance is finite
refused a pipe of diameter 10⁻⁷⁰ m, but its near miss, 10⁻⁵⁰ m, passed the check and then made
the head system singular. Where the line falls depends on the flows, which only the solve
knows, so sizes are left to the envelope's `out-of-envelope` warning (diameters below 0.1 m)
and to `not-converged`, an error, as before.

## 6. Cost

Net3 re-solving after each change of the demand multiplier (four iterations): 74 µs a step with
the floor, 85 µs without, one run each on a 4-core cloud machine, so within the noise. A step
with unchanged inputs, which `pnpm cost:engine` measures, does no iteration and computes nothing
new.

## 7. For the owner

1. **Restate `convergence` as `rounding-floor` states it?** Recommended: yes. `convergence`
   would then hold the error beyond both floors to 10 `tol`, a statement that has held on 3
   million networks, and would no longer declare that 1 run in 300 fails. `rounding-floor` would
   then be folded into it. This changes a claim's statement, so it is the owner's call, and the
   physics review would need to see it. Left unchanged here.
2. **Warning, not refusal.** The floor depends on the inputs, which change at every step, so it
   cannot be known before the run; and a network with a high floor still has heads good to a
   micrometre or so. Recommended: keep it a warning, as built.
3. **Physics review.** The new claim and the new diagnostic need a review of their own (ADR
   0019), although no number the engine reports has changed.
