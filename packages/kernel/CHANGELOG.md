# @simengr/kernel

## 0.3.0

### Minor Changes

- Contract v2 for stochastic engines (phase 3).

  - `se: true` on an observable now means that averages of it carry block-averaged standard
    errors, reported as `<key>.se` by an estimator such as `@simengr/runtime`'s `Averages`.
    `observe` and `measure` return values only. A change in meaning, so a minor release; no
    published engine declared `se`.
  - New, all optional: `relevantWhen` on an observable (present only when the params make it
    relevant); `keyIsQuantity: false` on a measure whose key shares a quantity's id but not its
    meaning; `timeUnit` in the manifest (`'sweep'`, `'hop attempt'`) for engines whose time is
    not in seconds; `nanWhen` on an observable, for the params under which it is NaN by
    design; `note` on a ledger, a sentence qualifying its tolerance; and `unit` on a measure
    declared by dimension, its SI unit by name (J rather than m²·kg·s⁻²). `checkManifest`
    checks each.
  - The contract now says that `applyInputs` must be idempotent and that `snapshot` may reset
    render-only buffers.
  - `Xoshiro128.next()` allocates nothing in V8; it returns the same numbers.

  Every golden trace of Heat Grid and Thermal Network is unchanged.

## 0.2.0

### Minor Changes

- Engine contract v2 (ADR 0011). `EngineV2` extends the v1 `Engine` with a manifest of plain data: observables, inputs, ledgers, snapshot layout, verified envelope, measured cost, references and presets. `applyInputs` changes live inputs between steps, and `diagnostics` reports runs outside the envelope, ledger drift and heavy substepping. New helpers: `isEngineV2`, `defaultInputs`, `clampInputs`, `envelopeDiagnostics` and `checkManifest`. Snapshot layouts are declared as data, and `decodeSnapshot` reads any of them (ADR 0012). Nothing that existed in 0.1.0 changed.

## 0.1.0

First release. The code moved here from [thermo-explore](https://github.com/jarojune/thermo-explore)
(`packages/core` at `4d11e58`) with its git history and its tests; nothing in it behaves
differently.

- Units and dimensions, the quantity registry, physical constants, numerics, the equation
  format (`defineEquation`, `Equation`) and engine contract v1.
- Entry points: `@simengr/kernel`, and `@simengr/kernel/constants` for the constants as
  individual exports.
