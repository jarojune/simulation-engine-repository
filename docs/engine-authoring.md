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
2. **Scaffold the package** (section 3). It stays `"private": true` until its release step.
3. **Write the engine** (section 4) and its **manifest** (section 5).
4. **Conformance** (section 6): `contract.test.ts` passes.
5. **Claims** (section 7), with seeds from `testSeed`.
6. **Golden traces** (section 8), recorded at the version that goes to review.
7. **Model card** (section 9) and **bibliography** entries (section 10).
8. **Gallery** (section 11): the engine is listed and its page builds.
9. **Physics review** (section 12): a reviewer's guide, then the owner's sign-off.
10. **Release** (section 13): a changeset, the package made public, the first publish.

---

## 3. Scaffold the package

Copy the shape of `engines/quanta-exchange`:

| File                                                       | What goes in it                                                                             |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `package.json`                                             | Name `@simengr/<id>`, `"private": true`, `"sideEffects": false`, the fields below           |
| `src/<id>.ts`                                              | The engine object and its exports (types, mode numbers, any decoder)                        |
| `src/manifest.ts`                                          | The manifest, as plain data                                                                 |
| `src/contract.test.ts`                                     | The conformance suite and the checks that tie the manifest, model card and package together |
| `src/<id>.test.ts`                                         | The claims and any other physics tests                                                      |
| `golden/<id>.json`                                         | Golden traces, written only by a recording tool                                             |
| `MODEL.md`                                                 | The model card                                                                              |
| `README.md`, `LICENSE`                                     | A short package README; the MIT licence                                                     |
| `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts` | Copied from another engine                                                                  |

In `package.json`:

- `exports` points at `./src/<id>.ts` for the workspace, and `publishConfig.exports` at
  `./dist/<id>.js` and `./dist/<id>.d.ts` for npm, with `"access": "public"` and
  `"provenance": true`.
- `files` lists `dist`, `verification`, `MODEL.md` and `CHANGELOG.md`.
- `@simengr/kernel` (and `@simengr/equations`, if used) are **peer dependencies**, with a range
  such as `workspace:>=0.3.0 <1.0.0`, and dev dependencies as `workspace:*`, beside
  `@simengr/verify` and `vitest`. Nothing else.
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

Rules the conformance suite and the linters hold the engine to:

- **Randomness only from the `rng` argument.** Never `Math.random`, never a generator kept in a
  module.
- **The same params, seed and events give the same bits**, on the main thread and in a worker.
- **`snapshot` must not change the run.** A host may take one every frame.
- **`reconfigure` returns `false`** for any change it cannot make in place; the host then
  re-initialises.

> **Phase 4.** Engines get two optional members, `save(state, params): Float64Array` and
> `restore(data, params)`, and the conformance suite checks that saving and restoring at any
> step changes nothing (P4-D3). If the kernel's exact maths is adopted (P4-D1), `exp`, `log`,
> `pow` and the trigonometric functions come from the kernel, not from `Math`.

---

## 5. Write the manifest

The manifest is plain data: no functions, so it serialises to JSON and hosts in other
languages can read it.

| Field         | Guidance                                                                                                                                                                                                    |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`     | The package version. A test checks they match, and `pnpm version-packages` keeps them in step.                                                                                                              |
| `model`       | The physics and the method in one line.                                                                                                                                                                     |
| `observables` | Every key `observe` and `measure` return. Each has a `quantity` id or a `dimension`; `keyIsQuantity: false` where the key only shares an id; `se: true` where hosts average it; `nanWhen` if it can be NaN. |
| `inputs`      | Numbers a host changes between steps. An input that is also a param names it in `param`, with the same range, and must give the same bits as `reconfigure` to that value.                                   |
| `ledgers`     | Each conserved total: a residual observable, the cumulative observables for its flows, and a tolerance of class `rounding` or `order`, with a bound in SI or relative to a `scale` observable.              |
| `snapshot`    | The layout of the `float32` buffer: header fields, then arrays. The gallery draws an array as a grid when its `count` is two header fields and each record is one number.                                   |
| `envelope`    | Where the claims were verified. Often narrower than the param ranges. `diagnostics` flags runs outside it.                                                                                                  |
| `cost`        | Measured nanoseconds per unit of work, the machine and the date. From the spike, then re-measured.                                                                                                          |
| `references`  | At least two keys from `bibliography/references.ts`, each with a `locator` and what it `supports`.                                                                                                          |
| `presets`     | At least two, with ids in lower case joined by hyphens. Each value must be one the param accepts as it is. The gallery shows them and the conformance suite runs each.                                      |
| `timeUnit`    | What a step counts, when it is not seconds: `'sweep'`, `'hop attempt'`.                                                                                                                                     |

---

## 6. Conformance

`src/contract.test.ts` calls the suite from `@simengr/verify/conformance`:

```ts
conformance(engine, {
  module: { url: new URL('./<id>.ts', import.meta.url).href, export: '<exportName>' },
  cases, // runs covering every preset, every action, inputs and param changes
  golden, // the recorded traces (section 8)
});
```

It checks the manifest against itself and the engine, determinism (twice on one thread, and in
a worker), the observables, snapshots and their layout, that snapshots leave the run alone,
params and their round trips, inputs and their idempotence, every ledger over random runs,
allocation, and the golden traces.

Write `cases` so that every preset, every action, every input and a param change that forces a
fresh `init` appear at least once. Where a param change legitimately does not round-trip, name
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

Until step 7b's sweep tool lands (section 14), sweep with the nightly tooling, which runs one
engine's tests in this repository at a given base seed and adds up the runs:

```bash
pnpm nightly run --base <b> --out <dir>/nightly-base-<b> --engines <id>   # once per base
pnpm nightly collect --in <dir> --bases <list> --out nightly.json
```

Draw the bases at random, as phase 3's 200-seed sweep did, and not from the bases a test was
tuned against: sweeping those proves little.

---

## 8. Golden traces

Golden traces are hashes of every observable at checkpoints, for each case, at seeds 1, 2
and 3. They pin the numbers a version produces: a patch release must reproduce them, and a change
to them needs a minor release whose changelog names the claims re-verified (ADR 0017).

The six engines were recorded from thermo-explore before they moved, so their traces prove the
move changed nothing. A new engine has no earlier implementation. Its traces are recorded from
the engine itself, with `recordGolden` from `@simengr/verify/conformance`, **once the claims
pass and before the physics review**, so the reviewed numbers are the ones pinned.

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
([ADR 0014](adr/0014-gallery.md)). An engine needs one line in each of two lists:
`ENGINE_PACKAGES` in [`apps/gallery/src/engines.ts`](../apps/gallery/src/engines.ts), and
`ENGINES` in [`apps/gallery/src/demo/engines.ts`](../apps/gallery/src/demo/engines.ts). A
private engine may wait for its page; a public one must be listed, and a test checks it.

The live demo is generated too: controls from the params and inputs, readouts and charts from
the observables, buttons from the actions, and grids from the snapshot. Build the gallery and
run its browser tests (`pnpm test:browser`) before asking for review.

---

## 12. Physics review

The owner reviews each engine before its first release
([ADR 0019](adr/0019-physics-review.md)). For physics outside the owner's field, see gap 5 in
section 14: an outside specialist where one is available, and always an independent-routes
claim against an established reference implementation. Write the reviewer a guide, as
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
- Update the README's table of engines.

---

## 14. Gaps this guide found

Writing the guide down showed what a new engine has no tool or rule for yet. Step 7b of the
[phase 4 plan](phase-4-plan.md) closes all five before phase 5, so EPANET tests the guide rather
than the missing tools:

1. **Recording golden traces.** `pnpm golden` and `pnpm golden:phase3` read engines from a
   thermo-explore checkout. A new engine needs a tool that records from this repository, for
   seeds 1 to 3, from its `contract.test.ts` cases.
2. **Measuring cost.** `pnpm cost` and `pnpm cost:phase3` are written for the six engines. A
   generic tool would time any engine's step and fill the manifest's `cost`.
3. **Seed sweeps.** `pnpm seed-sweep` runs a thermo-explore checkout's tests. Partly closed
   already: `pnpm nightly run` and `pnpm nightly collect` sweep one engine in this repository
   (section 7). What is missing is one command that draws the bases, runs them and checks each
   statistical claim against its designed rate.
4. **A scaffold.** Copying an engine by hand works, but a template or a `pnpm new-engine <id>`
   would make step 2 one command and keep new packages consistent.
5. **Reviewers outside the owner's field.** ADR 0019 makes the owner the reviewer because the
   physics so far is the owner's field. **Decided (P4-D11, option C):** a named outside
   specialist, chosen by the owner, reviews such an engine where one is available, and the
   owner still accepts the outcome. Whether or not a specialist reviews it, the engine carries
   an independent-routes claim that compares it with an established reference implementation
   over named cases, at a tolerance the claim states, in CI. The model card records the
   reviewer's name, expertise and date. ADR 0019 is amended in step 7b.
