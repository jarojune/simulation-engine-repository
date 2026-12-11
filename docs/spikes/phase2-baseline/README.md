# Phase 2 baseline (step 0)

What "the same engine" means before Heat Grid and Thermal Network move out of
thermo-explore ([phase 2 plan](../../phase-2-plan.md), step 0). Everything here was taken
from thermo-explore at `d6d551c` (main after
[jarojune/thermo-explore#1](https://github.com/jarojune/thermo-explore/pull/1)), with the
engines loaded from their source as they are, on 2026-12-11.

| File                                                         | Contents                                                                                       |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| [`golden/heat-grid.json`](golden/heat-grid.json)             | 39 golden traces: 13 cases × seeds 1, 2, 3, 3000 steps each, a checkpoint every 250 steps      |
| [`golden/thermal-network.json`](golden/thermal-network.json) | 21 golden traces: 7 cases × seeds 1, 2, 3, 150 000 steps each, a checkpoint every 10 000 steps |
| [`tests.txt`](tests.txt)                                     | The two engines' 25 tests, with their tags and status                                          |
| [`tags.txt`](tags.txt)                                       | Tests per tag in those 25                                                                      |

## Golden traces

```bash
pnpm golden <thermo-explore checkout> docs/spikes/phase2-baseline          # record
pnpm golden <thermo-explore checkout> docs/spikes/phase2-baseline --check  # compare
```

[`tools/phase2-golden.ts`](../../../tools/phase2-golden.ts) drives each engine the way
thermo-explore's `EngineDriver` does. It clamps params, and a parameter change goes through
`reconfigure` (a fresh `init` with the same seed when that returns false). The timestep is
recomputed after every change, and actions run between steps. At each checkpoint it stores
SHA-256 of every observable's binary64 bits (keys sorted) and of the snapshot buffer, plus the
epoch (how many times the state was re-created). The final observables are also kept as
numbers, to help find what changed when a trace stops matching.

The cases cover every scene and layout preset, and then the paths a host takes:

- **Heat Grid.** Each scene (pulse in steel and in copper, slab, series, parallel, block in
  air, blank plate). Each boundary (insulated, held at T0, convection). Grids of 16, 32, 64
  and 96 cells, and a 1 cm plate. Then the inputs that P2-D3 says `applyInputs` must
  reproduce: Thot, Tcold, T0, hconv and the boundary changed in place mid-run. Painting with
  every tool and `equalize`, with glass painted into wood so the step takes several substeps.
  A grid change mid-run, which re-creates the state.
- **Thermal Network.** Each layout. The thermometer moved twice. Bodies of unequal size and
  temperature. G and the layout changed in place, and a temperature change that restarts the
  run.

Checked:

- Recording takes about 12 s for all 60 traces. A second run with `--check` matches.
- Traces are identical across seeds for every case, as expected: neither engine draws random
  numbers. The three seeds stay in the baseline because P2-D5 asks for them, and because a
  moved engine that started to use the RNG would show up here.
- The check is sensitive. Changing Heat Grid's timestep factor from `0.15` to
  `0.150000000150` makes `--check` fail, with every Heat Grid trace first differing at step 250. Thermal Network still matches.
- CI checks out thermo-explore at `d6d551c` and runs `--check` (the `golden` job in
  [`ci.yml`](../../../.github/workflows/ci.yml)). So the traces recorded here are also
  reproduced on GitHub's runners, which covers the plan's risk about floating-point results
  differing between machines.

## Tests and tags

The 25 tests in `heat-grid.test.ts` (15) and `thermal-network.test.ts` (10) all pass. They
are the same lines as in the [phase 1 baseline](../phase1-extract-baseline/tests.txt) and
[result](../phase1-result/tests.txt). The gate check (plan §4) compares the moved tests with
this list: names may differ only by added `@claim:` tags.

## Cost per step

```bash
pnpm cost <thermo-explore checkout>
```

[`tools/phase2-cost.ts`](../../../tools/phase2-cost.ts) warms each engine up, then times
batches of steps of at least 200 ms and reports the median of 7 batches. The machine is a
cloud VM: an Intel Xeon at 2.10 GHz, 4 vCPUs, Linux 6.18, Node 22.23.5. Two runs a minute
apart differed by up to 40 % on single rows, so read these as a range, not as exact figures.

**Heat Grid.** Cost is linear in cells × substeps:

| Case                                  | Cells | Substeps |   µs per step | ns per cell per substep |
| ------------------------------------- | ----: | -------: | ------------: | ----------------------: |
| Slab, steel, 16 cells                 |   160 |        1 |       3.6–4.5 |                   22–28 |
| Slab, steel, 32 cells                 |   640 |        1 |     12.7–16.4 |                   20–26 |
| Slab, steel, 64 cells (default)       |  2560 |        1 |     57.5–68.6 |                   22–27 |
| Slab, steel, 96 cells                 |  5760 |        1 |       141–199 |                   24–34 |
| Block in air, convection edges, 64    |  2560 |        1 |     61.2–67.7 |                   24–26 |
| Wood plate with glass painted in, 64  |  2560 |        3 |       266–273 |                   35–36 |
| Wood plate with copper painted in, 64 |  2560 |      521 | 26 500–39 000 |                   20–29 |

So about **20–35 ns per cell per substep**: one 64-cell step costs about 60 µs with one
substep. The substep count is the cost to watch: it is set by the most conductive material in
the plate. Copper painted into wood forces 521 substeps, so a step takes 26–39 ms, which is
longer than a 60 Hz frame. `observe` costs about 49 µs at 64 cells (it sums over the grid),
and `snapshot` about 11 µs.

**Thermal Network.** About **0.5–1.1 µs per step**: 0.5–0.6 for the pair, 0.6–1.0 for the
chain and 0.8–1.1 for the triangle. `observe` costs about 0.23 µs and `snapshot` about
0.15 µs.

These go into each manifest's `cost` (step 1) as orders of magnitude: per cell per substep for
Heat Grid, per step for Thermal Network.
