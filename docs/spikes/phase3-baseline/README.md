# Phase 3 baseline (step 0)

What "the same engine" means before Particle Lab, Piston Lab, Quanta Exchange and Monte Carlo
move out of thermo-explore, and how their tests fare with seeds nobody chose
([phase 3 plan](../../phase-3-plan.md), step 0). Everything here was taken from thermo-explore
at `4dedd6c` (main after
[jarojune/thermo-explore#2](https://github.com/jarojune/thermo-explore/pull/2)), with
`@simengr/kernel` 0.2.0 and `@simengr/equations` 0.1.1 from its lockfile, on 2026-12-12 and
2026-12-13.

| File                                                         | Contents                                                                                   |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| [`golden/particle-lab.json`](golden/particle-lab.json)       | 42 golden traces: 14 cases × seeds 1, 2, 3, 10 000 steps each, a checkpoint every 1000     |
| [`golden/piston-lab.json`](golden/piston-lab.json)           | 36 golden traces: 12 cases × seeds 1, 2, 3, 20 000 steps each, a checkpoint every 2000     |
| [`golden/quanta-exchange.json`](golden/quanta-exchange.json) | 27 golden traces: 9 cases × seeds 1, 2, 3, 100 000 steps each, a checkpoint every 10 000   |
| [`golden/monte-carlo.json`](golden/monte-carlo.json)         | 24 golden traces: 8 cases × seeds 1, 2, 3, 400 sweeps each (100 at 128²), every 50 (or 25) |
| [`seed-sweep.json`](seed-sweep.json)                         | The 71 engine tests run with 200 base seeds: runs, failures and failing bases per test     |
| [`tests.txt`](tests.txt)                                     | The four engines' 71 tests and the runtime's 41, with their tags and status                |
| [`tags.txt`](tags.txt)                                       | Tests per tag in the 71 engine tests                                                       |
| [`page-js.txt`](page-js.txt), [`chunks.txt`](chunks.txt)     | The JS each built page loads, and every built chunk, raw and gzipped                       |

## Golden traces

```bash
pnpm golden:phase3 <thermo-explore checkout> docs/spikes/phase3-baseline          # record
pnpm golden:phase3 <thermo-explore checkout> docs/spikes/phase3-baseline --check  # compare
```

[`tools/phase3-golden.ts`](../../../tools/phase3-golden.ts) uses phase 2's driver and hashing
(`recordGolden` in `@simengr/verify`; see the [phase 2 baseline](../phase2-baseline/README.md)).
One difference: these engines import values, not just types, from `@simengr/kernel` and
`@simengr/equations`, so the checkout must be installed. The engines then run against the
package versions in thermo-explore's lockfile, which is the baseline.

The cases follow the setups thermo-explore's pages use, in SI (the pages show nm and Å), and
then the paths a host takes:

- **Particle Lab.** The defaults, and the setups of concepts 1.2–1.5, 3.1, 4.3, 4.4 and 5.4:
  reflecting, thermal and periodic walls, gravity, the Lennard-Jones tail, a marked origin.
  Helium in large disks and hot xenon in small ones. Every action. Wall temperature, gravity,
  attraction, mass, box size and walls changed in place. A particle count changed mid-run,
  which re-creates the state.
- **Piston Lab.** The defaults, compressions with insulating and thermal walls, a compression
  and expansion, conducting and insulating partitions, free expansion and mixing (with
  `removePartition`), Maxwell's demon, a gas of four. Wall temperature, piston speed and
  height, and walls changed in place. A particle count changed mid-run.
- **Quanta Exchange.** The setups of concepts 2.6, 2.8 and 3.1, two urns, unequal solids.
  Contact and quantum size changed in place, `gather` in both modes, a quanta count changed
  mid-run.
- **Monte Carlo.** The Ising model at the default, near T_c from a cold start, ordered in a
  small field, hot at 16², and at 128². The paramagnet in a field. Temperature, field and
  model changed in place, every action, a lattice size changed mid-run.

Checked:

- Recording takes about 15 s for all 129 traces. A second run with `--check` matches, and so
  does a fresh clone of `4dedd6c` installed with only `@thermo/core` and its dependencies.
- Every case differs by seed, as it should: all four engines draw random numbers from `init`
  on. Only the cases that re-create the state reach epoch 2, so every change listed as "in
  place" is applied by `reconfigure` without a fresh `init`.
- The traces are physically sensible where a number is easy to check: the default gas stays
  at 300 K, thermal walls at 600 K warm a gas from 150 K to about 500 K in the run, and a fast
  adiabatic compression from 34 to 20 nm heats the gas from 300 to 785 K (a slow one would
  reach about 510 K).
- The check is sensitive, tested on copies of the engines so the checkout stayed untouched.
  Particle Lab's timestep scaled by 1.000000001 fails all 42 of its traces from the first
  checkpoint: the gas is chaotic, so any change in rounding grows. Monte Carlo is different.
  Scaling the temperature in its acceptance probability by 1.000000001 changes nothing,
  since a Metropolis decision flips only when a random number lands in that sliver. Scaling
  it by 1.0001 fails all 24 traces, first at sweep 25–200. So the golden traces catch any
  change in Particle Lab's or Piston Lab's arithmetic, but only changes in Monte Carlo and
  Quanta Exchange that alter a decision. Their claims cover the rest.
- CI's `golden` job checks out thermo-explore at `4dedd6c`, installs `@thermo/core`, and runs
  `--check` on GitHub's runners, next to the phase 2 traces. It passed on the commit that added
  it.

## Seed sweep

```bash
pnpm seed-sweep <thermo-explore checkout> <out folder> --runs 200     # the sweep
pnpm seed-sweep <thermo-explore checkout> <out folder> --base 17 --runs 1   # one base again
pnpm seed-sweep <thermo-explore checkout> <out folder> --fixed        # the tests' own seeds
```

[`tools/phase3-seed-sweep.ts`](../../../tools/phase3-seed-sweep.ts) runs the four engines'
tests in the checkout's own Vitest with a setup file that wraps `createRng`: a test's
`createRng(seed)` becomes `createRng(mix(base, test name, seed))`, where `mix` is a hash. So
each test gets seeds of its own, seeds that differ stay different, and two generators built
from one seed are still identical. This is the derivation P3-D7 gives `testSeed()`. No file
in thermo-explore changes, and a failure reproduces from its base. Before the sweep, a check
showed that the wrapper reaches the tests (draws change with the base, and not without one),
and all 71 tests pass at their own seeds through it.

The sweep ran bases 1–200, two Vitest processes at a time on the machine below, in 48 minutes.

**Result: 22 of the 71 tests fail at some seeds, 19 of them more often than P3-D9 allows.**
Monte Carlo's 11 tests never failed. 49 tests in all never failed, which bounds their failure
rate below 1.5 % (95 % confidence), and no lower: 200 runs cannot show 1 in 1,000.

| Engine          | Test                                                                                                      | Failures in 200 | First failure: measured vs limit | First failing bases |
| --------------- | --------------------------------------------------------------------------------------------------------- | --------------: | -------------------------------- | ------------------- |
| Quanta Exchange | N_A = 1: the histogram of q_A passes χ² against g(q) e^{−qε/kT}                                           |             113 | p = 9.68e-7 < 0.001              | 2, 3, 6             |
| Quanta Exchange | N_A = 3: the same                                                                                         |              80 | p = 3.57e-4 < 0.001              | 2, 3, 5             |
| Particle Lab    | measured pressure matches PA = Nk_BT with the excluded-area correction                                    |              77 | 0.00509 > 0.005                  | 3, 7, 9             |
| Piston Lab      | an insulating partition keeps a hot and a cold gas apart; a conducting one brings them to one temperature |              72 | 0.132 > 0.1                      | 2, 5, 8             |
| Particle Lab    | with thermal walls the density falls with height as the barometric formula says                           |              69 | 0.0178 > 0.015                   | 1, 2, 4             |
| Particle Lab    | wall impulse and the virial theorem give the same pressure                                                |              54 | 0.0192 > 0.01                    | 2, 7, 13            |
| Particle Lab    | the kinetic part is N m⟨v_x²⟩ / A; collisions add the excluded-area excess                                |              50 | 0.0184 > 0.01                    | 2, 8, 18            |
| Particle Lab    | mean squared displacement is ballistic at first and grows linearly later                                  |              29 | 0.452 > 0.3                      | 6, 16, 17           |
| Piston Lab      | isothermal compression with thermal walls: W approaches NkT ln(A₁/A₂) as the piston slows                 |              21 | 0.962 < 0.97                     | 14, 15, 27          |
| Piston Lab      | insulated cylinder: the gas energy changes by exactly the work the piston does                            |              18 | 0.00317 > 0.002                  | 5, 11, 14           |
| Particle Lab    | thermal walls bring the gas to the wall temperature                                                       |              16 | 0.0797 > 0.04                    | 5, 12, 23           |
| Particle Lab    | pressure falls below the ideal gas below the Boyle temperature and rises above it                         |              11 | 0.0255 > 0.02                    | 67, 68, 98          |
| Piston Lab      | slow adiabatic compression of the 2D gas follows T·A = constant (γ = 2)                                   |              10 | 2.22 > 2.2                       | 4, 38, 44           |
| Particle Lab    | pressure is proportional to temperature at fixed N and A                                                  |               6 | 0.025 > 0.02                     | 34, 42, 70          |
| Particle Lab    | cold walls condense the gas into clusters; without attraction it stays a gas                              |               4 | 2.19 < 2.2                       | 31, 78, 113         |
| Particle Lab    | pressure is inversely proportional to area at fixed N and T                                               |               3 | 0.0284 > 0.02                    | 10, 101, 114        |
| Particle Lab    | scales the timestep with d√m, so light and large particles stay stable                                    |               3 | 0.00214 > 0.002                  | 106, 112, 176       |
| Particle Lab    | snapshots carry the header, (x, y, vx, vy) per particle and recent wall hits                              |               3 | no wall hit in the window        | 73, 139, 165        |
| Piston Lab      | thermal walls and a moving piston: ΔE = Q + W                                                             |               3 | 0.00678 > 0.005                  | 3, 22, 188          |
| Piston Lab      | the piston's work equals −∫P dA, with P measured from the hits on the piston                              |               2 | 0.985 < 0.99                     | 7, 8                |
| Particle Lab    | kinetic energy is shared equally between x and y motion                                                   |               1 | 0.0247 > 0.0182                  | 112                 |
| Particle Lab    | conserves total energy (velocity Verlet, elastic walls)                                                   |               1 | 0.00214 > 0.002                  | 68                  |

Under P3-D9, a claim designed to fail 1 run in 1,000 fails the gate with three or more failures
in 200. That is the 19 tests above the last three rows. The last three are consistent with
1 in 1,000. Even so, step 5 looks at the energy-conservation test among them, and at the
timestep and snapshot tests above them: a conservation or plumbing check should hold at every
seed, not most.

**What this means.** Most of these tests were written at one seed, with a tolerance that seed
passes. With other seeds the measured value often lands just past the limit (the pressure test
fails at 0.00509 against 0.005). Two other causes show up as well:

- **Correlated samples.** The reservoir χ² test, the worst, says its samples are "close to
  independent" at one per M hop attempts. They are not: the lag-1 autocorrelation of q_A is
  0.79. χ² assumes independent samples, so it rejects about half of all seeds, against the
  exact finite-reservoir distribution as well as against Boltzmann's. Run outside the sweep
  with plain `createRng(seed)`, 36 of seeds 1–60 fail, while the test's own seed 11 passes
  with p = 0.12. With one sample per 10·M hops (autocorrelation 0.19), 0 of 30 seeds fail.
  The physics is right; the test's statistics are not.
- **Events that may not happen.** The snapshot test expects a wall hit in a short window, and
  three seeds have none.

Most failures land just past the limit. A few land at up to about twice it (thermal walls,
wall against virial pressure, the tracer displacement), and step 5 must explain those. Nothing
so far points at the physics: the one test diagnosed has a statistics problem, not a physics
one. It does mean that step 5 has real work. Each of the 22 tests needs one of: a
longer run or more samples, a tolerance set from the estimator's standard error rather than
from one seed, thinning or block averaging for correlated samples, or, for the snapshot test,
a setup that guarantees the event. Every change goes through P3-D10: listed with this sweep as
evidence, reviewed in the physics review, and still passing at the original seed. A second
sweep after step 5 shows whether each fix holds.

## Tests and tags

thermo-explore's `pnpm test` passed in full: core 549, runtime 41 and ui 96, and the merged
report has 1448 tests (1447 passed, 1 not applicable), as at the end of phase 2. The four
engines have 71 tests: Particle Lab 34, Piston Lab 13, Quanta Exchange 13 and Monte Carlo 11.
They carry 22 tags, on 66 test–tag pairs, and the runtime has 41 tests. The gate (plan §4)
compares the moved tests with [`tests.txt`](tests.txt): names may differ only by added
`@claim:` tags.

## Page sizes

From `pnpm baseline` (the phase 1 tool) after thermo-explore's build: 41 pages. 35 of the 36
concept pages load 5,615 bytes of JS up front (2,420 gzipped), and up to 1,039,311 in all
(339,905 gzipped); the other concept page and the map load slightly less, and four pages load
none. Of the chunks, `index.js` is 429,970 bytes (140,713 gzipped) and `engine-worker.js`
61,992 (22,115). Step 9 compares against [`page-js.txt`](page-js.txt) and
[`chunks.txt`](chunks.txt).

## Cost per step

```bash
pnpm cost:phase3 <thermo-explore checkout>
```

[`tools/phase3-cost.ts`](../../../tools/phase3-cost.ts) times steps as phase 2's tool does:
warm up, then the median of 7 batches of at least 200 ms. The machine is a cloud VM: an Intel
Xeon at 2.10 GHz, 4 vCPUs, Linux 6.18, Node 22.23.5. The ranges are two runs, with nothing
else running.

| Engine and case                                 |   µs per step | ns per unit                          |
| ----------------------------------------------- | ------------: | ------------------------------------ |
| Particle Lab, 30 particles                      |     2.49–2.55 | 83–85 per particle                   |
| Particle Lab, 150 particles (default)           |   12.17–12.40 | 81–83 per particle                   |
| Particle Lab, 300 particles                     |   24.60–27.85 | 82–93 per particle                   |
| Particle Lab, 500 particles                     |   41.96–45.18 | 84–90 per particle                   |
| Particle Lab, 150, thermal, periodic or gravity |   12.08–12.97 | 81–86 per particle                   |
| Particle Lab, 150, periodic, Lennard-Jones      |   13.42–13.56 | 89–90 per particle                   |
| Piston Lab, 4 particles                         |     0.49–0.66 | 122–164 per particle                 |
| Piston Lab, 120 particles (default)             |     9.00–9.53 | 75–79 per particle                   |
| Piston Lab, 400 particles                       |   31.36–32.11 | 78–80 per particle                   |
| Piston Lab, 120–200, walls, partition or demon  |    9.15–15.60 | 76–79 per particle                   |
| Quanta Exchange, solids (one hop attempt)       |          0.05 | 52–55                                |
| Quanta Exchange, urn (one draw)                 |          0.04 | 41–42                                |
| Monte Carlo, Ising 16² to 64², kT = 2 (a sweep) |   9.91–166.71 | 39–41 per spin                       |
| Monte Carlo, Ising 128², kT = 2                 | 769.36–794.34 | 47–48 per spin                       |
| Monte Carlo, Ising 64², kT = 5                  | 249.92–255.71 | 61–62 per spin (more moves accepted) |
| Monte Carlo, paramagnet 64², h = 1              | 197.96–201.86 | 48–49 per spin                       |

So about **80–90 ns per particle per step** for both gases, linear in N thanks to the cell
lists; **40–55 ns per hop attempt** for Quanta Exchange; and **40–60 ns per spin per sweep**
for Monte Carlo, more when more moves are accepted. Per frame, `observe` costs 3–4 µs for the
gases and under 0.3 µs for the others, and `snapshot` 2–4 µs, except Monte Carlo's at
about 10 µs (the 64² lattice). `measure` costs about 0.01 µs. These go into each manifest's
`cost` (step 5) as orders of magnitude.
