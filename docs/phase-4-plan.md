# Phase 4 plan: hosts beyond the browser

**Status: accepted (2026-12-17); done (2027-01-01): every step is done, and the gate
[passed](spikes/phase4.md), with every item met. The owner passed it by merging pull request 112.**
JRJune accepted P4-D2 to P4-D6 and P4-D8 on 2026-12-17,
so every decision in section 2 is now decided. Before that, the status was: proposed; the owner's
four questions answered (2026-12-15). JRJune concurred with all four recommendations in section 7 on
pull request 50, so P4-D1, P4-D7, P4-D9 and P4-D10 are decided. The other decisions are the plan's
proposal, accepted or changed with it. Phase 3's gate passed on 2026-12-28
([write-up](spikes/phase3.md)), and step 1, exact maths, which waited for it (P4-D10), was built
then. Step 7b, tools for new engines, was added at the owner's request (2026-12-15), to close the
gaps the [engine authoring guide](engine-authoring.md) found before phase 5. JRJune chose who
reviews physics outside the owner's field, so P4-D11 is decided; P4-D12 is the plan's proposal,
built in step 7b, which JRJune asked to start (2026-12-15): merging it accepts P4-D12. Step 0 is
done, and JRJune chose the fdlibm port for P4-D1 (2026-12-15). Step 7b is done (2026-12-15). Step 2,
restorable state, and step 4, batch sweeps, are done (2026-12-17), and so are step 3, run records,
and step 5, the protocol and the `simengr` CLI (2026-12-17). Step 6, the gallery, is done
(2026-12-17); its strict comparison of Chromium with Node came with step 1 (2026-12-28).

**Goal.** Let programs other than a web page run the engines, and prove that they get the same
numbers. A run becomes a **run record**: engine and version, seed, params, and a log of every
change, in steps. A host can save an engine's full state and restore it later. Batch sweeps run
an engine over a grid of params and seeds and return a table with standard errors. A command
line tool speaks a JSON protocol over stdio, so a program in any language can drive an engine.
The gallery's live demo writes run records, and a first program outside TypeScript replays one.

**Gate** (from the [roadmap](concept.md#migration-plan-from-thermo-explore) and
[ADR 0015](adr/0015-kernel-1-0-criteria.md), criterion 2). An outside program replays a gallery
run bit for bit. In practice:

- A run recorded in the gallery's live demo, in Chromium, is replayed by a program written in
  Python (P4-D7), through the protocol, with Node behind it. Every observable at every
  checkpoint in the record matches to the last bit, for every engine, at every preset.
- Run records with restorable state exist, and the conformance suite checks that saving and
  restoring a run, at any step, changes nothing.
- As in phases 1 to 3, thermo-explore must keep working: it moves to the new versions, and its
  `pnpm verify` and end-to-end tests pass. If P4-D1 changes the engines' numbers, its golden
  comparisons are re-recorded in a minor release, with the claims re-verified (P4-D9).

**Why now.** Every engine is on contract v2 and published, and `@simengr/runtime` already holds
the driver, `runUntil`, the Web Worker host and the `Estimator`. What is missing is what a
program outside the browser needs: a record of a run that it can replay, a way to save and
restore state, batch runs, and a way in that does not require TypeScript. This is also the
first phase whose gate needs a run to cross JavaScript engines, so it is where the owner
decides whether the kernel makes `exp`, `log` and their kin exact (phase 3 plan, step 7).

Baseline: this repository at `9d6c54d`, with `@simengr/kernel` 0.3.0, `@simengr/verify` 0.3.0,
`@simengr/equations` 0.1.1, `@simengr/runtime` 0.1.0, Heat Grid and Thermal Network 0.1.2, and
the four phase 3 engines 0.1.1; thermo-explore at `a75a559`.

---

## 1. What gets built

| Piece                               | Where                                     | What it does                                                                                                                                                                                |
| ----------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exact maths (if P4-D1 is yes)       | `@simengr/kernel` 0.4.0, `numerics/exact` | `exp`, `expm1`, `log`, `log1p`, `pow`, `sin`, `cos` and `hypot` from `+`, `−`, `×`, `÷` and `sqrt` only, so every JavaScript engine gives the same bits. Every engine and the RNG use them. |
| Restorable state                    | `@simengr/kernel` 0.4.0, contract v2      | Two optional engine members, `save` and `restore` (P4-D3). The driver saves the RNG with it.                                                                                                |
| Save/restore conformance check      | `@simengr/verify` 0.4.0                   | Run, save, restore into a fresh state, run on: the same bits as running straight through.                                                                                                   |
| Run records                         | `@simengr/runtime` 0.2.0                  | The `RunRecord` format (P4-D2), `record()` on a driver and `replay()`, with checkpoints holding observables.                                                                                |
| Batch sweeps                        | `@simengr/runtime` 0.2.0                  | `sweep(engine, { grid, seeds, until })`: a table of averages with standard errors, from the `Estimator`, as JSON or CSV (P4-D6).                                                            |
| The protocol and the `simengr` CLI  | `@simengr/protocol` 0.1.0, new, Node only | `simengr serve` (newline-delimited JSON over stdio), `simengr replay <record>`, `simengr sweep <spec>`, `simengr list` (P4-D4, P4-D5).                                                      |
| Gallery run records                 | `apps/gallery`                            | The demo's URL holds its run record; "Download run record"; "Replay"; "Use it" snippets for batch and protocol use.                                                                         |
| The first outside program           | `clients/python/` (P4-D7)                 | A small Python client for the protocol, and a script that replays a run record and compares every checkpoint.                                                                               |
| Cross-engine determinism in CI      | `apps/gallery/e2e`                        | The browser test compares Chromium with Node bit for bit and fails on any difference (it only reports them now) (P4-D8).                                                                    |
| Tools for new engines (step 7b)     | `tools/`, `tools/templates/engine/`       | `pnpm golden:record`, `pnpm cost:engine`, `pnpm seed-sweep:engine` and `pnpm new-engine` for an engine with no thermo-explore baseline (P4-D12).                                            |
| Reviewers outside the owner's field | ADR 0019, amended                         | A named outside specialist where one is available, and always an independent-routes claim against an established reference implementation over named cases, in CI (P4-D11).                 |

### Package dependencies after phase 4

```text
@simengr/kernel  ←  @simengr/equations
       ↑         ←  @simengr/verify   (dev dependency of engines and runtime)
       ↑         ←  @simengr/runtime  ←  @simengr/protocol (Node only, bin: simengr)
       ↑                                        ↑
   engines (kernel, equations)  ←───────────────┘ (loaded by id, P4-D5)
```

`@simengr/protocol` is the first package that uses Node built-ins (stdio, `worker_threads` for
parallel sweeps) outside a test entry point, so AGENTS.md's "no runtime dependencies" rule
gets an exception for it, recorded in an ADR, as verify's Node-only entry points were in
ADR 0013.

---

## 2. Decisions to record as ADRs

| #      | Decision                                 | Recommendation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Input       |
| ------ | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| P4-D1  | Exact maths in the kernel                | **Yes, with a port of fdlibm** (JRJune, 2026-12-15, after [step 0](spikes/phase4-baseline/README.md) confirmed the cost). The engines barely call these functions while stepping: at most one `Math.pow` per step, and a `Math.log` about once in 100 steps, against 0.07 to 274 µs per step ([measured](spikes/phase4-maths-calls.md)). The calls are in `init` (starting speeds, ln Ω tables) and `observe` (entropies, unit conversions). So exact versions should cost little, and without them the gate cannot pass for Particle Lab, Piston Lab, Quanta Exchange or Thermal Network, which phase 3 found differing between Chromium and Node. Step 0 measures each function's cost and checks its accuracy (at most 1 ulp from the correctly rounded result). The engines' numbers change in the last bits, so P4-D9 applies. | **decided** |
| P4-D2  | The run record                           | JSON, `"format": "simengr-run/1"`: engine id and version, contract, seed, starting params, and a list of events, each at a step count: `params`, `inputs`, `action` (with args), `reset` (with seed). Time is counted in steps, not seconds, so a replay never depends on how a host split `advance(seconds)`. Checkpoints store the observables themselves, not hashes: JSON prints a double so that it reads back exactly in JavaScript and Python, and a reader can see what differs. A record may carry a saved state to start from (P4-D3). A JSON Schema file ships with the runtime.                                                                                                                                                                                                                                         | **decided** |
| P4-D3  | Restorable state                         | Two optional members on contract v2: `save(state, params): Float64Array` and `restore(data, params): S`, written by each engine for its own state, with the RNG's state saved by the driver beside it. A generic copy of the state object was considered: it cannot tell a cache from state, and the layout would then be every engine's private business. The conformance suite checks the round trip at random steps inside the envelope. Optional members, so a kernel minor (0.4.0) and no engine breaks.                                                                                                                                                                                                                                                                                                                       | **decided** |
| P4-D4  | The protocol                             | Newline-delimited JSON over stdio, one request and one reply per line, with an `id` to match them: `hello` (versions), `list` (manifests), `open` (engine, params, seed), `setParams`, `setInputs`, `action`, `step` (n steps), `advance` (seconds), `observe`, `snapshot` (base64 in phase 4), `save`, `restore`, `record`, `replay`, `close`. `"protocol": 1` in `hello`. WebSocket and binary frames wait: Node has no WebSocket server without a dependency, and base64 snapshots are enough to prove the route. A written specification, `docs/protocol.md`, is the contract for other languages.                                                                                                                                                                                                                              | **decided** |
| P4-D5  | Where the CLI finds engines              | `@simengr/protocol` depends on the six published engines and loads them by id. A host that needs an engine not in that list installs it and passes `--engine <package>`. The engines themselves stay unaware of the protocol.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | **decided** |
| P4-D6  | Batch sweeps                             | `sweep` in `@simengr/runtime`, synchronous and pure: a grid of params, a list of seeds, a stopping rule (`steps`, a time, or `runUntil`), a warm-up to discard, and the observables to average. Each row holds the params, the seed, each average and its `.se`. JSON and CSV export; Parquet waits (it needs a dependency). `simengr sweep` runs rows in parallel with `worker_threads`; the rows do not depend on how many workers ran them.                                                                                                                                                                                                                                                                                                                                                                                      | **decided** |
| P4-D7  | The first outside program                | A Python client in this repository, `clients/python/`, using only the standard library, and a script that replays a run record through `simengr serve` and compares every checkpoint. CI runs it. Not published to PyPI in phase 4: the gate needs a program, not a package. If the owner has a real outside program in mind (a notebook, a game), it can be the gate's program instead, or as well.                                                                                                                                                                                                                                                                                                                                                                                                                                | **decided** |
| P4-D8  | Determinism across JavaScript engines    | With P4-D1, the browser test fails on any difference between Chromium and Node, and the concept's determinism check drops "within one JavaScript engine and version". Firefox and WebKit are reported but not required, since CI installs only Chromium. Without P4-D1, the gate is narrowed to the engines that match.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | **decided** |
| P4-D9  | Releasing changed numbers                | If P4-D1 changes numbers, every engine gets a minor release (0.2.0 for the four phase 3 engines, 0.2.0 for Heat Grid and Thermal Network) with new golden traces, its changelog naming the claims re-verified. Every claim re-runs at its fixed seed and in a 200-seed sweep. A change in the last bits is not a change in physics, so the recommendation is a light physics review: JRJune confirms the sweep and the claims' measured values, rather than a full review per engine (ADR 0019 asks for a review of the affected claims).                                                                                                                                                                                                                                                                                           | **decided** |
| P4-D10 | Starting before phase 3's gate closes    | Steps that change no engine number may start now: the run record, the protocol, sweeps, the Python client and the gallery work. Restorable state adds members to the engines without changing a number (golden traces prove it), so it may start too. Exact maths (step 1) changes numbers, so it waits until the 14 nights have passed, so that the nights test the code the gate is about.                                                                                                                                                                                                                                                                                                                                                                                                                                        | **decided** |
| P4-D11 | Physics review outside the owner's field | An engine whose physics is outside the owner's field is reviewed by a named outside specialist with the right expertise where one is available, chosen by the owner, who still accepts the outcome. Whether or not a specialist reviews it, the engine carries an independent-routes claim that compares it with an established reference implementation over named cases, at a tolerance the claim states, in CI (for EPANET: OWA-EPANET through its WebAssembly build, over named networks). The model card records the reviewer's name, expertise and date. Option C of three (section 7). Amends ADR 0019. For mechanical engines, the reference is PyChrono, as traces recorded and checked in (owner, 2026-12-17).                                                                                                            | **decided** |
| P4-D12 | Tools and golden traces for new engines  | A new engine keeps its golden cases in `src/cases.ts`, which its `contract.test.ts` and the recorder both read and the build leaves out, and records its traces from itself, with `source` naming this repository's commit, once its claims pass and before the physics review. Tools for golden traces, cost and seed sweeps run any engine in this repository, under new names so the commands phases 2 and 3 recorded keep working, and `pnpm new-engine` scaffolds a package from a template that CI keeps working. The six engines keep their thermo-explore baselines. Amends ADR 0017.                                                                                                                                                                                                                                       | **decided** |

---

## 3. Work breakdown

One step, or part of one, per pull request, as before.

### Step 0: baseline and the exact-maths spike

- Record the baseline: the golden traces of all six engines at their current versions (already
  in each package's `golden/`), thermo-explore's test count and page sizes at `a75a559`, and
  the phase 3 browser test's list of first differing frames per engine and preset.
- Count the calls ([done](spikes/phase4-maths-calls.md)), and find what the exponent operator
  does: whether `x ** 2` ever differs from `x * x` in Node or Chromium.
- Write candidate exact functions (ports of fdlibm, which uses only IEEE operations, or of
  CORE-MATH, which is correctly rounded) in a spike branch. For each: accuracy against a
  high-precision reference over at least 10⁶ inputs per function, the same bits in Node and
  Chromium, and the time per call against `Math`.
- Measure each engine's `init`, `observe` and `step` with them, at every preset, and the
  gallery's frame rate.
- Write it up in `docs/spikes/phase4-baseline/`. The owner decides P4-D1 from it.

**Done (2026-12-15). JRJune chose candidate A, the fdlibm port, for P4-D1.**
[`docs/spikes/phase4-baseline/`](spikes/phase4-baseline/README.md) has the baseline and the
spike. Two candidates, a port of fdlibm (A) and correctly rounded functions in CORE-MATH's style
(B), each gave the same bits in Node, Chromium, Firefox and WebKit for every engine, with no
measurable change in the cost of a step. A changes 3 of the 189 golden traces, all in Particle
Lab; B changes 110, in five engines. `x ** 2` always equals `x * x`, but
other whole powers do not match multiplying out, so step 1's lint rule should forbid `**` with
any exponent but 2. Heat Grid, which phase 3 found matching Node at its presets, does not match
at random params.

### Step 1: exact maths (kernel 0.4.0, every engine a minor) — P4-D1, the fdlibm port

- `@simengr/kernel/numerics/exact`, with its tests, and the RNG's `normal` and `exponential`
  on it. A lint rule forbids the approximated `Math` functions and `**` with a non-constant
  exponent in `packages/*/src` and `engines/*/src`.
- Every engine and `@simengr/equations` switches. New golden traces, every claim re-run at its
  fixed seed and in a 200-seed sweep, measured values compared with the old ones and recorded
  in the plan.
- The physics re-check of P4-D9. Waits for phase 3's gate (P4-D10).

**Done (2026-12-28).** JRJune confirmed the light physics re-check (P4-D9) that day. The accuracy,
the traces, every claim's measured value and the sweep are in the
[write-up](spikes/phase4-exact-maths.md). In short:

- **The functions.** `exact` in the kernel's numerics (`import { exact } from '@simengr/kernel'`)
  has 19: `exp`, `expm1`, `log`, `log1p`, `log10`, `pow`, `sin`, `cos`, `tan`, `acos`, `atan`,
  `atan2`, `sinh`, `cosh`, `tanh`, `asinh`, `atanh`, `cbrt` and `hypot`, more than step 0 had
  because `@simengr/equations` uses them. Those of step 0 stay within 1 ulp of the correctly
  rounded result; `log10`, `atan2` and the hyperbolic functions within 2.1.
- **Everyone uses them.** The kernel (its generator included), `@simengr/equations`, verify and the
  engines switched; Beam and Driveline call no such function. The lint rule also forbids `**` with
  any exponent but 2. Two exemptions: tests, whose `Math` is an independent check, and Pipe
  Network's `friction-cases.ts`, a test-only list of cases whose SHA-256 the recorded EPANET
  reference holds.
- **Golden traces.** 12 changed, all in the last digits: Particle Lab 3 of 42, Vibration Lab 3 of
  21, Pipe Network 6 of 27. The other seven engines' traces are unchanged. An engine moved from
  thermo-explore can now be recorded again (amendment to
  [ADR 0017](adr/0017-claims-and-golden-traces.md)).
- **Claims at their fixed seeds.** All pass, with no tolerance, seed or statement changed. Of 302
  measured values, 284 are the same to the last bit; the other 18 stay within their tolerances.
- **The 200-seed sweep** passes: 2 failures in 115,800 test runs, one each of Piston Lab's
  `free-expansion` and `insulated-first-law`, both within their designed rate of 1 in 1,000. The
  code before this step fails at the same two seeds with the same numbers.
- **Strict across runtimes** (P4-D8). The browser test fails on any difference between Chromium and
  Node, for every preset and for 20 runs with random params per engine; Node replays every record
  made in the browser, and CI's Python replay no longer passes `--lenient`.
- **Stepping still allocates nothing.** `exp`, `expm1`, `log`, `log1p`, `pow`, `sin`, `cos` and
  `tan` are written so that V8 boxes no number, and a test in verify checks it.
- Changesets wait for step 8, whose changelogs name the claims re-verified.

### Step 2: restorable state (kernel 0.4.0, verify 0.4.0, every engine a patch)

- `save` and `restore` in contract v2 and `checkManifest`; the driver's `save()` and
  `restore()`, which add the RNG's state; the conformance check of P4-D3.
- Each engine implements them, with no change to its numbers (golden traces unchanged).

**Done (2026-12-17).** What was built:

- **Kernel.** `save?(state, params): Float64Array` and `restore?(data, params): S` on
  `EngineV2`; `checkManifest` requires both or neither. `packState` and `StateReader` write and
  read a state as a layout number followed by fields in an order only the engine knows, and
  `StateReader` throws on another layout, a short state or numbers left over. `expectSize`
  refuses a state saved under other params. `rng.state()` now carries the held normal deviate
  of `normal()` as a fifth entry, and `rngFromState` reads it back: without it, a run saved
  between the two draws of a pair would continue with a different number.
- **Verify.** `checkSaveRestore`, in the suite as "save and restore: a restored run continues
  bit for bit (P4-D3)". It saves each case at a random step, and 20 random runs inside the
  envelope with random inputs at the start, other inputs at a random step and one param changed
  in place at another. The restored run must give the same observables at every later
  checkpoint, and the same snapshot at the end, bit for bit. It also checks that saving changes
  nothing, that the restored state shares no memory with the data, and that saving it again
  gives the same numbers.
- **Runtime.** `EngineDriver.save()` returns a `SavedRun`: engine id and version, seed,
  params, inputs, the generator's state and the engine's numbers. `restore(saved)` refuses
  another engine or version, and starts a new epoch and a fresh measurement interval. `SimHost`
  and the worker protocol gain `save` and `restore` with the run records of step 3.
- **Engines.** All six save every field `step`, `observe` and `snapshot` read, including the
  wall hits a snapshot has not handed over yet, and recompute only what follows from those and
  the params: Heat Grid's capacities and conductances, Particle Lab's and Piston Lab's cell
  lists, Quanta Exchange's equilibrium distribution, Monte Carlo's acceptance table. Monte Carlo
  saves its running energy rather than recounting it, since a recount can differ in its last
  bits. Every golden trace still passes, so no number changed and no physics review is needed.
  The template engine of `pnpm new-engine` has them too.
- Changesets wait for step 8, as for the rest of phase 4. The runtime's peer dependency on the
  kernel should then rise to 0.4.0: with an older kernel, `rng.state()` leaves out the held
  normal deviate, and a restored run that draws normals can differ.

### Step 3: run records (runtime 0.2.0)

- The `RunRecord` type and JSON Schema, `driver.record()`, `replay(engine, record)`, and
  checkpoints every _n_ steps. `SimHost` records the steps at which each change arrived, so a
  run in the worker records the same as one on the main thread.
- Tests: record and replay every preset of every engine, with changes and actions mid-run, in
  Node and `worker_threads`.

**Done (2026-12-17).** What was built, in `@simengr/runtime`:

- **The format** (`src/run-record.ts`, `schema/run-record.schema.json`). As P4-D2, plus two
  fields: `every`, the steps between checkpoints, and `steps`, the length of the run. Changes
  are logged as the values that changed (params and inputs after clamping; the first `inputs`
  event of a run holds every input). A checkpoint at a step holds the observables after every
  event at that step, so the driver takes it just before the next step, and `record()` adds
  one at the last step. JSON has no −0, NaN or infinities, so every number in a record is a
  JSON number or one of the strings `"-0"`, `"NaN"`, `"Infinity"` and `"-Infinity"`; −0 is
  kept apart from 0, since a saved state holding it must restore bit for bit. `checkRunRecord`
  applies the schema's rules and the order of events and checkpoints, which a schema cannot
  state; a test checks the two agree on records they refuse.
- **The driver.** `startRecording({ every })`, `record()` (the run so far; recording carries
  on) and `stopRecording()`. A driver still in the state `init` made records its seed and
  params; one already under way records a saved state to start from (P4-D3). A restore while
  recording is refused, since the format has no event for it. Recording changes no number
  of the run (tested), and the stepping loop without a recording is unchanged.
- **`replay(engine, record)`** refuses a record of another engine or version, runs it again
  on a fresh driver and compares every checkpoint as doubles (−0 differs from 0, NaN matches
  NaN). It returns whether all matched, how many were compared, the first difference (step,
  observable, both values) and its own record.
- **`SimHost`** gains `startRecording`, `record()`, `stopRecording`, `save()` and `restore()`,
  with matching worker messages. The recording lives with the driver, in the worker or on the
  main thread, so changes are logged at the step where the driver took them. If a worker
  fails, the host records on from the main thread's fresh driver.
- **Tests.** With the walkers fixture: events and checkpoints, a replay through JSON, a run
  split into uneven `advance` calls recording the same as whole ticks, the first difference
  reported, and SimHost in an in-process worker recording the same as on the main thread.
  With the six engines (`src/run-record.engines.test.ts`, 32 presets): each preset runs with
  an input, a param and every action changed mid-run, then a reset; the record from a
  `worker_threads` worker equals the main thread's, and replays bit for bit through JSON. It
  passed at the fixed seeds and at three random bases (about 5 s on a 2.30 GHz Xeon cloud VM).
  The runtime now takes the six engines and verify as dev dependencies; nightly runs test the
  engines only, so they are unaffected.
- No engine's numbers change, and no golden trace moved. The browser's Web Worker and main
  thread are step 6's (the gate's item for them stays open). Changesets wait for step 8.

### Step 4: batch sweeps (runtime 0.2.0)

- `sweep` and its JSON and CSV export (P4-D6), with tests that rebuild a few claims' numbers
  from a sweep, such as Monte Carlo's magnetisation curve against Onsager.

**Done (2026-12-17).** What was built, in `packages/runtime/src/sweep.ts`:

- **`sweep(engine, spec)`** runs every point of the grid's cartesian product (the first key
  varying slowest) with every seed, each from a fresh driver, and returns a table,
  `"format": "simengr-sweep/1"`, with the engine's id and version, the swept params and one row
  per run. A row holds every param as it ran (defaults filled in, clamped), the seed, the steps
  run, whether the stopping rule was met, the averages with their `.se`, and the observables
  at the end of the run (`final`).
- **The spec.** `grid`, fixed `params`, `seeds`, `until` (`{ steps }`, `{ time }` in the
  engine's time unit, or `{ predicate, maxSteps }` as `runUntil` takes), a `warmup` left out of
  the averages, the `observables` to report, `sampleEvery` (steps between samples) and
  `blocks`. Averages come from the runtime's `Averages`, so a sweep's numbers are the ones a
  driver and `Averages` give over the same frames, and `.se` appears for the observables the
  manifest declares `se: true` (P3-D3), as in the gallery. Cumulative observables are not
  averaged; they appear in `final`.
- **Rows are independent.** `sweepPoints` lists the runs and `sweepRow` runs one; a row
  depends only on the spec and its point, never on the other rows or their order (tested).
  That is what step 5's `simengr sweep` needs to split rows between `worker_threads`.
- **Export.** `sweepToJSON` (NaN and infinities become null, since JSON has neither) and
  `sweepToCSV` (every param, `seed`, `steps`, `reached`, the averages and their `.se`, then
  `final.<key>`; NaN prints as `NaN`). Numbers print in the shortest form that reads back to the
  same double, and a test reads them back.
- **Claims rebuilt from a table** (`engines/monte-carlo/src/sweep.test.ts`, tests of the
  sweep, not new claims). A sweep of the 32 × 32 Ising lattice over k_BT from 1.5 to 3.5, 600
  sweeps of warm-up and 3,000 measured, each temperature from the ordered state, matches
  Onsager's energy and Yang's magnetisation within the claims' 0.02; over 120 random seeds the
  largest errors were 0.010 in e and 0.008 in ⟨|m|⟩. A 3 × 3 grid of temperature and field for
  the paramagnet matches tanh(h/k_BT) within the claim's 0.01; over 200 random seeds the
  largest error was 0.0063. Both measured on a 2.30 GHz Xeon cloud VM, about 0.6 s a seed for
  the Ising sweep.
- No engine's numbers change: the runtime only drives engines, and no golden trace moved.

### Step 5: `@simengr/protocol` and the `simengr` CLI

- `docs/protocol.md`, the specification; `serve`, `replay`, `sweep` and `list`; tests that
  drive `simengr serve` as a child process. The ADR for its use of Node built-ins.
- Published with provenance like the other packages, starting `"private": true` until step 8.

**Done (2026-12-17).** What was built, in a new package, `packages/protocol`:

- **The specification**, [`docs/protocol.md`](protocol.md): protocol 1, newline-delimited
  JSON over stdio, one reply per request, matched by `id`. Replies are `{ id, ok: true, result }`
  or `{ id, ok: false, error: { code, message } }`, with seven error codes. Numbers follow the
  run record's rule: −0, NaN and the infinities travel as strings, every other number in the
  shortest form that reads back to the same double. Snapshots are float32, little-endian, in
  base64.
- **The operations** of P4-D4, on any number of runs at once, each an `EngineDriver`: `hello`,
  `list`, `open` (engine, preset, params, seed), `setParams`, `setInputs`, `action`, `step`,
  `advance`, `observe`, `snapshot`, `save`, `restore`, `record` (`start`, `take`, `stop`),
  `replay` and `close`, plus `reset`, which P4-D4 did not list but a run record logs.
  `ProtocolServer` takes a line and returns a line, so the server is tested in process too.
- **The command**, `simengr` (`bin`): `serve`; `list` (`--json` for the full descriptions);
  `replay <record>`, which exits 1 at the first difference; and `sweep <spec>` (`--jobs`,
  `--csv`, `--out`), which splits the rows between `worker_threads` workers. A sweep spec is
  the runtime's `SweepSpec` as JSON with the engine's id; a run stops after a number of steps or
  a span of time, since a predicate cannot be written in JSON. In this repository,
  `pnpm simengr <command>` runs it from source.
- **Engines** (P4-D5): the six, as dependencies, by id; `--engine <package or file>` adds every
  engine a module exports, replacing a built-in of the same id.
- **The exception for Node built-ins**, [ADR 0026](adr/0026-protocol-package.md), with three
  dependency-cruiser rules: the protocol depends only on the kernel, the runtime and the
  engines; it may import Node built-ins but no npm package; and nothing imports it. AGENTS.md
  names the exception.
- **Tests** (18): in process, every operation and error code, and a run through the protocol
  matching the runtime's driver bit for bit (params, inputs, an action, `advance`, a reset,
  snapshots), save and restore through JSON, and recording and replaying the first preset of
  every engine. As child processes through tsx: `serve` over stdio with a malformed line in the
  middle, `list`, `--engine` with a fixture engine, `replay` matching and differing, and
  `sweep` giving the runtime's table bit for bit with 1, 3 and 4 workers, as JSON and CSV
  (about 5 s on a 2.30 GHz Xeon cloud VM).
- The package is `"private": true`, version 0.0.0, so step 8's changeset makes it 0.1.0. No
  engine's numbers change, and no golden trace moved.

### Step 6: gallery

- The demo writes its run record into the URL (compressed, in the fragment), downloads it,
  and replays a pasted or linked one. "Use it" gains batch and protocol snippets, generated
  from the manifest like the others.
- The browser test compares Chromium and Node strictly (P4-D8).

**Done (2026-12-17); the strict comparison came with step 1 (2026-12-28).** What was built:

- **The link.** The demo records its run from the last preset or reset, with a checkpoint
  every 1,000 steps, and once the person uses the demo it keeps the run record in the page's
  URL, after `#run=`: the record's JSON, compressed with raw DEFLATE and written in base64url
  (`apps/gallery/src/demo/run-link.ts`; Python reads it with `zlib` and `base64`). The link
  follows the run every 2 s while it plays and 0.3 s after a change. A link stops at 100,000
  characters, about 460 checkpoints for Particle Lab and 1,600 for Monte Carlo (about 200 and
  60 characters a checkpoint, compressed; measured on a 2.30 GHz Xeon cloud VM); a longer run
  is downloaded instead, and the demo says so.
- **Download and replay.** "Download run record" saves the record as JSON. "Replay a run
  record" takes a pasted record, a pasted link or a file, and opening a link replays its
  record. The replay runs where the demo's engine runs, and the page says whether every
  checkpoint matched bit for bit or where the first difference is; the run then carries on
  from the record's last step, recording on, so the link grows from the one opened. A record
  of another engine links to that engine's page; one of another version is refused.
- **In the runtime** (needed for the above, unreleased with the rest of 0.2.0):
  `SimHost.replay(record)`, a `replay` worker message, and `replayRun`, which returns the
  driver that replayed the record so a host can carry on from it.
- **"Use it"** gains a batch sweep (`sweep` and `sweepToCSV`), the same sweep as a
  `sweep.json` for `simengr sweep`, `simengr replay` for a downloaded record, and a
  `simengr serve` session that records a run. All are generated from the manifest: the sweep
  varies the first continuous physical param of the first preset over three values, with three
  seeds. The gallery's tests type-check and run the batch snippet, run `simengr sweep` on the
  spec (the same CSV, byte for byte), run the session through `simengr serve` and replay its
  record with `simengr replay`. The gallery runs the CLI from source as a child process; it
  still imports nothing from `@simengr/protocol` (ADR 0026).
- **Browser tests** (`apps/gallery/e2e/run-records.spec.ts`, Chromium): every preset of every
  engine, recorded with an action and a param change mid-run, gives the same record in a Web
  Worker and on the main thread, and each replays bit for bit on the other; each demo's link
  replays its run, the pasted record does too, and a record of another engine leads to its
  page.
- **Not strict across runtimes until step 1** (P4-D8). As built, replaying the browser's records in
  Node was reported, not required. At the tests' fixed seeds, Monte Carlo replays bit for bit in
  Node; the others first differ at these steps (checkpoints every 50 steps): Heat Grid, "slab", step
  600 (the last checkpoint); Thermal Network, "thermometer", step 550; Quanta Exchange, "reservoir"
  from step 300 and its other four presets from step 0; Particle Lab, "maxwell-boltzmann" from step
  200, "atmosphere" from step 250 and its other four presets from step 0; Piston Lab,
  "conducting-partition" and "mixing" from step 300. Every other preset replayed bit for bit. Since
  step 1 every preset does, and a difference fails the test.
- No engine's numbers change, and no golden trace moved. Changesets wait for step 8.

### Step 7: the outside program

- `clients/python/`: the protocol client and `replay.py`. A CI job records a run of every
  preset in Chromium through the built gallery, then replays each in Python through
  `simengr serve`, and fails on any difference.

**Done (2026-12-17); failing on every difference came with step 1 (2026-12-28).** What was
built:

- **The client**, [`clients/python/`](../clients/python/README.md): Python 3.9 or later,
  standard library only, not on PyPI. `Client` starts `simengr serve` (`SIMENGR_SERVE`, else
  the CLI from source in this repository, else `simengr` on the PATH) and has a method for every
  operation of [protocol 1](protocol.md). It writes −0, NaN and the infinities as the protocol's
  strings and raises `ProtocolError` with the error's code. `decode_number` reads the strings
  back, and `same_double` compares two doubles bit for bit (−0 differs from 0; NaN matches NaN).
- **`replay.py`** takes a run record's JSON, a gallery link (`…#run=…`, read with `zlib` and
  `base64`), a file holding one, or a folder of them. It replays each in Python, request by
  request: `open` with the record's engine, seed and params (or `restore` of its saved start),
  each logged change at its step, and `observe` at every checkpoint, compared with the record.
  It does not use the server's `replay`, so the comparison is the outside program's own. Exit
  code 0 if all matched, 1 on a difference, 2 if a record could not be read; `--lenient`
  engines' differences are reported without failing.
- **Tests** (`pnpm test:python`, 14, against `simengr serve` from source, about 1 s on a
  2.30 GHz Xeon cloud VM): the number encoding, link decoding, `testSeed`'s derivation, and every
  preset of every engine (31) recorded through the protocol with an input, a param and an action
  changed mid-run and a reset, then replayed in Python bit for bit; a record that starts from a
  saved state; a one-bit change to a checkpoint reported at its step and observable, as the
  server's `replay` reports it; and refusals. They pass at the fixed seeds and with
  `SIMENGR_SEEDS=random`.
  CI runs them; `pnpm verify` does not, since Python may not be installed where it runs
  (JRJune, 2026-12-17).
- **CI** (the `check` job): the browser tests record every preset of every engine in a Chromium
  Web Worker through the built gallery's worker module, with an action and a param change
  mid-run, and each engine's live demo link after about 3 s of play
  (`apps/gallery/e2e/python-records.spec.ts`, when `SIMENGR_RECORDS_DIR` is set; it shares its
  helpers with `run-records.spec.ts` through `e2e/in-page.ts`). Then `replay.py` replays all 37 (31 presets and 6 links).
- **Not strict across runtimes until step 1** (P4-D8). Python agreed with step 6's report: Monte
  Carlo's records all replay bit for bit, and so do 15 of the other engines' 32 records; the rest
  first differ in the last bits, at the same steps as step 6 found (Heat Grid "slab" at step 600,
  Thermal Network "thermometer" at 550, Piston Lab "conducting-partition" and "mixing" at 300,
  Quanta Exchange and Particle Lab as listed there, and the two engines' demo links from step 0). So
  CI passes `--lenient` for Heat Grid, Particle Lab, Piston Lab, Quanta Exchange and Thermal
  Network, and fails on any difference for Monte Carlo and on any record that cannot be read or
  replayed. Step 1 removed `--lenient`: every record of every engine now matches.
- No engine's numbers change, and no golden trace moved. Changesets wait for step 8.

### Step 7b: tools for new engines (P4-D11, P4-D12)

Closes the gaps listed in section 14 of the [engine authoring guide](engine-authoring.md), so
EPANET tests the guide in phase 5 rather than the missing tools. Changes no engine number: the
tools only read engines, and the six engines' golden traces are untouched. May start now
(P4-D10).

- **`pnpm golden:record <engine>` and `--check`.** Runs the engine from this repository through
  verify's `recordGolden`, over the cases in its `src/cases.ts`, at seeds 1, 2 and 3, and
  writes `golden/<id>.json` with `source` set to `jarojune/simulation-engine-repository@<commit>`.
  `--check` compares, as `pnpm golden` does. A test runs it over the template engine.
- **`pnpm cost:engine <engine>`.** The timing loop of `tools/phase3-cost.ts` (warm up, batches
  of at least 200 ms, the median of 7), for any engine: `step`, `observe` and `snapshot` at
  every preset. The unit of work comes from a dev-only `src/cost.ts` in the engine (for
  example, cells × substeps), so the contract does not change. Prints a `cost` block for the
  manifest, with the machine and date.
- **`pnpm seed-sweep:engine <engine> --runs 200`.** Runs the engine's tests at base seeds
  **drawn at random** from the 32-bit range, as phase 3's gate sweep did, and records the bases
  in its output; `--bases <list>` repeats a run. It reuses the nightly run and collection, in
  `tools/nightly.ts` and the tested logic in verify, and checks each statistical claim's
  failures against its designed rate. Bases used while tuning a test are not reused for the
  check before review: sweeping the seeds a test was tuned against proves little
  ([`docs/spikes/phase3.md`](spikes/phase3.md), the 200-seed sweep).
- **The existing commands keep their names.** `pnpm cost`, `pnpm cost:phase3` and
  `pnpm seed-sweep` stay as they are, since the phase 2 and 3 spike READMEs record them with a
  thermo-explore checkout as the argument.
- **`pnpm new-engine <id> --title "…"`.** Writes `engines/<id>/` from `tools/templates/engine/`:
  `package.json` (private), the tsconfigs, `vitest.config.ts`, `src/<id>.ts`, `src/manifest.ts`,
  `src/cases.ts`, `src/cost.ts`, `src/contract.test.ts`, a claims test, `MODEL.md` with every
  section and the review pending, `README.md` and `LICENSE`. The template engine is a damped
  harmonic oscillator: an exact solution to claim against, an energy ledger, a convergence
  order and two presets. A CI job generates a throwaway engine from it, runs its tests, records
  and checks its golden traces, times it and sweeps it, so the template cannot drift from the
  contract or the tools.
- **ADR amendments,** as dated sections: ADR 0017 for P4-D12 and ADR 0019 for P4-D11.
- **The guide.** Sections 8, 12 and 14 of `docs/engine-authoring.md` updated to the tools and
  the reviewer rule, and the guide's status moved from draft once a generated engine has gone
  through every step but the release.

**Done (2026-12-15).** What was built, and where it departs from the list above:

- **The template engine** is a damped harmonic oscillator integrated with the implicit midpoint
  rule. Over one step the rule changes the energy by exactly the energy the drag dissipates,
  so its ledger closes to rounding at any timestep. It has three claims (exact solution,
  second order, energy ledger), one input that mirrors a param, a snapshot, and three presets
  rather than two. Its ledger's residual grows with the number of steps, by up to 4 × 2⁻⁵³ of
  the starting energy a step (2.4 × 2⁻⁵³ measured over 2,400 random runs), because the update's
  coefficients are rounded the same way every step. Its ledger bound, 10⁻⁹ of the starting
  energy, therefore holds for runs of up to 10⁶ steps, and the ledger's `note` says so.
- **`pnpm cost:engine`** restarts each preset's run every 10,000 steps, untimed. Without that,
  a damped run decays into subnormal numbers inside a timing batch, and a step of the template
  took 350 ns rather than 10 ns. Without a `src/cost.ts`, the unit of work is a step, so the
  tool also runs the six engines: Heat Grid took 31–41 µs a step at its presets on a 2.30 GHz
  Xeon cloud VM.
- **`pnpm golden:record`** refuses to record while the engine's folder has uncommitted changes
  outside `golden/`, so `source` names a commit that holds the code. The CI job commits its
  throwaway engine locally for that reason. It refuses an engine with no `src/cases.ts`, which
  is how the six engines keep their thermo-explore baselines.
- **`pnpm seed-sweep:engine`** runs each base exactly as a nightly run does (`engineTestRun`,
  now exported by `tools/nightly.ts`), two bases at a time by default (`--jobs`), and judges
  the runs with verify's `summariseNight` and `tally`. It exits 1 if a claim fails more often
  than designed, a test that declares no rate fails, or a base leaves no report. A sweep of the
  template engine takes about 1 s a base.
- **The CI job `new-engine`** generates `throwaway-oscillator`, then runs lint, formatting,
  types, layering, the bibliography check, its tests and build (checking that `cases.ts` and
  `cost.ts` stay out of `dist/`), records and checks its golden traces, reruns its tests
  against them, times it and sweeps it over 200 random bases.
- **The guide's status stays draft**: no generated engine has yet gone through the physics
  review and the gallery.

### Step 8: release

- Changesets for every package that changed, the protocol made public, the release PR merged
  by the owner, and the packages checked from npm as in phase 3.

**Done (2027-01-01).** Prepared on 2026-12-28 and published when JRJune merged pull request 107. The
[release checks](spikes/phase4-release.md) list every version, what was tested and the trial of
the packed tarballs in thermo-explore.

- **Phase 5's three engines go with it.** JRJune chose (2026-12-28) to publish Vibration Lab, Pipe
  Network and Driveline at 0.1.0 in the same release, rather than after it (P5-D3).
- **Beam goes too.** Its review was still pending then. It was approved with notes on 2026-12-29,
  and JRJune chose the same day to add Beam at 0.1.0.
- **Versions.** Changesets for the ten packages already on npm, all minor, run through
  `pnpm version-packages` in this pull request, as in phases 2 and 3: kernel and verify 0.4.0,
  equations and runtime 0.2.0, and the six engines 0.2.0 (P4-D9), each changelog naming the claims
  re-verified. The four new engines and `@simengr/protocol` lose `private` and get a hand-written
  0.1.0 changelog.
- **Ranges.** Every kernel peer range now starts at 0.4.0, and every equations range at 0.2.0, so
  that an installed engine always has the exact maths.
- **The command serves ten engines** (amendment to [ADR 0026](adr/0026-protocol-package.md)).
- **First publication.** Five packages are not on npm yet, so this release needs the short-lived
  `NPM_TOKEN` of [ADR 0001](adr/0001-npm-scope-and-registry.md)'s amendment. Before merging, the
  owner saves it as a repository secret. After the release, the owner sets up trusted publishing
  for the five, deletes the token, and a follow-up pull request stops passing it.

**Checked from npm (2027-01-01).** All 15 packages are published, with provenance from the merge
commit `6e1bf3e`. Installed from npm into an empty project, they hold the same files as a local
build of that commit, and the installed `simengr` replays all 56 browser runs bit for bit
([results](spikes/phase4-release.md#checked-from-npm)).

**Trusted publishing (2027-01-01).** The release workflow no longer passes the token. JRJune set up
trusted publishing for all 15 packages. npm expires such a setting unless a first publish uses it
within two days, and npm names the owner's account, not trusted publishing, as the publisher of
every version so far. So each package gets a patch release with no change to its code: kernel and
verify 0.4.1, equations, runtime and the six engines 0.2.1, and the four new engines and the
protocol 0.1.1.

### Step 9: thermo-explore

- Move to the new versions. Its `pnpm verify` and end-to-end tests pass. If numbers changed
  (step 1), say which of its tests or golden checks moved with them, and why.

**Done (2027-01-01)** in thermo-explore pull request 5 (merge `a49f63b`). Its `pnpm verify` and 94
end-to-end tests pass on the packages from npm. Three Particle Lab golden traces moved in their last
digits, as step 1 found, and no test had to change for it
([details](spikes/phase4.md#thermo-explore)).

### Step 10: gate check and write-up

- The gate checklist below, written up in `docs/spikes/phase4.md`, ADRs for P4-D1 to P4-D10,
  and the amendments for P4-D11 and P4-D12 (step 7b).

**Done (2027-01-01).** The [write-up](spikes/phase4.md) has the evidence for each item. ADRs 0032 to
0035 and amendments to ADRs 0019 and 0021 record the decisions that had no record yet. The owner
says whether the gate passes, by merging the step's pull request.

---

## 4. Gate checklist

- [x] A Python program replays a gallery run of every preset of every engine through
      `simengr serve`, bit for bit at every checkpoint, in CI. (Steps 7 and 1.)
- [x] Every engine implements `save` and `restore`, and the conformance check passes for all
      six (step 2, 2026-12-17).
- [x] Run records replay bit for bit in Node, `worker_threads`, a browser Web Worker and the
      browser main thread. (Node and `worker_threads`: step 3; a Web Worker and the main thread
      in Chromium, each replaying the other's records: step 6. Across them, Chromium to Node:
      step 1.)
- [x] Without P4-D1: the gate's engines are named, and the others' first differing frame is
      recorded. With P4-D1: the browser test passes strictly, and every engine's claims pass at
      their fixed seeds and in a 200-seed sweep at the new numbers. (With P4-D1: step 1.)
- [x] `sweep` reproduces a published claim's numbers from a table.
- [x] thermo-explore's `pnpm verify` and end-to-end tests pass on the new versions.
- [x] Every package is published with provenance, and the gallery's "Use it" shows working
      batch and protocol snippets.
- [x] A throwaway engine generated by `pnpm new-engine` passes its tests, and its golden
      traces, cost and seed sweep come from the new tools, in CI.
- [x] ADRs for P4-D1 to P4-D10 are written, and ADRs 0017 and 0019 carry the amendments for
      P4-D11 and P4-D12.
- [x] The README's status and package table, and the concept's migration table, contract,
      host modes and open decisions, say what phase 4 delivered and decided.

---

## 5. Risks

| Risk                                                                                      | Mitigation                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exact functions are slower than expected, or not exact in some engine                     | Step 0 measures both before anything changes, and the call counts bound the effect on stepping. Exact means made only of IEEE operations, which every engine must round the same way.                      |
| A last-bit change moves a statistical claim past its tolerance at its fixed seed          | The claims are designed to fail 1 run in 1,000 or less, so most should pass; any that does not is a P3-D10 case, with the evidence in the plan and the owner's review. A seed change alone is not allowed. |
| The record format is fixed too early                                                      | `simengr-run/1` is versioned. Additions are allowed; a change in meaning is `simengr-run/2`, and readers keep reading 1.                                                                                   |
| A run in the browser and its replay disagree for a reason other than maths (event timing) | Events are recorded at step counts, not times, and the record is what replays, not the clock. Step 3's tests cover changes arriving between frames in the worker.                                          |
| Saving state misses a field, so a restored run drifts                                     | The conformance check runs on to a later step after the restore and compares every observable and the snapshot, at random steps and presets.                                                               |
| Node-only code in `@simengr/protocol` leaks into packages meant for the browser           | dependency-cruiser forbids any package from importing `@simengr/protocol`, and the protocol from being imported by `runtime`, `kernel` or an engine.                                                       |
| The work overlaps phase 3's nightly runs                                                  | Only exact maths changes numbers, and it waits for the 14th night (P4-D10).                                                                                                                                |

---

## 6. Out of scope

- WebSocket transport, binary snapshot frames and Parquet export (dependencies, later).
- Clients in other languages than Python, and publishing the Python client to PyPI.
- Steps of varying length (ADR 0015, criterion 4), coupling engines (concept E9) and new
  engines such as EPANET (phase 5).
- Kernel 1.0 (ADR 0015 expects it in phase 5).
- Replacing thermo-explore's URL state with run records. thermo-explore may adopt them later.

---

## 7. Questions for the owner

1. **P4-D1, exact maths.** Should the kernel supply exact `exp`, `log`, `pow`, `sin`, `cos`
   and their kin, used by every engine, if step 0 confirms the cost? Recommendation: yes. The
   engines barely call them while stepping, and without them the gate holds for only two of
   the six engines.
2. **P4-D7, the outside program.** Is a small Python replay script in this repository enough
   for the gate, or is there a real outside program to use? Recommendation: the Python
   script, run in CI, with a real program welcome as well.
3. **P4-D9, the review of changed numbers.** If exact maths changes the engines' numbers in the
   last bits, is a light re-check enough (the claims re-run at their fixed seeds and in a
   200-seed sweep, measured values compared, JRJune confirming), or a full physics review per
   engine? Recommendation: the light re-check.
4. **P4-D10, overlap with phase 3.** May the steps that change no engine number start before
   phase 3's gate closes, with exact maths waiting for the 14th night? Recommendation: yes.

The other decisions (P4-D2 to P4-D6, P4-D8) follow from these and are the plan's proposal; the
owner accepts or changes them with the plan.

**Answered (2026-12-15).** JRJune concurred with all four recommendations, on pull request 50:

1. **P4-D1.** The kernel supplies exact `exp`, `log`, `pow`, `sin`, `cos` and their kin, used
   by every engine, if step 0 confirms the cost.
2. **P4-D7.** The gate's outside program is a Python replay script in this repository, run in
   CI; a real outside program is welcome as well.
3. **P4-D9.** If exact maths changes the engines' numbers in the last bits, a light re-check
   suffices: every claim re-run at its fixed seed and in a 200-seed sweep, the measured values
   compared, and JRJune confirming.
4. **P4-D10.** Steps that change no engine number may start before phase 3's gate closes;
   exact maths waits for the 14th night.

**P4-D1, the candidate (2026-12-15).** After step 0, JRJune chose the fdlibm port over correctly
rounded functions. Step 1 still waits for phase 3's gate (P4-D10).

**Added (2026-12-15).** JRJune asked for step 7b, tools for new engines, and chose who reviews
physics outside the owner's field (P4-D11). The three options offered were:

- **A.** The owner reviews every engine, and one outside the owner's field must also agree with
  an established reference implementation, so the comparison does part of a specialist's
  checking.
- **B.** A named outside specialist with the right expertise, chosen by the owner, reviews it;
  the model card records the reviewer's name, expertise and date, and the owner still accepts
  the outcome.
- **C.** Both: an outside specialist where one is available, and agreement with a reference
  implementation always.

JRJune chose **C**. P4-D11 states the agreement as a checkable claim.

**P4-D11, the mechanical reference (2026-12-17).** JRJune chose Project Chrono as the reference
implementation for mechanical engines, through PyChrono traces recorded once and checked in
with their script and Chrono version, and compared in CI (question 2 of the
[Chrono exploration](exploration-chrono.md); amendment to ADR 0019).

**The rest of the plan (2026-12-17).** JRJune accepted P4-D2 to P4-D6 and P4-D8 as written in
section 2: the run record, restorable state, the protocol, where the CLI finds engines, batch
sweeps and determinism across JavaScript engines. P4-D12 was accepted when step 7b merged
(2026-12-15). Every decision of the plan is now decided, and steps 2 to 7 may start (P4-D10).
