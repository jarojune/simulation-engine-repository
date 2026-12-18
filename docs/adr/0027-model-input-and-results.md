# ADR 0027: An engine may take a structured model, checked against a schema, and return per-element results

- **Status:** accepted by the owner on 2026-12-18, as written, with the field named
  `modelInput`. The owner decided the shape with P5-D5 on 2026-12-17; this record settles the
  details step 0's [gap register](../spikes/phase5-contract-gaps.md) left open (G1, G2, G5, G6,
  G7).
- **Date:** 2026-12-18
- **Implements:** [phase 5 plan](../phase-5-plan.md), step 2 (P5-D5)
- **Amends:** [ADR 0011](0011-engine-contract-v2.md) (contract v2), by addition. Nothing in
  [ADR 0012](0012-snapshot-layouts.md) changes: snapshots stay float32, for display.

## Context

Every engine so far is set up by params alone: a short record of numbers with ranges. A water
network is not: it is a list of junctions, reservoirs and pipes, each with its own numbers, and
its size is the user's to choose. The EPANET exploration (section 4) found two things contract
v2 lacks for it, and the register found four that follow from them:

- **G1.** A structured model passed to `init`, beside the params.
- **G2.** Results per element, a number for each junction or pipe, in full precision. The
  snapshot is float32 and laid out for drawing; observables are scalars.
- **G5.** An envelope over the model's numbers, not only over params and inputs.
- **G6.** Valid random models for the conformance suite's random runs.
- **G7.** The model in run records, saved runs and the protocol, so that a run can be
  replayed and restored.

P5-D5 decided the shape: an optional third argument to `init`, a JSON Schema in the manifest
with named example models, and an optional `results(state)` returning float64 arrays keyed by
element kind. Step 0 found that the manifest's `model` field is already taken (it is the
model's one-line description), so the new field needs another name.

## Decision

### The model

- **`manifest.modelInput`**, optional: `{ description, schema, examples }`. `description` says
  what a model is in one line. `schema` is a JSON Schema, as data. `examples` are named models
  (`{ id, label, description?, model }`), at least one; **the first is the default**, which a
  host uses when it is given none.
- **The name `modelInput`.** Not `model`, which every manifest already uses for its
  description. Considered: `structure` (step 0's candidate; it says less about what the field
  is for), `network` (too narrow for a mechanism or a circuit), `schema` (names only one part).
  The owner may prefer another name; renaming it before release costs one search and replace.
- **The schema is a subset of JSON Schema (draft 2020-12)** that a small checker in the kernel
  understands: `type`, `properties`, `required`, `additionalProperties`, `items`, `minItems`,
  `maxItems`, the four numeric bounds, `minLength`, `maxLength`, `pattern`, `enum`, `const`,
  `anyOf`, and `$ref` to `#/$defs/<name>`. `checkManifest` refuses any other keyword, so a
  manifest cannot rely on a rule the checker would skip. The packages may not import a
  validator, and a schema written in the subset is still standard JSON Schema that any other
  language's validator reads.
- **`init(params, rng, model?)`.** The host checks the model against the schema, copies it and
  freezes the copy before `init` (`prepareModel` in the kernel does all three). A model that
  fails the schema is refused, with each problem at its JSON pointer; `init` never sees it. An
  engine without `modelInput` is called with two arguments, as before, and is never given a
  model.
- **The model is fixed for a run.** Params stay numbers, so `clampParams`, `reconfigure`,
  sweeps and inputs are unchanged. A different model is a new run, as the protocol's `open` is
  now.
- **Presets** name an example by id (`preset.model`); omitted, the first example. A sweep
  varies params over one model.
- **`restore(data, params, model?)`.** `save` writes the state, not the model. The host keeps
  the model beside the saved state and gives it back; `restore` throws if the data's sizes do
  not match it, as it does for params now.
- **`envelope.model`**, optional: ranges keyed by JSON pointer, with a segment `*` for every
  element of an array (the diameter of every pipe). `envelopeDiagnostics` takes the model as an
  optional fourth argument and reports each number outside its range by its concrete pointer.
  What a range cannot say (network size, no closed loop of pipes) goes in `envelope.notes`.
  `checkManifest` requires each pointer to reach a number in at least one example, to catch
  typos.

### Results

- **`results(state)`**, optional, returns `Record<string, Float64Array>`: SI values, keyed by
  element kind (`heads`, `flows`).
- **`manifest.results`** declares each array: its key, its quantity or dimension (as an
  observable does), and `of`, a JSON pointer to the model array whose elements it follows, in
  the model's order (`/junctions`). The array then has one number per element. Without `of`,
  the engine sizes the array itself (by a param, for a beam's modes) and its model card says
  how.
- **No allocation, no side effects.** `results` returns the same record and arrays on every
  call while the state lives: the engine sizes them in `init` and `step` keeps them current.
  Calling it changes nothing that `step`, `observe` or `snapshot` computes. A host may call it
  as often as it draws, so the conformance suite holds it to `step`'s budget of 32 bytes per
  call.
- **Snapshots are unchanged.** They stay float32 and laid out for drawing (ADR 0012). An
  engine with results may still have a snapshot.

### Checks

- **`checkManifest`** checks the schema against the subset, each example against the schema,
  example ids (lower-case words joined by hyphens, unique), presets' models, the envelope's
  pointers, each result's declaration and its `of` against every example, and that `results`
  exists exactly when results are declared.
- **The conformance suite** (`@simengr/verify/conformance`):
  - runs each preset at its model and each example no preset names, as its default cases;
  - checks every example model runs (`models`), and that `results` returns the declared
    arrays, each sized by its `of`, finite, the same arrays on every call, and without side
    effects (`results`);
  - compares results, bit for bit, wherever it compares observables: determinism, in-place
    param changes, inputs, and save and restore (which passes the model to `restore`);
  - measures `results`'s allocation beside `step`'s;
  - draws a model for each random run (G6): one of the examples, or, half the time, a model
    from a generator the engine supplies in a dev-only file, as it supplies `src/cases.ts`
    (`conformance(engine, { models })`). A generic generator from a JSON Schema would be far
    more work and would still produce networks no one would build.
- **Golden traces** hash the results at each checkpoint, for an engine that has them, and keep
  a case's model in the trace. Engines without results record exactly what they did before, so
  the six engines' traces do not move.

### Run records, saved runs and the protocol (G7)

These follow in the second part of step 2, by addition only:

- `simengr-run/1` gains an optional `model` field: the model the run used, or absent for the
  default example and for engines that take none. Phase 4's rule allows additions to the
  format.
- `SavedRun` gains `model`, and `EngineDriver` takes one when it is created or reset. It never
  changes during a run.
- The protocol's `open` and `restore` take an optional `model`; a model that fails the schema
  is an error reply naming the problems. `docs/protocol.md` says so, and the Python client
  passes a model through.
- A large network makes a large run record. The gallery's link limit (100,000 characters)
  already sends long records to a download.

## Consequences

- An engine with a network, a mechanism or a circuit can be described, checked and replayed
  without a contract change: every addition is optional, and the six engines, the template and
  every host written for contract v2 run unchanged.
- The kernel gains a JSON Schema checker of about 330 lines, with its tests. It covers only the
  subset; if an engine needs another keyword, adding it is a kernel minor and an amendment
  here.
- Results lead to new claims: `pipe-network`'s flow balance is checked on its results, at every
  junction.
- Results are float64, so a host that wants exact numbers per element reads them, not the
  snapshot. Run records do not store results: replaying the run reproduces them.

## Answered question

1. **Accept this record, with the field named `modelInput`?** Recommendation: yes.
   **Answered (2026-12-18): yes, as written.** The step's
   kernel and verify changes are built to it and pass; renaming the field now is cheap, and
   after the kernel's release it would be a breaking change.
