# Pipe Network: build notes (phase 5, step 5)

Measurements and findings from building `pipe-network`, EPANET stage 1, on 2026-12-18. The
engine is private and unreleased; no changeset (P5-D14). Every timing is from an Intel Core
i9-14900HX laptop (32 logical CPUs), Windows 11 (10.0.26300), Node 22.23.4.

## 1. Go/no-go

The plan's step 5 sets four tests before the gallery and the review. All four pass: **go**.

| Test                  | Result                                                                                                                                                                                              |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Analytic agreement    | `one-junction` (single pipe under each law and with a minor loss, series, parallel, two reservoirs, reversed): at most 2.8×10⁻¹¹ of the head range, against 2×10⁻¹⁰                                 |
| The EPANET comparison | `epanet`: 11 cases, every head and flow within its allowance (worst 0.83 of it, Net3); heads within 3×10⁻¹³ m on seven cases, 1.4×10⁻⁷ m worst (Net3). Section 11 gives the figures since the datum |
| A bounded solve cost  | 56–94 ns per pipe for a step with unchanged inputs; a re-solve after an input change 140–184 ns per pipe per iteration, 2–5 iterations; Net3 65 µs                                                  |
| A clear diagnostic    | `not-converged` (error) after 200 iterations or a singular head system, with the imbalances; `negative-pressure` (warning); tested in `contract.test.ts`                                            |

Over 3000 random networks with changed inputs, no solve took more than 14 iterations and none
failed to converge; EPANET takes 2–9 iterations on the reference cases, the engine 2–8.

## 2. The EPANET reference

OWA-EPANET 2.2 (commit `4d8d82d`) is compiled on this laptop with Microsoft C/C++ 19.44 by
`pnpm reference:pipe-network`. The owner decided on 2026-12-18 that a dev-only script builds
EPANET at a pinned commit to read its fill (step 3). The heads and flows come from the same
build, not from epanet-js as the step's text says: one build gives both, at a commit the file
names, and the C driver can set EPANET's stopping criteria and read its last corrections. JRJune
accepted this departure on 2026-12-18 (pull request 81). Cloud sessions cannot fetch or compile EPANET, so the
recording ran on the laptop. The
[reference README](../../engines/pipe-network/reference/README.md) gives the method.

**EPANET's π.** `types.h` falls back to `#define PI 3.141592654` when the C library has no
`M_PI`, which Microsoft's compiler defines only under `_USE_MATH_DEFINES`. The first recording
had every Darcy–Weisbach and Chezy–Manning head off by 2.6×10⁻¹⁰ relative; Hazen–Williams heads
agreed to 10⁻¹³ m. The resistances use π, and $(3.141592654/\pi)^{-2} - 1 = -2.6\times10^{-10}$.
The script now defines `_USE_MATH_DEFINES` everywhere, and those heads agree to 10⁻¹³ m too. A
Windows build of EPANET without it computes slightly different results from a Linux one.

## 3. A pipe with no flow

Under a power law (Hazen–Williams or Chezy–Manning) the gradient $h'(Q)$ vanishes at $Q = 0$.
EPANET replaces the law below the gradient `RQTOL` = 10⁻⁷ ft/(ft³/s) with the line
$h = \mathrm{RQTOL}\,Q$, so $P = 1/h' \approx 9.3\times10^5$ m²/s. Two consequences:

- **Rounding in the heads becomes flow.** A head of 100 m carries rounding of about 10⁻¹⁴ m,
  and $P$ turns it into 10⁻⁸ m³/s. The balanced bridge's cross pipe ends at a flow of
  2.6×10⁻¹¹ m³/s, not 0, and Net3's pipe 333 differs from EPANET by 2.9×10⁻⁸ m³/s with both
  solvers' last corrections exactly 0: each sits at its own rounded fixed point. EPANET cannot
  meet any limit on the flow change below 10⁻⁸ m³/s on the bridge (warning 1, unbalanced), so
  the recording sets none.
- **Newton converges linearly there.** Near $Q = 0$, $h \propto Q^{1.852}$, and Newton's step
  reduces the error by $1 - 1/1.852 = 0.46$ each iteration, so the error left after a step is
  $0.46/(1 - 0.46) \approx 0.85$ of the step. The `epanet` claim's allowance is twice each
  solver's last correction for that reason.

The claims carry a term $8u\,P_k(|H_a| + |H_b|)$, $u = 2^{-53}$, for this. Without it Net3's
pipe 333 fails at 2979 times the corrections; with it, 0.83 of the allowance. Since the datum
(section 11) `epanet` takes the network's largest such term.

## 4. The flow balance closes to rounding (a departure from P5-D6)

P5-D6 put the junction flow balance in the solver class, relative to the flows' size. The first
solve did not converge on the bridge and Net3 at `tol` 10⁻¹²: the zero-flow pipes above keep the
imbalance near 10⁻¹⁴ of $\sum|Q|$ whatever the solver does. The gradient method keeps the flow
balance exact at every iteration (the flow update satisfies it identically, given the head
solve), so its residual is rounding, of the flows and of the head-driven flows through large $P$.
The ledger is now in the **rounding** class, bound 10⁻¹³, scaled by
$\texttt{flowRounding} = \sum|Q| + 2\max|H|\sum P$. Over 6000 random solves the worst residual was 1.05 units of rounding
of that scale; 10⁻¹³ is about 450 (section 11: 8.8 units since the datum). The head balance stays
in the solver class, and it alone decides when the solve stops. JRJune accepted this on
2026-12-18 (pull request 81); the physics review should still note it.

## 5. Convergence

Over 1000 random networks, the heads at `tol` against those at 10⁻¹²: worst error 1.08, 0.62
and 0.80 times `tol` × head range at `tol` = 10⁻⁶, 10⁻⁸ and 10⁻¹⁰; at most 13 iterations. The
`convergence` claim holds the heads to 10 `tol` × head range and the iterations to 30. Flows
relative to $\sum|Q|$ reach 1626 `tol` at 10⁻⁶ (a pipe near zero flow, large $P$), so flows are
not claimed that way.

## 6. Fill against EPANET's order (moved here from step 3)

Entries below the diagonal of the factor of the head system, the kernel's minimum-degree order
against EPANET's (read from `types.h`: `Ncoeffs` and `XLNZ`):

| Network | Junctions | Fill here | Fill, EPANET | Factor here | Factor, EPANET |
| ------- | --------- | --------- | ------------ | ----------- | -------------- |
| loop    | 6         | 2         | 2            | 9           | 9              |
| Net1    | 8         | 3         | 3            | 13          | 13             |
| Net2    | 35        | 9         | 5            | 48          | 44             |
| Net3    | 91        | 67        | 59           | 177         | 169            |

The orders differ in tie-breaking, not in kind. `epanet-fill` holds the factor to 1.1 times
EPANET's (Net2 is +9 %, Net3 +4.7 %). A smaller factor would need EPANET's tie-breaking rule in
the kernel, which step 3 left as a later choice.

## 7. Cost

`pnpm cost:engine pipe-network` measures a step with the inputs unchanged, which does no
iteration: 56–94 ns per pipe over the presets. A re-solve was timed by hand, alternating the
demand multiplier between 1 and 1.5 for 0.5 s:

| Network | Pipes | Junctions | `init`   | Re-solve | Iterations | ns per pipe per iteration |
| ------- | ----- | --------- | -------- | -------- | ---------- | ------------------------- |
| loop    | 8     | 6         | 19.1 µs  | 2.9 µs   | 2          | 184                       |
| Net1    | 12    | 8         | 32.3 µs  | 8.5 µs   | 5          | 142                       |
| Net2    | 40    | 35        | 93.6 µs  | 12.6 µs  | 2          | 158                       |
| Net3    | 116   | 91        | 246.8 µs | 65.0 µs  | 4          | 140                       |

## 8. Gaps found in the guide and tools

1. `pnpm new-engine` failed at its Prettier step on Windows: `execFileSync('pnpm', …)` cannot
   run pnpm's `.cmd` without a shell. Fixed in `tools/new-engine.ts`.
2. `pnpm cost:engine` did not pass a model to `init` or to the cost unit. It now runs each preset
   at its example model, passes the model to `count`, and times `init` (a column and a note).
3. `cost:engine` measures a step at a preset with fixed inputs. For a steady-state engine that
   is the cheapest step; the cost of a re-solve after an input change needs its own
   measurement, done by hand here.
4. Section 12 of the guide gives a layout for a reference recorded by a Python script; a
   compiled reference with a converter is laid out the same way, in `tools/references/` and the
   engine's `reference/`, with a root script `pnpm reference:<engine>`.
5. The gallery could not show a model input, per-element results or a network; it now draws any
   network a snapshot holds (authoring guide, section 11).
6. `pnpm seed-sweep:engine` could not start its runs on Windows, for the reason in item 1. Fixed
   in `tools/seed-sweep-engine.ts`.
7. A sweep varies params only, so it cannot sweep the demand or the network.

## 9. Runs from the browser

Chromium's `Math.pow` differs from Node's in the last bit, so the browser's run records do not
replay bit for bit in Python (through Node): all three presets differ from the first checkpoint
on. `supply` differs by 10⁻¹⁵ m³/s or less on `two-loops` and `two-reservoirs`, and by
7.5×10⁻¹¹ m³/s on `balanced-bridge`, where the cross pipe turns rounding in the heads into flow
(section 3); since the datum (section 11) the bridge's difference is 2×10⁻¹⁵ m³/s. In one browser
the records replay exactly, in a Web Worker and on the main thread.

## 10. Random seeds

`pnpm seed-sweep:engine pipe-network --runs 200` on 2026-12-18 ran the 57 tests at 200 random
seed bases. Every test passed at every base except **`convergence`, which failed at 35 of the
200** (2 at `tol` = 10⁻⁶, 3 at 10⁻⁸ and 31 at 10⁻¹⁰). It passes at its own seed. The claim is
not statistical, so it should never fail.

The cause is rounding in the heads when almost no water flows. A search of 150,000 random
networks found 86 that break the claim (1 in 1700). All 86 have one reservoir and a demand
multiplier of at most 0.22 (drawn from 0 to 3), so the whole head range is 0.9 m or less,
often well under 1 mm, on heads of about 80 m. The head solve leaves an error of some units of
rounding of the heads themselves, multiplied by the spread of the pipes' $P$, and that is more
than 10 `tol` of so small a range.

- **The errors are tiny:** at most 4.5×10⁻⁹ m in those 86 cases.
- **Three of the 86 did not converge** in 200 iterations, all with a multiplier below
  1.4×10⁻⁴, and the engine said so (`not-converged`). The "no solve failed" of section 1 was
  over 3000 networks, too few to see it.
- **Heads measured from the reservoir cure it.** Subtracting the reservoir's head from every
  head and elevation leaves the physics unchanged and the rounding much smaller: all 86 then
  meet the claim and converge.

JRJune asked for the fix on 2026-12-18.

## 11. Heads measured from the first reservoir

The solve now works with heads less the first reservoir's (its shift included) and adds that
head back for the results. `convergence` is unchanged: same test, tolerance and seed.

| Measured on the same random networks            | Before          | After             |
| ----------------------------------------------- | --------------- | ----------------- |
| `convergence` broken, of 150,000                | 86              | 0                 |
| Solves not converged, same 150,000              | 3 networks      | none              |
| Most iterations                                 | 200             | 14                |
| Seed sweep: bases failing `convergence`, of 200 | 35              | 1                 |
| A network with no demand and one reservoir      | `not-converged` | converges, flow 0 |

**Against the exact solution.** The Hazen–Williams cases were solved in 50-digit arithmetic
(Newton's method in Python's `decimal`, from the engine's own resistances, until the flows
changed by less than 10⁻³² m³/s), which gives each solver's true error:

| Case   | Largest flow error, m³/s: EPANET | Before    | After     | Largest head error, m: EPANET | Before    | After     |
| ------ | -------------------------------- | --------- | --------- | ----------------------------- | --------- | --------- |
| bridge | 9.6×10⁻¹¹                        | 2.6×10⁻¹¹ | 1.6×10⁻¹² | 1.5×10⁻⁸                      | 2.9×10⁻⁹  | 2.6×10⁻¹⁰ |
| Net1   | 4.4×10⁻¹⁴                        | 7.5×10⁻¹⁴ | 2.4×10⁻¹⁷ | 1.2×10⁻¹³                     | 1.7×10⁻¹³ | 2.7×10⁻¹⁴ |
| Net2   | 1.2×10⁻¹³                        | 2.5×10⁻¹² | 2.5×10⁻¹² | 8.9×10⁻¹³                     | 5.3×10⁻¹² | 4.1×10⁻¹² |
| Net3   | 1.6×10⁻⁸                         | 1.3×10⁻⁸  | 5.4×10⁻¹⁰ | 2.6×10⁻⁹                      | 1.5×10⁻⁷  | 3.0×10⁻⁸  |

**Two claims' tests had to change**, both for the owner to accept:

1. **`head-balance`** now measures each pipe's head drop from the datum, with its tolerance as it
   was. Read from the results, the drop between two heads of about 80 m is rounded to 10⁻¹⁴ m.
   The old solve hid this, because it computed the flows from the rounded heads. Measured the
   old way, 128 of 150,000 networks exceed the tolerance and 29 of 200 seed bases fail; from the
   datum, none.
2. **`epanet`** failed on one flow of Net3 (pipe 191) at 2.77 times its allowance, although the
   engine had moved closer to EPANET there, from 4.9×10⁻¹⁰ to 1.9×10⁻¹⁰ m³/s. The allowance
   includes the engine's own last correction, which fell from 3.2×10⁻¹⁰ to 2.6×10⁻¹¹ m³/s. The
   exact solution shows the gap is about half EPANET's error (9.7×10⁻¹¹ m³/s, where its last
   correction is 2.9×10⁻¹²) and half the engine's (9.2×10⁻¹¹). Both are rounding from pipes with
   no flow: the flow balance is exact, so an error in such a pipe is carried by the pipes round
   it. The rounding term $8u\,P_k(|H_a| + |H_b|)$ is now the network's largest instead of the
   pipe's own. That loosens the flows' allowance to 1.1×10⁻⁷ m³/s on the bridge (largest flow
   0.06 m³/s) and 1.8×10⁻⁷ m³/s on Net3 (0.94 m³/s), which have pipes with no flow. On the other
   nine cases the term is at most 10⁻¹² m³/s, and no head's allowance changes.

`bridge-symmetry` keeps its formula, but its value rises from 9×10⁻⁹ to 1.1×10⁻⁷ m³/s: the cross
pipe now sits fully on the RQTOL line, where $P$ is 9.3×10⁵ m²/s. The measured flow fell from
2.6×10⁻¹¹ to 8.6×10⁻¹³ m³/s.

**What is left.** One seed base of 200 still fails `convergence`, at 14.3 against 10, for another
reason: conditioning. Over 1.2 million random networks at `tol` = 10⁻¹⁰, 13 exceed 10, 33 at
most. All lose between 44 m and 26 km of head, through small pipes asked for several times what
they could carry; the errors are at most 3.7×10⁻⁵ m. The old solver had 20 such networks in the
same 1.2 million, beside 585 from rounding. So the factor 10 is not a bound, and the nightly run
can be expected to report it about once in 300 nights. The choices are a larger factor, random
networks with realistic head losses, or one more Newton iteration after the stopping test; none
is taken here.

**The golden traces** were recorded again. Every iteration count is the same. `headRange` and
`minPressure` move by at most 2.6×10⁻⁹ m and `supply` by 1.6×10⁻¹¹ m³/s, all on the bridge or in
the last digits. `flowRounding` changes most, as its heads are now measured from the datum.

**Cost** is unchanged within the noise: 49–90 and 52–81 ns per pipe, against 47–76 and 51–86 for
the old solver in alternate runs. The recorded 56–94 stays.

## 12. The physics review's questions (issue 86, 2026-12-19)

Measured while answering JRJune's review. The solve is unchanged. The random networks are
`randomNetwork` of `src/models.ts`, and for low Reynolds numbers the same with Darcy–Weisbach
demands cut by 3 to 3000 times.

**Can the bad networks be recognised? Not by speed.** Over 1.8 million more networks at `tol` =
10⁻¹⁰, 18 broke the factor 10 of `convergence`, 39 at most. Of the eight looked at closely, the
highest speeds run from 1.3 to 55 m/s and the head ranges from 9 m to 95 km, so no limit on speed
or head range would exclude them. With section 11's 13, that is 31 in 3 million, or about 1 in
300 runs of 300 networks, which the claim now declares.

**Rounding sets a floor near `tol` = 10⁻¹².** The same test on 600,000 networks, each against its
own solution at 10⁻¹⁴:

| `tol` | Above 10 `tol` | Worst, in `tol` | Worst, m |
| ----- | -------------- | --------------- | -------- |
| 10⁻⁶  | 0              | 1.9             | 1.4×10⁻² |
| 10⁻⁸  | 0              | 1.6             | 4.1×10⁻⁴ |
| 10⁻¹⁰ | 7              | 20              | 9.9×10⁻⁵ |
| 10⁻¹² | 904            | 2080            | 9.9×10⁻⁵ |

**The last correction bounds the flows, not the heads.** The largest flow error over the largest
last flow correction was 0.56 at `tol` = 10⁻¹⁰ (2 million networks) and 1.36 at 10⁻⁶ and 10⁻⁸
(1.3 million). The same ratio for heads reached 4.1. So `flow-accuracy` claims twice the last
correction, and no such claim is made for heads.

**Low Reynolds numbers.** 240,000 Darcy–Weisbach networks, about 60 % of their pipes laminar and
10 % transitional: all converged, in at most 8 iterations, and none broke `convergence`.

**Each junction's balance.** Over 720,000 networks the largest imbalance was 2.4×10⁻⁸ m³/s. Above
a floor of 10⁻⁹ m³/s, no junction was out by more than 2.2×10⁻⁷ of its through-flow. In 20,000
trees drawn over the whole envelope, with head ranges up to 140 km, it reached 7×10⁻⁶ m³/s, and
`junction-imbalance` reported 4 % of them.

**An allowance for each pipe in `epanet`.** Three forms of the rounding term were tried on every
case:

| Rounding term for pipe k                                          | Worst ratio    | Largest on Net3, m³/s |
| ----------------------------------------------------------------- | -------------- | --------------------- |
| The network's largest 8u P(\|Hₐ\| + \|H_b\|), as claimed          | 0.50           | 1.8×10⁻⁷              |
| The pipe's own 8u P(\|Hₐ\| + \|H_b\|)                             | **2.8** (Net3) | 1.8×10⁻⁷              |
| The pipe's own u P(\|Hₐ\| + \|H_b\|), plus every junction's share | 0.58           | 4.5×10⁻⁸              |

The third takes rounding of $r_i = u\sum_k P_k(|H_a| + |H_b|)$ in each junction's equation and
carries it through the inverse of the head system to pipe k: $P_k \sum_i |A^{-1}_{ai} -
A^{-1}_{bi}|\,r_i$. It is derived, has no factor to choose, gives each pipe its own allowance,
and holds on every case. It needs the dense inverse, which is fine in a test. Recommended for a
later version; 0.1.0 keeps the empirical allowance, as the review asks.

**EPANET's rounding near 80 m.** EPANET did not meet its own accuracy on one random network with
a head range of 24 µm, because it does not subtract a datum. On Net2 under Darcy–Weisbach at 5 %
demand, one head was 1.41 times its allowance and the flows were 4.4×10⁻¹³ m³/s apart. Given the
same network with heads measured from the first reservoir, EPANET's flows were within 4.7×10⁻¹⁷
m³/s of the engine's. The cases with little demand are therefore recorded that way; no allowance
was changed.

**The threshold of the straight line.** The flow below which the line replaces the law:

| Pipe         | Hazen–Williams, C = 120 | Chezy–Manning, n = 0.012 |
| ------------ | ----------------------- | ------------------------ |
| 500 m, 0.1 m | 1.3×10⁻¹³ m³/s          | 3.4×10⁻¹² m³/s           |
| 500 m, 0.5 m | 1.3×10⁻⁹ m³/s           | 1.8×10⁻⁸ m³/s            |
| 100 m, 1 m   | 4.4×10⁻⁷ m³/s           | 3.7×10⁻⁶ m³/s            |
| 1 m, 1 m     | 9.9×10⁻⁵ m³/s           | 3.7×10⁻⁴ m³/s            |

There the head loss jumps by at most 4×10⁻¹⁰ m. Sweeping demand down and back up on the loop gave
two solutions at 3×10⁻⁹ of the demand under Chezy–Manning, 2.6×10⁻¹² m³/s apart.

**The golden traces** were recorded again, with a ninth case (Darcy–Weisbach from turbulent to
laminar). In the 24 old traces only the new param and the checksum of the results, which now
include `imbalances`, differ. The 11 earlier EPANET cases came out identical.
