# Instructions for agents working in this repository

This file is for AI agents (and people) changing code or documents here. It covers the house
rules that every session would otherwise rediscover from the plans and ADRs. It does not
explain how to use the engines from another program; that comes later, generated from the
engines' manifests.

The repository holds physics simulation engines that any program can drive, each shipped with
evidence that its results are correct. Read these before changing anything substantial:

- [`README.md`](README.md): what is here and the status of each phase.
- [`docs/concept.md`](docs/concept.md): the design, the engine contract and the admission criteria.
- The current phase plan, `docs/phase-<n>-plan.md`. Its status line says which step is under
  way. Work belongs to a step of that plan.
- [`docs/adr/README.md`](docs/adr/README.md): every decision so far. If a rule below seems
  wrong, the ADR it comes from says why it exists.

The owner is JRJune (GitHub `jarojune`). Decisions are the owner's. Plans and ADRs propose; the
owner accepts.

## Layout

| Path                 | What it holds                                                                                |
| -------------------- | -------------------------------------------------------------------------------------------- |
| `packages/kernel`    | Engine contract (v1 and v2), units, quantities, constants, numerics, snapshot layouts        |
| `packages/equations` | The equation registry and analytic models                                                    |
| `packages/verify`    | Contract checks, the conformance suite (`@simengr/verify/conformance`), claim helpers, seeds |
| `packages/runtime`   | Engine driver, Web Worker host, `runUntil`, the Estimator (error bars)                       |
| `packages/protocol`  | The `simengr` CLI and its JSON protocol over stdio, Node only (ADR 0026)                     |
| `engines/<id>`       | One npm package per engine (ADR 0016)                                                        |
| `apps/gallery`       | Static site built from the engines' manifests and test reports (ADR 0014)                    |
| `clients/python`     | The Python client for the protocol and `replay.py`, standard library only (P4-D7)            |
| `bibliography/`      | The shared bibliography that manifests and model cards cite by key (ADR 0018)                |
| `tools/`             | Repository scripts: verification records, golden traces, cost, seed sweeps, release          |
| `docs/`              | Concept, phase plans, ADRs, spikes (measurements), physics review guides, explorations       |

## Commands

- `pnpm install`, then `pnpm verify` before every push. It runs lint, the Prettier check,
  typecheck, the layering rules, the bibliography check, the README's package versions, all
  tests, the build and the pack check. CI runs the same steps.
- `pnpm --filter @simengr/<name> test` runs one package's tests while working.
- `pnpm format` fixes formatting. Markdown is checked too, with `proseWrap: preserve`: wrap
  prose by hand at up to 100 columns (Prettier's `printWidth`), and let Prettier align tables.
- Golden traces are checked in CI against a checkout of thermo-explore (`pnpm golden`,
  `pnpm golden:phase3`). Don't regenerate them unless the current step says to.
- For a new engine (P4-D12): `pnpm new-engine <id> --title "…"` scaffolds it from the template
  engine; `pnpm golden:record <engine>` records its golden traces from this repository (and
  `--check` compares); `pnpm cost:engine <engine>` prints its manifest's `cost` block;
  `pnpm seed-sweep:engine <engine> --runs 200` checks its statistical claims at random bases.
- `pnpm test:python` runs the Python client's tests (`clients/python`, Python 3.9 or later)
  against `simengr serve` from source. CI runs it, and replays the browser's run records with
  `clients/python/replay.py`.
- `pnpm simengr <command>` runs the `simengr` CLI from source (`serve`, `list`, `replay`,
  `sweep`); [`docs/protocol.md`](docs/protocol.md) is its specification.
- `pnpm nightly:report --fetch` adds up the nightly random-seed runs GitHub keeps (P3-D8):
  each failing claim's failures against its designed rate. A failure's issue gives the command
  that reproduces it.
- `pnpm check:references` checks DOIs against Crossref. Cloud sessions can't reach Crossref,
  so say in the pull request that it still needs running, rather than skipping it silently.

## Code rules

These are enforced by ESLint and dependency-cruiser (`.dependency-cruiser.cjs`). Don't weaken
a rule to make a change pass.

- **Pure.** Code under `packages/*/src` and `engines/*/src` must not touch the DOM or schedule
  work (`window`, `document`, `setTimeout`, `setInterval`, `requestAnimationFrame`).
- **Seeded.** Never `Math.random`. Use a seeded `Rng` from the kernel's numerics, passed in.
- **Exact maths.** Take `exp`, `log`, `pow`, `sin`, `cos` and their kin from the kernel's `exact`
  (`import { exact } from '@simengr/kernel'`), never from `Math`, whose last bit differs between
  JavaScript engines (P4-D1). `**` only with the exponent 2. Tests may use `Math`: it is an
  independent check.
- **Layered.** The kernel depends on nothing. Equations, verify and runtime depend only on the
  kernel. Engines depend only on the kernel and equations. Engine tests may also use verify
  and runtime. The protocol depends on the kernel, the runtime and the engines. Nothing
  depends on `apps/` or on the protocol.
- **No runtime dependencies.** Package sources import no npm packages and no Node built-ins,
  so they run unchanged in Node, a Web Worker or a browser. Tests may, and so may verify's
  Node-only `conformance` and `seeds` entry points (ADR 0013), and `@simengr/protocol`, the
  CLI, which may use Node built-ins but no npm package, and which nothing may import (ADR
  0026). Dev dependencies are fine.
- **Import other packages by name** (`@simengr/kernel`), never by relative path across
  package folders.
- **SI at the boundary.** Params, inputs, timesteps and observables are SI values, each tied
  to a quantity id from the kernel's registry, or pure numbers with dimension `{}` where the
  model has no physical scale (Monte Carlo). A key that shares an id with a quantity but not
  its meaning says `keyIsQuantity: false`. Engines may use reduced units inside.
- **Allocation-free stepping.** The conformance suite allows 32 bytes per step, measured over
  10,000 steps (ADR 0013). Size buffers in `init`, not in `step`.

## Physics rules

These protect the evidence the packages publish. Breaking one silently is the worst mistake
possible here.

- **Never change a claim's tolerance, seed or statement, or a test's assertion, just to make
  it pass.** If physics or numerics changed, say so in the pull request and let the owner
  decide. Where the phase plan allows a change (P3-D10: a test that passes only at its seed),
  record the seed sweep's evidence in the plan, keep the test passing at its original seed,
  and flag it for the physics review.
- **A claim is a test whose name carries exactly one `@claim:<engine>/<id>` tag** (ADR 0017).
  A claim with a measured error calls `claim(ctx, { measured, tolerance })` from
  `@simengr/verify/conformance`; a statistical one also passes `statistical`. A pass/fail
  claim is the tagged test alone. One claim may span several tests, such as one per case of
  an `it.for` (not `it.each`, which passes no test context to `claim`). Keep any `@concept:`
  and `@eq:` tags that came from thermo-explore; its site counts them.
- **Every claim class that applies needs at least one claim**: conservation, convergence,
  exact or analytic limit, statistical, independent routes, reference data. A class that does
  not apply is named in the model card, with the reason.
- **Seeds go through `testSeed(n)`** from `@simengr/verify/seeds` in every test, so the same
  tests can run with random seeds (`SIMENGR_SEEDS=random`, with `SIMENGR_SEED_BASE` to repeat
  a run) (P3-D7).
- **A statistical claim states how often it may fail by chance**: at most 1 in 1,000 runs
  unless it declares its own rate (P3-D9). A sweep of 200 random seeds checks it.
- **Golden traces** change only in a minor (or major) release, and the changelog names the
  claims re-verified. A patch release must reproduce every trace of the version before it.
- **A change that alters an engine's numbers needs a new physics review** of the affected
  claims, recorded in the model card's "Physics review" section (ADR 0019). Flag it; don't
  record a review yourself.
- **Cite sources from `bibliography/references.ts` by key.** Each engine cites at least two.
  Mark a new entry `needsChecking` until it has been checked against the source.

## Anatomy of an engine package

Follow an existing engine (`engines/heat-grid` is the simplest). To build a new engine, follow
[`docs/engine-authoring.md`](docs/engine-authoring.md), which goes through every step:

- `src/<id>.ts`: the engine, a plain object implementing contract v2.
- `src/manifest.ts`: params, inputs, observables (each with a quantity id or a dimension),
  ledgers, snapshot layout, envelope, cost, references.
- `src/contract.test.ts`: the conformance suite and golden traces for the engine's cases.
- `src/cases.ts` and `src/cost.ts` (new engines): the golden cases and the unit of work a step
  does, for the tests and the tools only; the build leaves them out.
- Claims, in `src/claims.test.ts` or the engine's own test files.
- `MODEL.md`: the model card, with the same sections as Heat Grid's (equations,
  discretisation, units, assumptions, inputs and envelope, ledgers, presets, claims, cost,
  known limitations, references, physics review).
- `golden/`: recorded traces, written only by the golden tools (`pnpm golden:record` for a new
  engine, once its claims pass and before its physics review).
- `verification/`: generated by each package's `test` script and git-ignored. Never edit it.
- `package.json`: `exports` points at `src/` for the workspace; `publishConfig.exports` points
  at `dist/` for npm.

## Versions and releases

- Each package is versioned on its own with Changesets. Never edit a version number by hand.
- Add a changeset (`pnpm changeset`) with a change that should be released, **unless the
  current phase plan says changesets wait for its release step**. Phase plans often do this,
  so that no release opens before the contract settles.
- A new engine package stays `"private": true` until its phase's release step. The version
  sync, the bibliography check and the gallery skip private engines until then.
- Releases publish from CI: through npm trusted publishing, or, for a package's first version,
  with a short-lived token the owner provides (ADR 0001). Never publish from a session.

## Decisions and documents

- **ADRs are never edited to change a decision.** A new ADR supersedes or amends the old one
  (with an "Amends:" or "Superseded by" line), and the index in `docs/adr/README.md` records
  it. A detail that extends a decision without changing it is appended as a dated
  "Amendment" section, and the status line says so. Number ADRs in sequence.
- **Don't decide for the owner.** When a question is the owner's to answer, write it as an open
  question (in the plan, or as a "proposed" ADR) with a recommendation, and stop there. An
  ADR is "accepted" only after the owner has said so, and its status line says when.
- **Work follows the phase plan.** One step, or one part of a step, per pull request. Update
  the plan's status line when a step finishes, and record measurements in `docs/spikes/`.
  Evidence for a P3-D10 change goes in the plan, next to its step.
- **Keep the README and the concept current, in the same pull request.** A pull request that
  finishes a step, records an owner's decision or changes what a package holds also updates
  every place in [`README.md`](README.md) and [`docs/concept.md`](docs/concept.md) that states
  it: the README's status and package table; the concept's migration table, open decisions,
  repository tree and any section that describes the decision (determinism, run records, host
  modes, admission criteria). Each phase plan's gate checklist has an item for it.
  `pnpm check:readme`, part of `pnpm verify`, checks the README's package versions;
  `pnpm version-packages` rewrites them for a release.
- **Moving code from thermo-explore keeps its history** (ADR 0009): import it with
  `git filter-repo` as the plans describe, not by copying files. A pull request that carries
  imported history must be merged with a merge commit, never squashed or rebased; say so at
  the top of its description.
- **Writing style:** British spelling (organisation, behaviour). Plain words, short
  sentences, the point first. Every number comes with its unit and source.

## Git and pull requests

- Branch from `main`; never commit to `main` directly.
- Commit messages: a short imperative summary of the outcome (for example, "Put Monte Carlo
  and Quanta Exchange on contract v2 (phase 3, step 5)"), then a body saying what changed and
  why.
- Pull request descriptions summarise the change, list anything left for the owner (open
  questions, checks that couldn't run here), and say which plan step it belongs to.
- `pnpm verify` passes before you open or update a pull request.
