# Writing an engine for the repository

- **Status:** draft, begun 2026-12-15, at the end of phase 3. It is written from how the six
  engines were put on contract v2. Building EPANET's steady-state hydraulics by following it
  is the test: wherever that work has to guess, this guide needs another line.
- **For:** agents and people building a new engine, not porting one from thermo-explore.
- **Read first:** [`AGENTS.md`](../AGENTS.md) for the house rules, the admission criteria in
  the [concept](concept.md#admission-criteria-definition-of-done-for-an-engine), and contract
  v2 in [ADR 0011](adr/0011-engine-contract-v2.md), [ADR 0012](adr/0012-snapshot-layouts.md)
  and [ADR 0013](adr/0013-conformance-suite.md).

Two engines are good models. [`engines/heat-grid`](../engines/heat-grid) is the simplest
deterministic one. [`engines/quanta-exchange`](../engines/quanta-exchange) is the simplest
stochastic one, with inputs that mirror params and a snapshot of two arrays. When this guide
and an engine disagree, the engine is what passes CI; say so in the pull request.

Sections marked **Phase 4** describe changes the [phase 4 plan](phase-4-plan.md) will make.
Until they land, follow the text above each mark.

---

## 1. Before any code

### Is it an engine?

An engine has state that it advances in steps. If the thing to build is a formula or a
steady calculation with no state (a head-loss formula, a pump curve, an equation of state),
it is a model in `@simengr/equations` instead, and engines may call it
([ADR 0020](adr/0020-engines-may-use-equations.md)).

### Does it fit the contract as it is?

Check the candidate against contract v2 on paper first. Each of these is a limit of the
contract today, not a style choice:

| The contract has                                                    | So the engine must                                                    |
| ------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Params as `Record<string, number>`, each with a `ParamSpec`         | Take its whole configuration as numbers; scenes are chosen by a param |
| One timestep per set of params (`timestep(params)`)                 | Advance by a fixed dt, using substeps inside `step` if it needs them  |
| Observables as named numbers; arrays only in the `float32` snapshot | Report what hosts compute with as numbers, and draw from the snapshot |
| A fixed set of inputs declared in the manifest                      | Know its inputs without seeing a particular configuration             |
| Ledger tolerances of class `rounding` or `order`                    | Close every ledger to rounding, or to an error that shrinks with dt   |

If the candidate needs something outside this table, stop. A change to the contract needs an
ADR and the owner's decision, and the kernel's 1.0 depends on it
([ADR 0015](adr/0015-kernel-1-0-criteria.md)). The
[EPANET exploration](exploration-epanet.md) is the example of this check written down.

### Agree it with the owner

New engines enter in phase 5, through the admission criteria. Write a short exploration or
proposal (the physics, a first list of claims, what it needs from the contract, its
references) and wait for the owner's answer before building.

---

## 2. The steps, in order

Each step is usually one pull request.

1. **Spike.** Prototype the numerical core outside the package. Measure the cost of a step
   and record it, with the choices it drove, in `docs/spikes/<engine>-spike.md`. Numbers come
   before decisions.
2. **Scaffold the package** (section 3): `pnpm new-engine <id> --title "…"`. It stays
   `"private": true` until its release step.
3. **Write the engine** (section 4) and its **manifest** (section 5).
4. **Conformance** (section 6): `contract.test.ts` passes.
5. **Claims** (section 7), with seeds from `testSeed`.
6. **Golden traces** (section 8), recorded with `pnpm golden:record` at the version that goes
   to review.
7. **Model card** (section 9) and **bibliography** entries (section 10).
8. **Gallery** (section 11): the engine is listed and its page builds.
9. **Physics review** (section 12): a reviewer's guide, then the owner's sign-off.
10. **Release** (section 13): a changeset, the package made public, the first publish.

---

## 3. Scaffold the package

```bash
pnpm new-engine <id> --title "<Title>"
pnpm install   # links the new package into the workspace
pnpm --filter @simengr/<id> test
```

`pnpm new-engine` writes `engines/<id>/` from the template engine in
[`tools/templates/engine/`](../tools/templates/engine): a damped harmonic oscillator under the
new id, which passes its tests as generated. Every later section replaces a part of it with the
new physics. A CI job generates a throwaway engine from the same template and puts it through
every tool, so the template keeps up with the contract.

| File                                                       | What goes in it                                                                             |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `package.json`                                             | Name `@simengr/<id>`, `"private": true`, `"sideEffects": false`, the fields below           |
| `src/<id>.ts`                                              | The engine object and its exports (types, mode numbers, any decoder)                        |
| `src/manifest.ts`                                          | The manifest, as plain data                                                                 |
| `src/cases.ts`                                             | The golden cases (section 8); dev-only, left out of the build                               |
| `src/cost.ts`                                              | The unit of work a step does, for `pnpm cost:engine` (section 5); dev-only                  |
| `src/contract.test.ts`                                     | The conformance suite and the checks that tie the manifest, model card and package together |
| `src/claims.test.ts`                                       | The claims and any other physics tests                                                      |
| `golden/<id>.json`                                         | Golden traces, written only by `pnpm golden:record`                                         |
| `MODEL.md`                                                 | The model card, every section present and the review pending                                |
| `README.md`, `LICENSE`                                     | A short package README; the MIT licence                                                     |
| `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts` | As generated; the build config leaves out the tests, `cases.ts` and `cost.ts`               |

In `package.json`, as generated:

- `exports` points at `./src/<id>.ts` for the workspace, and `publishConfig.exports` at
  `./dist/<id>.js` and `./dist/<id>.d.ts` for npm, with `"access": "public"` and
  `"provenance": true`.
- `files` lists `dist`, `verification`, `MODEL.md` and `CHANGELOG.md`.
- `@simengr/kernel` (and `@simengr/equations`, if the engine uses it) are **peer
  dependencies**, with a range such as `workspace:>=0.4.0 <1.0.0`, and dev dependencies as
  `workspace:*`, beside `@simengr/verify` and `vitest`. Nothing else. Add equations by hand if
  the engine needs it.
- The `test` script is `vitest run && tsx ../../tools/verification.ts`, which writes the
  verification record into `verification/` (git-ignored).
- There is no `CHANGELOG.md` yet: Changesets writes it at the first release.

The workspace, the layering rules, the nightly random-seed runs and `pnpm verify` all pick up a
new folder in `engines/` on their own.

---

## 4. Write the engine

The engine is a plain object implementing `EngineV2` from `@simengr/kernel`
([`engine.ts`](../packages/kernel/src/engines/engine.ts),
[`engine-v2.ts`](../packages/kernel/src/engines/engine-v2.ts)).

- `id` (lower case, hyphens) and `title`.
- `params`: a `ParamSpec` per param, with a `quantity` id where the param is a physical
  quantity, `options` for a mode, `integer` for a count, `relevantWhen` for a param that only
  matters in some modes.
- `init(params, rng)`: build the whole state, **including every buffer `step` will need**.
- `timestep(params)`: the dt for these params, in seconds, or in the manifest's `timeUnit`.
- `step(state, params, dt, rng)`: advance in place. **No allocation**: no arrays, objects,
  closures or strings. The conformance suite allows 32 bytes per step over 10,000 steps.
- `observe(state, params)`: the observables, in SI.
- `measure(prev, next)` for values over an interval (a pressure from impulse delivered),
  `cumulative` for running totals, `reconfigure` for param changes that keep the run,
  `actions` for disturbances, `snapshot` for render data.
- `applyInputs(state, inputs, params)`: apply live inputs before a step, without allocating.
  Applying the values already in effect must change nothing, bit for bit.
- `diagnostics(state, params)`: report `out-of-envelope`, `ledger-drift` and
  `heavy-substepping`, and any codes of the engine's own.
- `save(state, params)` and `restore(data, params)`: the state as a `Float64Array`, and a state
  rebuilt from it under the same params (P4-D3). The engine chooses the layout; start it with a
  layout number, and write it with `packState` and read it back with `StateReader` from the
  kernel, field by field in the same order. Save everything `step`, `observe` and `snapshot`
  read, render buffers included; recompute what follows from other fields and the params. The
  host saves the generator's state beside it, so leave the `rng` out.

Rules the conformance suite and the linters hold the engine to:

- **Randomness only from the `rng` argument.** Never `Math.random`, never a generator kept in a
  module.
- **The same params, seed and events give the same bits**, on the main thread and in a worker.
- **`snapshot` must not change the run.** A host may take one every frame.
- **`reconfigure` returns `false`** for any change it cannot make in place; the host then
  re-initialises.

- **A restored run is the same run.** Saved at any step and restored with its generator, it
  continues bit for bit. Build the restored state's fields in the same order as `init`'s, so V8
  gives both one shape: a second shape can make `step` allocate.

- **Maths from the kernel, not from `Math`.** `exp`, `log`, `pow`, `sin`, `cos` and their kin come
  from `exact` (`import { exact } from '@simengr/kernel'`), which gives the same bits in every
  JavaScript engine; `Math`'s do not (P4-D1). A lint rule checks it, and forbids `**` with any
  exponent but 2. `Math.sqrt`, `abs`, `min`, `max`, `floor` and the like are exact already. `exp`,
  `expm1`, `log`, `log1p`, `pow`, `sin`, `cos` and `tan` allocate nothing, so `step` may call them.

---

## 5. Write the manifest

The manifest is plain data: no functions, so it serialises to JSON and hosts in other
languages can read it.

| Field         | Guidance                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`     | The package version. A test checks they match, and `pnpm version-packages` keeps them in step.                                                                                                                                                                                                                                                                                                                                                                         |
| `model`       | The physics and the method in one line.                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `observables` | Every key `observe` and `measure` return. Each has a `quantity` id or a `dimension`; `keyIsQuantity: false` where the key only shares an id; `se: true` where hosts average it; `nanWhen` if it can be NaN.                                                                                                                                                                                                                                                            |
| `inputs`      | Numbers a host changes between steps. An input that is also a param names it in `param`, with the same range, and must give the same bits as `reconfigure` to that value.                                                                                                                                                                                                                                                                                              |
| `ledgers`     | Each conserved total: a residual observable, the cumulative observables for its flows, and a tolerance of class `rounding` or `order`, with a bound in SI or relative to a `scale` observable. The scale must bound every term of the ledger in every run: the starting energy is zero for a run from rest, so Vibration Lab scales by its turnover. Measure the bound again over random runs; the template's does not carry over.                                     |
| `snapshot`    | The layout of the `float32` buffer: header fields, then arrays. The gallery draws an array as a grid when its `count` is two header fields and each record is one number, and a network or a span from arrays with certain fields (section 11).                                                                                                                                                                                                                        |
| `envelope`    | Where the claims were verified. Often narrower than the param ranges. `diagnostics` flags runs outside it.                                                                                                                                                                                                                                                                                                                                                             |
| `cost`        | Measured nanoseconds per unit of work, the machine and the date. From the spike, then from `pnpm cost:engine <id>`, which prints the block (section 5, below).                                                                                                                                                                                                                                                                                                         |
| `references`  | At least two keys from `bibliography/references.ts`, each with a `locator` and what it `supports`.                                                                                                                                                                                                                                                                                                                                                                     |
| `presets`     | At least two, with ids in lower case joined by hyphens. Each value must be one the param accepts as it is. The gallery shows them and the conformance suite runs each.                                                                                                                                                                                                                                                                                                 |
| `timeUnit`    | What a step counts, when it is not seconds: `'sweep'`, `'hop attempt'`.                                                                                                                                                                                                                                                                                                                                                                                                |
| `steady`      | `true` when time means nothing to the engine: a step evaluates it for the settings in effect, and repeating the step changes nothing but `t`, bit for bit ([ADR 0031](adr/0031-steady-engines.md), accepted). The suite checks it, and the gallery drops the play button. Every observable is then `instant`, without `se`. Don't report the last step's work, such as an iteration count: it changes on a repeat. Leave the field out of an engine that runs in time. |

### Measuring the cost

`src/cost.ts` names the unit of work and counts how many units a step does at given params:

```ts
export const cost = { per: 'cell', count: (p: Readonly<Record<string, number>>) => p.nx! * p.ny! };
```

`pnpm cost:engine <id>` times `step`, `observe` and `snapshot` at every preset, with the timing
loop of phase 3 (warm up, batches of at least 200 ms, the median of 7), and prints a `cost`
block with the machine and the date. Each run restarts from its preset every 10,000 steps, so a
run that decays into subnormal numbers, which are slow, does not distort the figure. Edit the
block's `notes` to say what else costs time.

---

## 6. Conformance

`src/contract.test.ts` calls the suite from `@simengr/verify/conformance`:

```ts
conformance(engine, {
  module: { url: new URL('./<id>.ts', import.meta.url).href, export: '<exportName>' },
  cases: [...cases], // from src/cases.ts: every preset, action, input and param change
  ...(golden && { golden }), // the recorded traces (section 8), once there are some
});
```

It checks the manifest against itself and the engine, determinism (twice on one thread, and in
a worker), the observables, snapshots and their layout, that snapshots leave the run alone,
params and their round trips, inputs and their idempotence, every ledger over random runs,
allocation, save and restore at random steps (each case, and random runs with inputs and an
in-place param change), and the golden traces.

Write `cases` in `src/cases.ts` so that every preset, every action, every input and a param
change that forces a fresh `init` appear at least once. The same list is what
`pnpm golden:record` records. Where a param change legitimately does not round-trip, name
it in `recounts`, `sets` or `resets`, **each with the reason**. A reason is a sentence the
physics reviewer can judge.

Beside the suite, copy these checks from an existing engine:

- the model card agrees with the manifest and the claims (`checkModelCard`, `claimIdsIn`);
- the manifest's version is the package version;
- any decoder the engine exports agrees with `decodeSnapshot` on the declared layout.

---

## 7. Claims

A claim is a test whose name carries exactly one `@claim:<engine>/<id>` tag
([ADR 0017](adr/0017-claims-and-golden-traces.md)).

Shortened from Heat Grid's energy conservation claim (`engines/heat-grid/src/heat-grid.test.ts`):

```ts
it('conserves energy exactly on an insulated plate with mixed materials @claim:heat-grid/energy-conservation @concept:conduction', (ctx) => {
  // … set up the plate, record U0, step 200 times, then measure U1 …
  claim(ctx, { measured: rel(U1, U0), tolerance: 1e-13 });
});
```

- **Every class that applies needs a claim**: conservation, convergence, exact or analytic
  limit, statistical, independent routes, reference data. A class that does not apply is
  named in the model card with the reason.
- **Derive each tolerance from the error analysis**, not from the error a run happened to
  show. The reviewer's guide (section 12) gives both, and the reviewer checks the gap.
- **Seeds come from `testSeed(n)`** in `@simengr/verify/seeds`, so the nightly runs can draw
  them at random ([ADR 0022](adr/0022-random-seeds-and-failure-rates.md)).
- **A statistical claim passes `statistical`**, and its test is designed for a failure rate:
  1 in 1,000 by default, or one it states. The nightly runs count its failures
  ([ADR 0023](adr/0023-nightly-random-seed-runs.md)).
- **One claim over several cases uses `it.for`**, not `it.each`, which passes no test context
  to `claim`.
- **A pass/fail claim** is the tagged test alone, without `claim()`.

Before review, run every claim over many seeds. A claim that fails more often than its designed
rate is wrong as stated: fix the test or the statement, then follow
[ADR 0024](adr/0024-tolerances-tuned-to-a-seed.md) if a tolerance has to change.

Sweep with `pnpm seed-sweep:engine`:

```bash
pnpm seed-sweep:engine <id> --runs 200          # bases drawn at random
pnpm seed-sweep:engine <id> --bases 17,4242     # repeat bases, such as a failing one
```

It runs the engine's tests once per base exactly as a nightly run does, and checks each
statistical claim's failures against its designed rate, and every other test for no failures
at all. It prints the command that reproduces each failure, keeps every report in its output
folder (default `.cache/seed-sweep/`), and exits 1 if anything fails more often than allowed.
Draw new bases for the check before review, not the bases a test was tuned against: sweeping
those proves little.

---

## 8. Golden traces

Golden traces are hashes of every observable at checkpoints, for each case, at seeds 1, 2
and 3. They pin the numbers a version produces: a patch release must reproduce them, and a change
to them needs a minor release whose changelog names the claims re-verified (ADR 0017).

The six engines were recorded from thermo-explore before they moved, so their traces prove the
move changed nothing. A new engine has no earlier implementation. Its traces are recorded from
the engine itself, **once the claims pass and before the physics review**, so the reviewed
numbers are the ones pinned (P4-D12, an amendment to ADR 0017):

```bash
git commit …                          # the engine as it goes to review
pnpm golden:record <id>               # writes golden/<id>.json from src/cases.ts
pnpm golden:record <id> --check       # rerun and compare, as CI's conformance suite does
```

The file's `source` is `jarojune/simulation-engine-repository@<commit>`. The recorder refuses
while the engine's folder has uncommitted changes outside `golden/`, so the commit it names
holds the code that produced the traces. `contract.test.ts` checks that the recording covers
every case in `src/cases.ts` at seeds 1 to 3, and the conformance suite reproduces it bit for
bit. Change the cases only together with the traces.

---

## 9. Model card

`MODEL.md` explains the manifest in prose. `checkModelCard` keeps the two in step.

- The first line is `# <Title>: model card`. The line under it gives the package and version,
  the contract and the physics review status, as the other engines do. It must contain the
  exact text `<version> · engine contract <n>`, such as `0.1.2 · engine contract 2`.
- These `## ` sections, in this order: Equations, Discretisation, Units, Assumptions, Inputs
  and envelope, Ledgers, Presets, Claims, Cost, Known limitations, References, Physics review.
- They must list exactly the manifest's presets, the tagged claims and the manifest's
  references, each in its own form:
  - **Presets:** a table whose first column is the preset id in backticks.
  - **Claims:** a table with the columns Class, Claim, Statement and Tolerance, plus Fails by
    chance for an engine with statistical claims. The claim id, in backticks, is the
    **second** column.
  - **References:** a list of bold keys with their locators, such as
    `- **schroeder** (§2.2): the Einstein solid.`
- The Claims section also gives the reason for any claim class that does not apply.
- Until the review, the Physics review section says the review is pending. Only the owner's
  review is recorded there.

---

## 10. Bibliography

Cite by key from [`bibliography/references.ts`](../bibliography/references.ts)
([ADR 0018](adr/0018-shared-bibliography.md)). A new entry follows the format of the others.
Until it has been checked against the source, it carries `needsChecking`, saying what is
unchecked. `pnpm check:bibliography` runs in `pnpm verify`. `pnpm check:references` checks DOIs
against Crossref; cloud sessions cannot reach it, so say so in the pull request.

---

## 11. Gallery

The page is built from the manifest and the verification record
([ADR 0014](adr/0014-gallery.md)). An engine needs one line in each of three lists:
`ENGINE_PACKAGES` in [`apps/gallery/src/engines.ts`](../apps/gallery/src/engines.ts),
`ENGINES` in [`apps/gallery/src/demo/engines.ts`](../apps/gallery/src/demo/engines.ts), and
`LOAD` in [`apps/gallery/src/demo/demo.ts`](../apps/gallery/src/demo/demo.ts), which loads the
page's demo (without it the page says "No live demo", and the browser tests time out); plus the
package in the gallery's `dependencies`. A private engine may wait for its page; a public one
must be listed, and a test checks it. The browser tests record a run of every preset, and CI
replays them in Python through `simengr serve`, so `simengr`
must find the engine. At its release step, add it to `builtInEngines` in
[`packages/protocol/src/engines.ts`](../packages/protocol/src/engines.ts) and to the protocol's
dependencies, or the gallery's "Use it" snippets fail their tests. Before that, while it is private,
the protocol cannot depend on it, because npm could not install it: the page names it with `--engine`
by itself, and CI's replay step needs `--engine <path to its module>` in `SIMENGR_SERVE`.

The live demo is generated too: controls from the params and inputs, readouts and charts from
the observables (the charts follow the first four that are not cumulative, so list those worth
watching first), buttons from the actions, and grids, networks and spans from the snapshot. Build the
gallery and run its browser tests (`pnpm test:browser`) before asking for review.

**A network** is drawn from two snapshot arrays: one whose `fields` include `x` and `y` (the
nodes, y upwards), and one whose `fields` include `from` and `to` (the links, as positions among
the nodes). A node field `kind` draws 0 as a circle and anything else as a square. The other
node fields colour the nodes, and the first other link field sets the width of the link and the
way its arrow points. Give these fields the keys of the engine's `results` where they match, and
they take their labels and units. Names come from the model: its list of items with `id`, `from`
and `to`, in the links' order. Pipe Network is the example.

**A span** (a beam) is drawn from one snapshot array whose `fields` include `position` and
`deflection`, with at least 8 nodes, evenly spaced. `staticDeflection` adds a dashed line where it
would rest. `mode1`, `mode2` and so on, with an array `frequencies` of as many numbers in rad/s, add a
mode picker; the supports are read from the first mode. The header fields `pointLoad` (N) and
`uniformLoad` (N/m), and the param `loadPosition` (a fraction of the length), draw the loads. The
observables with the same keys as the array's fields come first in the strip charts. Fields take their
labels and units from the `results` of the same name in the plural. Beam is the example.

**A Campbell diagram** is drawn from a snapshot with an array `modes` that has the field `frequencies`,
an array `orders` that has the field `slope` (an order's frequency over the running speed), and `speed`
in its header, all in rad/s. The header fields `rangeLow`, `rangeHigh` and `margin` mark the operating
range. Orders take their names from the `id`s in the model's list `orders`. With `inertias` (`position`),
`springs` (`from`, `to`, `springTorques`) and `modeShapes`, the demo can draw each mode's shape too.
Torsional Modes is the example.

**An engine with a model input** gets its presets' example models in the demo, a table of the
examples on its datasheet, and a "Use it" snippet that starts from the first example, so the
first preset must run on the first example.

---

## 12. Physics review

The owner reviews each engine before its first release
([ADR 0019](adr/0019-physics-review.md)). For physics outside the owner's field (P4-D11, an
amendment to ADR 0019), a named outside specialist with the right expertise, chosen by the
owner, reviews it where one is available, and the owner still accepts the outcome. Whether or
not a specialist reviews it, the engine carries an **independent-routes claim** that compares
it with an established reference implementation over named cases, at a tolerance the claim
states, in CI. For a mechanical engine the reference is PyChrono: record its traces once with a
script, and check them in with the script and the Chrono version. Vibration Lab's layout is the
example: the script in `tools/references/<engine>-pychrono.py`, the traces and a README naming
the version in the engine's `reference/` folder, and the claim in `src/reference.test.ts`, which
also checks the script's SHA-256 and that the cases are the manifest's presets. PyChrono
installs in a cloud session from the `projectchrono` conda channel with micromamba. Converge
Chrono's Newton iterations to rounding: its default tolerances leave more error than its
integrator does ([build notes](spikes/vibration-lab.md), section 4). The model card then records
the reviewer's name, expertise and date. Write the
reviewer a guide, as
[`docs/phase3-physics-review.md`](phase3-physics-review.md) does:

- what to read, in a suggested order;
- each claim with its statement, measured error, tolerance and designed failure rate;
- every tolerance changed under ADR 0024, and every reason given under `recounts`, `sets` or
  `resets`;
- the points that need a physicist's judgment, stated as questions;
- the references, and what each is cited for.

Answer review comments with changes, and add a section to the guide for each round. **Never
record a review yourself**: the owner records the outcome in the model card.

---

## 13. Release

- Add a changeset for the first version, unless the current phase plan holds changesets for
  its release step.
- At the release step, remove `"private": true`. The engine then needs its gallery lines, and
  `pnpm version-packages` writes its version into the manifest.
- **The first publish of a new package needs the owner.** npm can set up trusted publishing
  only for a package that already exists. So the first version goes through the release
  workflow with a short-lived `NPM_TOKEN` repository secret that the owner provides. The owner
  then sets up trusted publishing for the package and deletes the token
  ([ADR 0001](adr/0001-npm-scope-and-registry.md), amendment of 2026-12-15). Phase 3's five new
  packages were published this way.
- Add the engine to the README's package table, with its version and phase; `pnpm check:readme`
  (part of `pnpm verify`) fails until the row is there. Then check the concept's tree and
  diagram ([`concept.md`](concept.md)), which name every engine.

---

## 14. Gaps this guide found

Writing the guide down showed five things a new engine had no tool or rule for. Step 7b of the
[phase 4 plan](phase-4-plan.md) closed all five before phase 5, so EPANET tests the guide rather
than the missing tools:

1. **Recording golden traces:** `pnpm golden:record` (section 8).
2. **Measuring cost:** `pnpm cost:engine` (section 5).
3. **Seed sweeps:** `pnpm seed-sweep:engine` (section 7).
4. **A scaffold:** `pnpm new-engine` and the template engine (section 3).
5. **Reviewers outside the owner's field:** P4-D11, in section 12 and ADR 0019.

The guide stays a draft until a generated engine has gone through every step but the release.

### Found by Vibration Lab (phase 5, step 1)

The first engine generated from the template found these; the
[build notes](spikes/vibration-lab.md), section 6, give each in full.

1. `pnpm new-engine` left `**ENGINE_TITLE**` in the model card and README, because Prettier had
   rewritten the template's Markdown placeholders. Fixed, and CI now checks for leftovers.
2. A ledger scaled by the starting energy fails a run from rest (section 5 now says so).
3. A batch sweep reports averages of observables, so it cannot measure a steady amplitude and
   phase; the claim runs the engine directly.
4. The quantity registry's `zeta` (drag coefficient) shares the damping coefficient's dimension
   and the damping ratio's symbol; the damping coefficient is `cdamp`.
5. The kernel's units have no `rad` or `Hz`; declare an angular frequency by its quantity.
6. Reference traces had no layout (section 12 now gives Vibration Lab's).
7. The template's ledger bound did not carry over (section 5).
8. The gallery needs a third list, `LOAD` in `demo/demo.ts`, which the guide did not name
   (section 11 now does).
9. `Math.sin` already differs in the last bit between Chromium's V8 and Node's: a driven run
   recorded in the browser did not replay bit for bit in Python, so the engine was lenient in
   CI's replay until the kernel's exact `sin` (P5-D3; phase 4, step 1).

### Found by Pipe Network (phase 5, step 5)

The first engine with a model input and an iterative solver found these; the
[build notes](spikes/pipe-network.md), section 8, give each in full.

1. `pnpm new-engine` failed at its Prettier step on Windows, where pnpm is a `.cmd` script that
   needs a shell. Fixed.
2. `pnpm cost:engine` passed no model to `init` or to the cost unit. It now runs each preset at
   its example model, passes the model to `count(params, model)` and times `init`.
3. For a steady-state engine a step with unchanged inputs is the cheapest one; measure a
   re-solve after an input change as well, and give both in the cost block's notes.
4. A reference built from C source follows section 12's layout: the scripts in
   `tools/references/`, the recorded figures and a README in the engine's `reference/`, a root
   script `pnpm reference:<engine>`, and a test that checks the scripts' SHA-256.
5. A ledger a solver keeps exact at every iteration closes to rounding, not to the solver's
   tolerance: check which class a balance is in before choosing `solver`.
6. The gallery had no way to show a model input, results per element or a network. It now does
   (section 11), for any engine.
7. A batch sweep varies params only, not inputs or the model (ADR 0027). Pipe Network has no
   param worth sweeping, so its "In batches" snippet only repeats one run over three seeds.
8. `Math.pow` differs in the last bit between Chromium and Node, so the engine was lenient in
   CI's replay until the kernel's exact maths, like Vibration Lab.
9. `pnpm seed-sweep:engine` could not start its runs on Windows, for the reason in item 1. Fixed.
