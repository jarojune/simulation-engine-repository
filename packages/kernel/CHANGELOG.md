# @simengr/kernel

## 0.4.1

### Patch Changes

- No change to the code or to any number. This version is published through npm trusted publishing,
  with no npm token, which npm needs to see once for each package before it will keep the setting.

## 0.4.0

### Minor Changes

- Exact maths, restorable state, structured models, and solvers for networks and beams (phases 4 to 6).

  - **Exact maths** (P4-D1). `exact` holds `exp`, `expm1`, `log`, `log1p`, `log10`, `pow`, `sin`,
    `cos`, `tan`, `acos`, `atan`, `atan2`, `sinh`, `cosh`, `tanh`, `asinh`, `atanh`, `cbrt` and
    `hypot`, computed from +, −, ×, ÷ and √ only (a port of fdlibm), so every JavaScript engine
    gives the same bits. The kernel's own numerics use it, the generator's `normal()` and
    `exponential()` included, so their results can differ from 0.3.0's in the last digits.
  - **Restorable state** (P4-D3). Contract v2 gains two optional members, `save` and `restore`,
    with the helpers `packState`, `StateReader` and `expectSize`. `rng.state()` now carries the
    normal deviate held by `normal()`, when there is one, as a fifth entry, and `rngFromState`
    reads it back and refuses a state that is not valid. Code that expects exactly four entries
    must allow five.
  - **Structured model input and per-element results** (ADR 0027), both optional:
    `manifest.modelInput`, a third argument to `init` and `restore`, `results(state)` with
    `manifest.results`, and `envelope.model`. Helpers: `prepareModel`, `checkModel`,
    `defaultModel`, `exampleModel`, `resultLengths`, a checker for a subset of JSON Schema
    (`checkJsonSchema`, `validateJson`) and JSON pointers.
  - **Solver ledgers** (ADR 0028): the tolerance class `solver`, for what an iterative solve leaves
    when it stops, and the diagnostic `not-converged`. The class is a new member of an exported
    union, so code that switches over every class needs a case for it.
  - **Steady engines** (ADR 0031): `steady: true` in a manifest says that time means nothing to the
    engine.
  - **Numerics**: a sparse Cholesky solver (`createSparseCholesky`, `minimumDegreeOrder`) with a
    dense one, and an eigensolver for natural frequencies and mode shapes (`generalizedEigen`,
    `symmetricEigen`).
  - **Quantities** for vibration, rotation, beams and pipe hydraulics, and the constant `k_HW`
    (Hazen–Williams, 0.849 m^0.37/s).

  `checkManifest` checks each addition. Every engine written for 0.3.0 still fits the contract.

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
