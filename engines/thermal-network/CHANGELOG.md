# @simengr/thermal-network

## 0.2.1

### Patch Changes

- No change to the code or to any number. This version is published through npm trusted publishing,
  with no npm token, which npm needs to see once for each package before it will keep the setting.

## 0.2.0

### Minor Changes

- The same bits in every JavaScript engine, and a state that can be saved.

  - **Exact maths** (P4-D1): the engine takes `exp`, `log`, `pow`, `sin` and their kin from the
    kernel's `exact` instead of from `Math`, so a run gives the same bits in Chromium and in Node.
    All 21 golden traces are unchanged.
  - **Claims re-verified**, all 9, at their fixed seeds and over 200 random seeds, with no
    tolerance, seed or statement changed: `common-temperature`, `energy-conservation`,
    `equilibration-entropy`, `final-temperature`, `fourth-order`, `independent-integration`,
    `relaxation-time`, `second-law`, `thermometer`. The owner confirmed the measured values on
    2026-12-28 (P4-D9).
  - **`save` and `restore`** (P4-D3): a host can store a run and carry on from it bit for bit.

  Needs kernel 0.4.0.

## 0.1.2

### Patch Changes

- The manifest names the SI unit of `dU`, the energy residual: J, not m²·kg·s⁻². No number and no
  golden trace changes, and the manifest still passes `checkManifest` from kernel 0.2.0.

## 0.1.1

### Patch Changes

- 7c387ee: The model card records the physics review of 0.1.0: approved by JRJune on 2026-12-12, with no
  changes asked for. No number changed.

## 0.1.0

First release. The engine moved here from [thermo-explore](https://github.com/jarojune/thermo-explore)
(`packages/core` at `d6d551c`) with its git history and its tests. It reproduces all 21 golden
traces recorded from thermo-explore's own engine bit for bit.

- Up to three lumped bodies exchanging heat through contacts of one conductance, integrated
  with classical fourth-order Runge–Kutta.
- Engine contract v2: a manifest with observables, an energy ledger, a snapshot layout,
  measured cost, five references and four presets. It declares no live inputs: its timestep
  depends on `G`, which an input cannot change. `diagnostics` reports ledger drift.
- `MODEL.md`, the model card, and `verification/verification.json`, the record of the 9
  claims and 9 applicable conformance checks this version passed.
