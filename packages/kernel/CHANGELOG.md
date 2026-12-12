# @simengr/kernel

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
