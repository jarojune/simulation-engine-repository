# ADR 0014: The gallery is a static site built from manifests, on Cloudflare Pages

- **Status:** accepted by the owner on 2026-12-11. The owner decided the scope and the host
  (P2-D8, plan section 7, item 1), and accepted the rest on the step 5 pull request. Amended
  for phase 3 on 2026-12-15: a live demo on every page (P3-D11, accepted by the owner on
  2026-12-12).
- **Date:** 2026-12-11
- **Implements:** [phase 2 plan](../phase-2-plan.md), step 5

## Context

The concept gives each engine a gallery page in five parts: a live demo, a datasheet, a
Verified section, a "Use it" section and a changelog
([concept](../concept.md#the-demonstration-gallery)). Most of a page is meant to come from the
manifest and the verification record, so a new engine gets a page without page-specific code.
If a page cannot be generated, the manifest is incomplete.

For phase 2 the owner accepted a gallery without live demos, hosted on Cloudflare Pages. A
live demo needs the worker host, which moves here in phase 3.

## Decision

- **`apps/gallery`**, a private workspace package (`@simengr/gallery`, never published), is
  an Astro site with static output. It uses thermo-explore's Astro and TypeScript versions
  (ADR 0007).
- **There is one page template.** `src/engines.ts` lists the engine packages, one line each.
  A test checks that every package in `engines/` is listed. Everything else comes from the
  package:
  - the v2 engine it exports, found among its exports;
  - its manifest and params;
  - `verification/verification.json`;
  - `CHANGELOG.md` and `golden/<id>.json`;
  - the shared bibliography, for the references.
- **A page has four parts:**
  - **Datasheet:** presets, params, inputs, observables, ledgers, envelope, cost, snapshot
    layout and references.
  - **Verified:** every claim with its status, measured error, tolerance and a link to its
    test at the tested commit, plus every conformance check.
  - **Use it:** install, and a snippet that runs the first preset directly.
  - **Changelog:** releases from `CHANGELOG.md`, and the golden traces with their digest.
- **A page that cannot be built fails the build.** `buildEnginePage` collects every problem
  and throws them together. The problems are:
  - a missing or mistyped required manifest field: `id`, `version`, `contract`, `model`,
    `observables`, `envelope`, `cost`, `references`, or `presets` with fewer than two;
  - anything `checkManifest` reports;
  - a citation missing from the bibliography;
  - a package name or version that disagrees with the manifest;
  - a `verification.json` that is missing, or that belongs to another engine or version.

  So the site builds only after the engines' tests have run. `pnpm verify` and CI already run
  them first.

- **The snippets are tested.** The gallery's tests type-check every generated snippet against
  the real packages with the TypeScript compiler, then run it.
- **Deploys come from CI,** as in thermo-explore's ADR 0002:
  - Cloudflare Pages project `simengr-gallery`, with `main` as production and a preview for
    every other branch;
  - the `deploy` job uploads the build that passed every check;
  - it skips itself until the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets
    exist ([deploy](../deploy.md));
  - Wrangler is pinned.
- **Layering:** a dependency-cruiser rule forbids any package or engine from importing an app.

## Consequences

- An engine is admitted only if its page builds (admission criteria). Since the page reads
  `verification.json`, the live gallery always shows the record of the build that is live.
- A claim that fails is shown as failed, not hidden. In CI a failing claim fails the tests
  before the gallery is built, so a deployed page never shows one.
- The datasheet gives a unit for each declaration:
  - a quantity's SI unit;
  - for a dimension-only declaration, its base units (`m·kg·s⁻³` for W/m), because a dimension
    cannot name a quantity (J/m and N share one);
  - for a param, its display unit, converted from SI.
- Adding a live demo in phase 3 adds a section to the same template; nothing per engine.
- Two repository secrets must be added before the first deploy. Until then CI passes and
  nothing is deployed.

## Amendment: a live demo on every page (2026-12-15)

P3-D11, accepted by the owner on 2026-12-12 and done in phase 3, step 7. A page now has a fifth
part:

- **Live demo,** built from the manifest alone (`apps/gallery/src/demo/spec.ts`):
  - the engine runs in a Web Worker through `@simengr/runtime`'s `SimHost` (ADR 0021), one
    worker serving all six engines;
  - controls for the params and live inputs, in each param's display unit, the presets, and a
    button for each action that takes no arguments;
  - readouts of every observable, with mean ± standard error from `Averages` for those
    declared `se: true`, and a strip chart of up to four of them;
  - a picture of each snapshot array whose size two params give (a grid: Heat Grid's field,
    the Ising lattice), drawn from the layout alone.

  Nothing in it is specific to one engine: thermo-explore's canvas views stay there.

- **A browser test** (`apps/gallery/e2e/worker.spec.ts`) runs each engine's presets through
  the built worker module, in a Chromium Web Worker and on the page's main thread, and
  requires every observable's bits and every snapshot's bytes to match. This is the browser
  check P2-D11 left for phase 3. The same runs in Node are compared and reported without
  failing, since V8's `Math` functions differ between Chromium and Node; the owner chose on
  2026-12-15 to promise determinism within one JavaScript engine and version for phase 3, and
  to decide deterministic maths at the start of phase 4.
