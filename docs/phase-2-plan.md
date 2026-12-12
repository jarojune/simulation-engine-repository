# Phase 2 plan: deterministic engines on contract v2

**Status: gate passed (2026-12-12).** Both engines are published on contract v2, reviewed
and approved, thermo-explore uses them, and their gallery pages build from their manifests.
The [results](spikes/phase2.md) record the gate check, and the ADRs for P2-D1 to P2-D11 are
all accepted ([ADRs](adr/README.md)).

**Goal.** Define engine contract v2 and its conformance suite. Then move thermo-explore's two
deterministic engines, Heat Grid and Thermal Network, into this repository as the first
engine packages, `@simengr/heat-grid` and `@simengr/thermal-network`, each meeting the
[admission criteria](concept.md#admission-criteria-definition-of-done-for-an-engine). Build
the first gallery pages from their manifests, and switch thermo-explore to the published
engines with no change in behaviour.

**Gate** (from the [roadmap](concept.md#migration-plan-from-thermo-explore)). Conformance and
claims pass for both engines, and their gallery pages build from their manifests. As in
phase 1, thermo-explore must not notice:

- Every golden trace recorded from thermo-explore's engines before the move is reproduced
  bit for bit by the published packages.
- Every engine test still exists and passes with no tolerance changed.
- thermo-explore's `pnpm verify`, end-to-end tests and Verified panels are unchanged.

**Why these two first.** Both are deterministic and conserve energy to rounding error, so
their claims are the easiest to state exactly. Neither uses random numbers in `step` or has a
`measure` function, so phase 2 needs no error-bar machinery.

Baseline: thermo-explore at `d6d551c` (phase 1 merged), with `@simengr/*` 0.1.x.

---

## 1. What moves where

Everything below is under `packages/core/src/engines/` in thermo-explore.

| Source in thermo-explore                                       | Destination                                             | Notes                                                                                             |
| -------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `heat-grid.ts`, `heat-grid.test.ts`                            | `engines/heat-grid/` → `@simengr/heat-grid`             | 765 + 330 lines, 15 tests. Imports only `@simengr/kernel` (and `@simengr/equations` in tests)     |
| `thermal-network.ts`, `thermal-network.test.ts`                | `engines/thermal-network/` → `@simengr/thermal-network` | 416 + 217 lines, 10 tests. Same imports, plus fast-check in tests                                 |
| `index.ts`: `ENGINES`, `ENGINE_IDS`                            | Stays in thermo-explore                                 | `ENGINES` imports the two engines from their packages. `ENGINE_IDS` stays as in phase 1           |
| `particle-lab`, `piston-lab`, `quanta-exchange`, `monte-carlo` | Stay in thermo-explore                                  | Phase 3                                                                                           |
| `runtime/` (driver, worker host, recorder)                     | Stays in thermo-explore                                 | Phases 3 and 4. The gallery's live demo depends on it (P2-D8)                                     |
| `ui/` views (`HeatGridView`, `ThermalNetworkView`)             | Stay in thermo-explore                                  | They keep using `decodeHeatGridSnapshot` and `decodeNetworkSnapshot`, which move with the engines |

New in this repository:

| Where                     | What                                                                                                                                                                                |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@simengr/kernel` (0.2.0) | Contract v2 types: `EngineV2`, the manifest and its specs (observables, inputs, ledgers, snapshot layout, envelope, cost, references), `Diagnostic`, and a generic snapshot decoder |
| `@simengr/verify` (0.2.0) | The conformance suite generator, golden-trace recording and checking, the `claim()` helper and the `verification.json` writer                                                       |
| `engines/<id>/`           | `src/` (engine, manifest), `MODEL.md` (model card), `presets/`, `claims/*.test.ts`, `golden/`                                                                                       |
| `bibliography/`           | The shared bibliography that model cards cite, in thermo-explore's format, with a DOI check                                                                                         |
| `apps/gallery/`           | A static site with one page per engine, generated from the manifest and `verification.json`                                                                                         |

### Package dependencies after phase 2

```mermaid
flowchart TB
  subgraph thermo["thermo-explore"]
    site["apps/site, packages/ui, packages/runtime"]
    core["@thermo/core<br/><small>facade + stochastic engines + exercises</small>"]
  end
  subgraph repo["simulation-engine-repository"]
    gallery["apps/gallery<br/><small>static, from manifests</small>"]
    hg["@simengr/heat-grid"]
    tn["@simengr/thermal-network"]
    equations["@simengr/equations"]
    verify["@simengr/verify<br/><small>conformance · dev only</small>"]
    kernel["@simengr/kernel<br/><small>contract v2</small>"]
  end
  site --> core
  core --> hg
  core --> tn
  core --> equations
  core --> kernel
  gallery --> hg
  gallery --> tn
  hg --> kernel
  tn --> kernel
  equations --> kernel
  verify --> kernel
  hg -. "dev" .-> verify
  tn -. "dev" .-> verify
  hg -. "dev" .-> equations
  tn -. "dev" .-> equations
```

Engines depend on the kernel only, as a peer dependency (ADRs 0006 and 0010). They use
`@simengr/equations` only in their tests, for the analytic results their claims compare
against.

---

## 2. Decisions to record as ADRs

| #      | Decision                                  | Recommendation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Input       |
| ------ | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| P2-D1  | One package per engine (concept E2)       | `@simengr/heat-grid` and `@simengr/thermal-network`, each in `engines/<id>/`, versioned independently and starting at 0.1.0. A host installs only the engines it uses.                                                                                                                                                                                                                                                                                                                                                            | **decided** |
| P2-D2  | v2 extends v1                             | `EngineV2<P, I, S, O>` extends v1's `Engine<P, S, O>`, and the kernel keeps the v1 type. A v2 engine is still a valid v1 engine, so thermo-explore's driver, worker and views work unchanged. The engine files change only by additions: a `manifest`, `applyInputs` and `diagnostics`.                                                                                                                                                                                                                                           | **decided** |
| P2-D3  | Inputs overlap params, for now            | Each engine declares as inputs the params its `reconfigure` already applies in place and that leave the timestep unchanged: Heat Grid `Thot`, `Tcold`, `T0`, `hconv`. Thermal Network declares none in phase 2, because its timestep depends on `G`. They stay params too, so thermo-explore's controls and URLs are unchanged. The conformance suite checks that `applyInputs` followed by `step` is bit-identical to `reconfigure` with the same values followed by `step`. Removing them from params is a later, major change. | **decided** |
| P2-D4  | Error estimates in `measure` (concept E8) | Fix the convention in contract v2 now, although no phase 2 engine uses it: an observable declared with `se: true` comes with a paired `<key>.se` number, not an object, so `measure` stays allocation-free. Phase 3 is the first to exercise it.                                                                                                                                                                                                                                                                                  | **decided** |
| P2-D5  | Golden traces                             | For each preset and each of at least three seeds: run N steps and hash every observable's IEEE-754 bits (SHA-256, via `node:crypto` in `@simengr/verify`), with a hash every K steps so a mismatch says when the runs diverged. Recorded first from thermo-explore's own engines (step 0), so the move is checked against code that has not been touched. Changing a trace needs at least a minor version and a changelog entry naming the claims re-verified.                                                                    |             |
| P2-D6  | Claims and tags                           | Claims are tagged `@claim:<engine>/<id>` in test names. During phase 2, tests also keep their `@concept:` and `@eq:` tags, so thermo-explore's Verified panels do not change. A `claim()` helper records the measured error and tolerance, and CI writes `verification.json`, which ships in the package next to the Vitest report.                                                                                                                                                                                               |             |
| P2-D7  | Snapshot layouts                          | Declared as data: fixed header fields, then arrays whose length is computed from header fields (Heat Grid: `T` and `codes`, each `nx·ny`). The kernel decodes any declared layout. `decodeHeatGridSnapshot` and `decodeNetworkSnapshot` stay as thin wrappers, since thermo-explore's views use them.                                                                                                                                                                                                                             | **decided** |
| P2-D8  | Gallery scope and hosting                 | Phase 2 pages show the datasheet, Verified, Use it and Changelog sections, all rendered from the manifest and `verification.json`, and are built in CI. No live demo in phase 2: it needs the driver and worker host, which move in phase 3. Hosting: Cloudflare Pages, deployed from CI as in thermo-explore's ADR 0002, under a project of its own.                                                                                                                                                                             | **decided** |
| P2-D9  | Bibliography                              | Model cards need at least two references each. Copy the entries the two engines need from thermo-explore's `references.ts` (CRC Handbook, Incropera, and the papers behind the analytic solutions) into `bibliography/`, with the same format and a copy of its Crossref DOI check. The check needs `api.crossref.org`, which this repository's cloud sessions cannot reach, so it is run by hand, as in thermo-explore.                                                                                                          |             |
| P2-D10 | Physics review                            | The owner, **JRJune**, does the physics review of both engines, since the physics is in their field. The review covers each model card, claim and tolerance. The sign-off is recorded in each engine's model card, with the date and the version reviewed.                                                                                                                                                                                                                                                                        | **decided** |
| P2-D11 | Conformance in a worker                   | Run determinism in Node's `worker_threads` as well as the main thread, inside Vitest. A browser Web Worker run joins when the gallery gets a live demo (phase 3). Snapshot/restore determinism also waits: v1 snapshots are render data, not state, and restorable state comes with run records (phase 4).                                                                                                                                                                                                                        |             |

---

## 3. Work breakdown

Each step is one pull request unless noted. Steps 0–6 are in this repository; step 7 is in
thermo-explore.

### Step 0: baseline

- In this repository, add `pnpm golden <thermo-explore checkout> <out>`. It records golden
  traces from thermo-explore's own `heatGrid` and `thermalNetwork` at `d6d551c`, for every
  scene or layout preset and at least three seeds.
- Record the two engines' test inventory and tags (25 tests) from the phase 1 baseline tools.
- Measure cost per step on a stated machine: µs per cell per substep for Heat Grid at several
  grid sizes, and µs per step for Thermal Network. Write it up in `docs/spikes/phase2-baseline/`.

**Done (2026-12-11).** [`docs/spikes/phase2-baseline/`](spikes/phase2-baseline/README.md) has
60 golden traces (20 cases × 3 seeds), the 25 tests and their tags, and the cost: about
20–35 ns per cell per substep for Heat Grid and 0.5–1.1 µs per step for Thermal Network. A
`golden` job in CI checks the traces against thermo-explore at `d6d551c` on every push.

### Step 1: contract v2 in the kernel

- Add `EngineV2`, `EngineManifest`, `ObservableSpec`, `InputSpec`, `LedgerSpec`,
  `SnapshotLayout`, `Envelope`, `CostModel`, `Citation` and `Diagnostic` to
  `@simengr/kernel`, with the generic snapshot decoder and its tests.
- No change to v1 types. Release as kernel 0.2.0. Equations and verify accept it without a
  new release ([ADR 0010](adr/0010-kernel-peer-range.md)).

**Done (2026-12-11), not yet released.** The types, `decodeSnapshot`, `checkManifest`,
`envelopeDiagnostics`, `defaultInputs` and `clampInputs` are in `packages/kernel/src/engines/`,
with 50 tests, and are recorded in [ADR 0011](adr/0011-engine-contract-v2.md) and
[ADR 0012](adr/0012-snapshot-layouts.md). The generic decoder reads 28 real Heat Grid and
Thermal Network snapshots exactly as the engines' own decoders do. Kernel 0.2.0 is released
with everything else in step 6, not now, so that steps 2 and 4 can still adjust the types once
the conformance suite and the real engines use them. So no changeset yet.

### Step 2: the conformance suite in verify

- `conformance(engine, options)` generates Vitest suites from a manifest. It covers
  determinism (main thread and `worker_threads`), the no-allocation budget for `step`, and
  declarations against behaviour (observables present and finite, no undeclared keys, units
  against dimensions, snapshots decoding against their layout). It also checks params
  (clamping idempotent, `reconfigure` against a fresh `init`), inputs against `reconfigure`
  (P2-D3), ledger closure over random runs inside the envelope, and golden
  traces.
- `claim()` and the `verification.json` writer.
- Test the suite against small fake engines that break each rule, so every check is shown
  to fail when it should. Release as verify 0.2.0.

**Done (2026-12-11), not yet released.** `@simengr/verify/conformance`, recorded in
[ADR 0013](adr/0013-conformance-suite.md), which also says where it departs from the wording
above: a seeded generator instead of fast-check, a round trip for `reconfigure` instead of a
fresh `init`, and a rule that a mirrored input must not change the timestep. 36 tests, which
fail each check on an engine built to break it. `pnpm golden` now records through verify, with
byte-identical results. Verify 0.2.0 is released in step 6, like the kernel.

Tried on draft manifests for thermo-explore's engines, the suite reproduces all 60 step 0
traces, and found three things for step 4:

- **Thermal Network allocates in `step`**, about 1.25 KB per call: 8 `subarray` views. The fix
  is to make the views once in `init`. It changes existing lines, an exception to P2-D2's
  "additions only", and the golden traces check it changes no number.
- **Thermal Network's `G` cannot be an input under P2-D3**: its timestep depends on `G`, and a
  host recomputes the timestep for params, not inputs. The owner decided that Thermal Network
  declares no inputs in phase 2.
- **Heat Grid's entropy ledger needs a relative bound**, scaled by `SgenTotal`; its size comes
  from measurements in step 4. Everything else passed on Heat Grid, its inputs included.

### Step 3: import the engines with their history

- `git filter-repo` as in [ADR 0009](adr/0009-git-history.md): the four engine files go to
  `engines/<id>/src/`. Merge with a merge commit.
- Only import lines change. The 25 tests pass, and the golden traces from step 0 match bit
  for bit.

**Done (2026-12-11).** The four files came in with the 7 thermo-explore commits that touched
them, each with an `Imported-From` trailer. They were rewritten on a throwaway full clone at
`d6d551c` and merged with `--allow-unrelated-histories`. No file was ever renamed, and
`git log --follow` on each reaches the commit that first added it in thermo-explore.
`engines/heat-grid/` and `engines/thermal-network/` are workspace packages, private until step 6
so the release workflow cannot publish them early. Each has a copy of its golden recording in
`golden/` and a test that reproduces it.

- Two lines changed: the tests' `./heat-grid` and `./thermal-network` imports gained `.js`. The
  engine sources are byte-identical to thermo-explore.
- The 25 tests pass, with names and results identical to the step 0 inventory.
- All 60 golden traces are reproduced bit for bit by the moved engines. A change in the tenth
  digit of Heat Grid's timestep makes the test fail at step 250.
- New layering rules: an engine depends only on the kernel, and its tests may also use
  equations and verify. The purity lint rules cover engines too.

### Step 4: Heat Grid and Thermal Network on contract v2

- For each engine:
  - Add its manifest: observables with quantities or dimensions; inputs; ledgers (Heat
    Grid: energy to rounding and entropy at first order in the step; Thermal Network:
    energy to rounding); snapshot layout; envelope; measured cost; references.
  - Add `applyInputs` and `diagnostics`. Heat Grid flags heavy substepping and runs outside
    its envelope.
  - Run the conformance suite.
- Tag the existing tests as claims, keeping their `@concept:` tags. Add claims only where a
  class that applies has none.
- Write each engine's model card (`MODEL.md`) with presets, and bring in the bibliography
  (P2-D9).
- Admission checklist for both, except the physics review (step 8).

**Done (2026-12-11), not yet released.** Both engines are contract v2 engines and pass the
whole conformance suite in Node and in `worker_threads`, golden traces included. The
measurements behind their manifests are in
[`docs/spikes/phase2-step4/`](spikes/phase2-step4/README.md). Where step 4 departs from the
wording above or from ADR 0011, the [amendment to ADR 0011](adr/0011-engine-contract-v2.md)
records it. The owner accepted it, and the choices below, on the step 4 pull request
(section 7, item 7).

**Manifests.**

- **Heat Grid's ledgers.**
  - Energy: rounding, 1 × 10⁻³ J/m.
  - Entropy: first order, 0.5 × `SgenTotal`. The worst measured was 0.28, in the first
    steps after a sharp start.
- **Thermal Network's ledger.** Energy: rounding, 1 × 10⁻⁴ J.
- **Absolute energy bounds.** No observable holds a total energy to scale them by, and adding
  one would change every golden trace.
- **Heat Grid's envelope.** Temperatures from 250 K to 400 K, where room-temperature material
  properties hold. It bounds the inputs and also the params `Thot` and `T0`, which set
  starting temperatures. Thermal Network's envelope restricts nothing.
- **Presets.** The manifest gained an optional `presets` field (5 for Heat Grid, 4 for Thermal
  Network). The gallery reads them, and the conformance suite runs them by default. This
  replaces the `presets/` folder in section 1.

**Engines.**

- **Heat Grid.** `applyInputs` makes the same changes as `reconfigure`. Its state now
  records the convection coefficient in effect, so an `hconv` input survives painting.
  `diagnostics` reports:
  - temperatures outside the envelope;
  - more than 10 substeps per step;
  - a ledger past its bound.
- **Thermal Network.** `diagnostics` reports energy-ledger drift.
- **Thermal Network's allocation fix.** `step` allocated about 1.25 KB per call. 8 typed-array
  views are now made in `init`, and contact pairs are read by index instead of destructured.
  It now allocates nothing and runs 2–4 times faster (0.18–0.32 µs per step).
- **The golden traces still match.** Both changes touch existing lines, against the
  prediction of P2-D2 and ADR 0011, and all 60 traces are bit for bit as before.

**Claims.** Tests carry `@claim:<engine>/<id>` tags next to their `@concept:` tags. Each
tag's `claim()` records the measured error against the tolerance the test already asserted;
no tolerance or seed changed.

- **The 25 tests from thermo-explore** match the step 0 inventory once the tags are stripped.
- **Two new claims** cover classes that apply but had none, in `src/claims.test.ts` (not
  `claims/` as in section 1):
  - `heat-grid/material-properties` (reference data): copper, aluminium, water and air are
    within 5 % of Incropera's tables at 300 K.
  - `thermal-network/fourth-order` (convergence): measured order 4.06 and 4.03.
- **Totals.** Heat Grid has 15 claims and Thermal Network 9. Statistical claims apply to
  neither; reference data does not apply to Thermal Network.
- **`verification.json`** is written by each engine's `test` script
  ([`tools/verification.ts`](../tools/verification.ts)) and ships in the package. CI keeps it
  as an artifact.

**Model cards and bibliography.**

- **`MODEL.md` in each engine.** A test (`checkModelCard`, in verify) keeps each card in step
  with its manifest and tests: required sections, version, presets, claims and references.
- **[`bibliography/`](../bibliography/references.ts).** It has 11 entries:
  - 9 copied unchanged from thermo-explore;
  - 2 new, `patankar` and `hairer-norsett-wanner`, both books, so there is no DOI to check.

  `pnpm check:bibliography` (in `pnpm verify` and CI) checks that every citation resolves,
  that each engine cites at least two entries, and that every entry is cited.
  `pnpm check:references` is the copied Crossref DOI check, run by hand.

**Admission checklist** ([concept](concept.md#admission-criteria-definition-of-done-for-an-engine)):

| Item                             | Heat Grid                   | Thermal Network           |
| -------------------------------- | --------------------------- | ------------------------- |
| Pure and self-contained          | ✓ (layering and lint rules) | ✓                         |
| Manifest complete                | ✓ (1)                       | ✓ (1)                     |
| Conformance in Node and a worker | ✓                           | ✓ (inputs not applicable) |
| Claims dossier                   | ✓ 15 claims, 5 classes      | ✓ 9 claims, 4 classes     |
| Spike recorded                   | ✓ baseline and step 4       | ✓                         |
| Model card                       | ✓ 7 references              | ✓ 5 references            |
| Golden traces, 3 seeds           | ✓ 39 traces                 | ✓ 21 traces               |
| Gallery page builds              | ✓ 5 presets                 | ✓ 4 presets               |
| Physics review                   | ✓ approved 2026-12-12       | ✓ approved 2026-12-12     |

(1) Every observable, input and snapshot field declares a quantity or a dimension. Params with
units name a registry quantity. Mode params such as `scene`, `material`, `nx`, `boundary` and
`layout` are pure numbers, which v1's `ParamSpec` has no field to declare.

**For the physics review.**

- **Five of Heat Grid's materials are typical values, not claimed:** foam, wood, brick, glass
  and steel. Their properties vary by tens of percent between sources.
- **The two new bibliography entries** need their locators checked against the books.

### Step 5: gallery

- `apps/gallery`: an Astro site, one page per engine, generated from the manifest and
  `verification.json`. A page that cannot be generated fails the build. Hosting per P2-D8.

**Done (2026-12-11).** [ADR 0014](adr/0014-gallery.md) records the design, and
[`docs/deploy.md`](deploy.md) the deployment. The owner accepted both on the step 5 pull
request (section 7, item 8).

- **One template.** `apps/gallery` (`@simengr/gallery`, private) builds one page per engine
  package from a single template. `src/engines.ts` lists the packages, one line each, and a
  test checks that every package in `engines/` is there.
- **What a page shows.**
  - Datasheet: presets, params, inputs, observables, ledgers, envelope, cost, snapshot layout
    and references.
  - Verified: 15 of 15 claims and 10 of 10 checks for Heat Grid; 9 of 9 claims and 9 of 9
    applicable checks for Thermal Network.
  - Use it: a direct-use snippet for the first preset.
  - Changelog: no releases yet, and the golden traces with their digest.

  There is no live demo, as P2-D8 allows.

- **What fails the build.** A page that cannot be built fails it with every problem listed:
  - a missing required manifest field, or fewer than two presets;
  - anything `checkManifest` reports;
  - an unknown citation;
  - a package name or version that disagrees with the manifest;
  - a missing or stale `verification.json`.

  The site therefore builds after the tests, as `pnpm verify` and CI already order it.

- **Checks.**
  - 39 gallery tests, including one per required field per engine that removes the field.
  - Removing `model` from Heat Grid's real manifest makes `astro build` exit 1 with
    "the manifest has no model".
  - The snippets are type-checked against the real packages and run in the tests.
  - axe (WCAG 2 A and AA, best practice) finds no violations on any page, in light and dark.
    This was run by hand, not in CI.
- **Deploys.** CI uploads the built site and deploys it to the Cloudflare Pages project
  `simengr-gallery`, as thermo-explore does. The job skips itself until the
  `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets are added to this repository.
- **Layering.** A new dependency-cruiser rule stops any package or engine from importing an
  app. `pnpm check:deps` now also covers `apps/`.

### Step 6: release

- Dry run as in phase 1: pack everything, install the tarballs into a thermo-explore branch
  and run step 7 there.
- Then publish kernel 0.2.0, verify 0.2.0, heat-grid 0.1.0 and thermal-network 0.1.0 from CI.
- Before the dry run, make the engines publishable:
  - move their kernel peer range to `>=0.2.0 <1.0.0`, since they use v2 and
    `envelopeDiagnostics`; pnpm accepts it only once the workspace kernel is 0.2.0;
  - remove `private`, and add their changesets;
  - extend `pnpm check:pack` to `engines/`, including `verification.json` and `MODEL.md` in
    the tarballs.

**Done (2026-12-12).** The [dry run](spikes/phase2-dry-run.md) passed, and the release
workflow published the four packages when this step's pull request merged. All four are on npm
with provenance, and both engines, installed from npm, pass `checkManifest` from kernel 0.2.0.

- **Versions.**
  - Kernel and verify: one "minor" changeset each, run through `changeset version` in this
    step's pull request. That gives kernel 0.2.0 and verify 0.2.0, with their changelogs, and
    no pending changesets for the release workflow.
  - Equations has not changed since 0.1.1 and is not released. The same run leaves it and the
    engines at their versions, as ADR 0010 predicts.
  - `.changeset/config.json` no longer versions private packages, so the gallery is left alone.
    Without that, the kernel bump would have made it 0.0.1.
- **The engines.**
  - `private` is removed, and their kernel peer range is now `>=0.2.0 <1.0.0`.
  - Verify's range moves the same way, because the conformance entry point needs contract v2.
    ADR 0010 provides for raising a lower bound like this.
  - Changesets checks each range against the workspace kernel, so the ranges were raised only
    after `changeset version`.
  - Each engine's 0.1.0 has a hand-written `CHANGELOG.md`, as the phase 1 first releases did.
    A changeset would have released them as 0.2.0 or 0.1.1.
- **Pack check.** `pnpm check:pack` now covers `engines/`. Each engine tarball must ship
  `MODEL.md`, `CHANGELOG.md` and `verification/verification.json`. The check then runs each
  installed engine from plain Node:
  - its manifest passes `checkManifest` from the installed kernel;
  - every preset steps to numbers;
  - the shipped `verification.json` is for this version, with every claim passed;
  - the worker determinism check passes.

  Leaving `MODEL.md` out of Heat Grid's `files` fails it.

- **Dry run.** The four tarballs were installed into a local thermo-explore branch, and step 7
  was done there ([write-up](spikes/phase2-dry-run.md),
  [patch](spikes/phase2-step7-dry-run.patch)).
  - thermo-explore's `pnpm verify` passes, and so do its 94 end-to-end and axe tests.
  - The installed engines reproduce all 60 golden traces bit for bit.
  - The Verified panels have the same 124 tags with the same tests.
  - There are 132 more tests in total, all from the packages.
  - Two JS chunks grow by 5.1–5.3 KB gzipped each, from the engines' manifests.
  - Nothing in the packages had to change. Step 7 needs three small additions in
    thermo-explore, listed under step 7.
- **Publishing.**
  - On the merge, the release workflow finds no pending changesets. It publishes every version
    not yet on npm (kernel 0.2.0, verify 0.2.0, heat-grid 0.1.0, thermal-network 0.1.0), with
    provenance, then tags each one and creates a GitHub release.
  - The engines are new packages, so their first publish needs the `NPM_TOKEN` secret:
    trusted publishing can only be set up for a package that already exists. Switch to it,
    and delete the token, after this release.

### Step 7: switch thermo-explore to the engine packages

- `@thermo/core` depends on the two engine packages. `ENGINES` and the facade re-export them,
  and the moved files are deleted.
- The Verified panels already merge the reports of every `@simengr` dependency (phase 1,
  step 7), so the engine tests appear without new code. Check the counts.
- `pnpm check:simengr` still sees one version of each package. The kernel moves to 0.2.0
  everywhere at once.
- **Found in the step 6 dry run.** `@simengr/equations` moves to `^0.1.1`: 0.1.0's peer range
  rejects kernel 0.2.0. `tools/build-test-report.ts` gets two changes:
  - source links for tests under `engines/`, not just `packages/`;
  - `@claim:` tags stripped from the names it shows.

  [`phase2-step7-dry-run.patch`](spikes/phase2-step7-dry-run.patch) has all of it.

**Done (2026-12-12).** [thermo-explore#2](https://github.com/jarojune/thermo-explore/pull/2),
merged, applies the patch, deletes the four moved files and installs the packages from npm.

- `@thermo/core` depends on kernel `^0.2.0`, equations `^0.1.1`, heat-grid `^0.1.0` and
  thermal-network `^0.1.0`, and on verify `^0.2.0` for its tests. `check:simengr` finds one
  version of each.
- `ENGINES`, `ENGINE_IDS` and the engines module re-export the packages' engines, and no
  export is lost. The architecture doc says where the two engines now come from.
- thermo-explore's `pnpm verify` passes (core 549, runtime 41, ui 96 tests), and so do its 94
  end-to-end and axe tests.
- The Verified report has 1448 tests (1447 passed, 1 not applicable) from 61 files. Its 124
  tags each have the same number of tests as before the switch, and the tagged tests are the
  ones the dry run found.
- All 60 golden traces reproduce bit for bit with the engines installed from npm.

### Step 8: gate check and write-up

- Physics review by JRJune (P2-D10), recorded in each model card. The
  [review guide](phase2-physics-review.md) lists what to read, the claims with their measured
  errors, the points to judge and the references.
- **Review comments so far** (JRJune, 2026-12-12):
  - Heat Grid, `block-in-air`: say that the air only conducts, with no convection, which would
    be significant in the real world. Done in the preset's description, the model card's
    presets table, assumptions and known limitations, with a patch changeset for heat-grid.
- **Heat Grid: approved** by JRJune on 2026-12-12, version 0.1.0. The sign-off is in its model
  card and ships in heat-grid 0.1.1 with the `block-in-air` note.
- **Thermal Network: approved** by JRJune on 2026-12-12, version 0.1.0, with no changes asked
  for. The sign-off is in its model card and ships in thermal-network 0.1.1.
- **Release fix.** `changeset version` bumps only `package.json`, but an engine also names its
  version in its manifest and model card, and tests check all three. The Release PR for 0.1.1
  would have failed them. The release workflow now runs `pnpm version-packages`, which syncs
  the other two. A copy of the repository went through the whole release: the version step,
  then the tests, build and pack check, all passing.
- Run the gate checklist below. Record the results in `docs/spikes/phase2.md` and the
  decisions as ADRs.

**Done (2026-12-12).** Both engines are approved (below). The gate passes: the
[results](spikes/phase2.md) record each item, the admission checklist and thermo-explore's
numbers before and after. ADRs 0016 to 0019 record the decisions that had none: 0016 (P2-D1)
and 0019 (P2-D10) are accepted, as the owner decided them. The owner accepted 0017 (P2-D5,
P2-D6) and 0018 (P2-D9) on 2026-12-12; see answer 9.

---

## 4. Gate checklist

- [x] Every golden trace from step 0 is reproduced bit for bit by the published packages.
- [x] The engine test inventory matches step 0: all 25 tests exist and pass. Names differ
      only by added `@claim:` tags, and no tolerance or seed changed.
- [x] The conformance suite passes for both engines, in Node and in `worker_threads`.
- [x] Each fake engine that breaks a conformance rule fails exactly the matching check.
- [x] Every claim class that applies to each engine has at least one claim.
      `verification.json` ships in each package.
- [x] The admission checklist is ticked for both engines, physics review included.
- [x] Both gallery pages build from their manifests, each with at least two presets. Removing
      a required manifest field fails the build.
- [x] thermo-explore `pnpm verify` and end-to-end tests pass on the published packages.
      Verified panel counts and page sizes match the step 0 baseline, or the differences
      are explained.
- [x] ADRs for P2-D1 to P2-D11 are written.

---

## 5. Risks

| Risk                                                                                        | Mitigation                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Floating-point results differ between machines, so golden traces fail in CI but not locally | Besides arithmetic, both engines use `Math.sqrt`, which IEEE 754 defines exactly, and `Math.log`, which V8 computes with its own fdlibm port rather than the platform's C library. Everything else they call is exact (`abs`, `floor`, `ceil`, `round`, `min`, `max`). Pin Node 22.23. Record traces in CI as well as locally in step 0, and compare the two. |
| The no-allocation check is flaky (garbage collection timing)                                | Measure heap growth with `--expose-gc` and a forced collection before and after, over 10,000 steps, against a budget well above noise. Check the threshold on the fake engines first.                                                                                                                                                                         |
| Contract v2 is shaped by two simple engines and does not fit the stochastic ones            | Write each v2 type against the four phase 3 engines too, on paper, before releasing kernel 0.2.0 (step 1 review). Particle Lab's snapshot and Piston Lab's ledgers are the hardest cases.                                                                                                                                                                     |
| `@claim:` tags change test names, so name-based inventory checks see differences            | The inventory comparison strips `@claim:` tags, and everything else must match exactly.                                                                                                                                                                                                                                                                       |
| Kernel 0.2.0 must reach thermo-explore with no second copy                                  | Equations and verify already accept `>=0.1.0 <1.0.0` (ADR 0010), and thermo-explore's `check:simengr` fails on two versions.                                                                                                                                                                                                                                  |
| The Changesets option behind ADR 0010 is marked experimental                                | Pin Changesets. Re-run the `changeset version` simulation from ADR 0010 before each release that bumps the kernel.                                                                                                                                                                                                                                            |
| The physics review comes last and could hold up the release                                 | JRJune (P2-D10) reviews each model card and its claims as step 4 lands, so step 8 only records the sign-off.                                                                                                                                                                                                                                                  |

---

## 6. Out of scope

- The four stochastic engines, the headless error-bar estimator, and moving thermo-explore's
  runtime (phase 3).
- Batch sweeps, run records, restorable state, the CLI and JSON protocol, and hosts outside
  the browser (phase 4).
- Coupling engines (concept E9).
- Removing the inputs from params (P2-D3), and replacing `@concept:` tags in engine tests.
- A live demo on gallery pages (P2-D8).

## 7. Owner's answers

Answered on 2026-12-11: 1–3 on the pull request that proposed this plan, 4–6 during steps 1
and 2, 7 on the pull request for steps 3 and 4, and 8 on the pull request for step 5.
Answered on 2026-12-12: 9, during step 8.

1. **P2-D8, gallery.** A gallery without live demos is acceptable for phase 2. It is hosted
   on Cloudflare Pages.
2. **P2-D10, physics review.** JRJune reviews the physics of both engines, since it is their
   field.
3. **P2-D1 and P2-D4.** Confirmed: one package per engine (concept E2), and standard errors
   as paired `<key>.se` numbers (concept E8).

4. **P2-D2 and P2-D7.** ADRs 0011 (contract v2) and 0012 (snapshot layouts) accepted as
   written.
5. **The conformance suite.** ADR 0013 accepted, with its departures from the step 2 wording
   above.
6. **P2-D3, Thermal Network.** It declares no inputs in phase 2: its timestep depends on `G`,
   which an input cannot change. Heat Grid's four inputs stand.
7. **Step 4.** Accepted as they are:
   - presets in the manifest (the amendment to ADR 0011);
   - Heat Grid's envelope of 250–400 K, which bounds the inputs and the params `Thot` and
     `T0`;
   - Heat Grid's entropy bound of 0.5 × `SgenTotal`;
   - absolute bounds for both energy ledgers.

8. **Step 5.** ADR 0014 (the gallery) accepted as written. The Cloudflare secrets are added,
   so CI deploys the gallery.

9. **Step 8.** Both engines approved in the physics review (P2-D10). ADR 0017 accepted as
   written. ADR 0018 accepted without its statement that the physics reviewer checks book
   locators, since the books are not always available: an entry can instead be marked as
   needing checking (`needsChecking`).

No open questions remain for phase 2.
