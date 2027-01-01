# @simengr/heat-grid

## 0.2.1

### Patch Changes

- No change to the code or to any number. This version is published through npm trusted publishing,
  with no npm token, which npm needs to see once for each package before it will keep the setting.

## 0.2.0

### Minor Changes

- The same bits in every JavaScript engine, and a state that can be saved.

  - **Exact maths** (P4-D1): the engine takes `exp`, `log`, `pow`, `sin` and their kin from the
    kernel's `exact` instead of from `Math`, so a run gives the same bits in Chromium and in Node.
    All 39 golden traces are unchanged.
  - **Claims re-verified**, all 15, at their fixed seeds and over 200 random seeds, with no
    tolerance, seed or statement changed: `energy-balance`, `energy-conservation`,
    `entropy-balance`, `entropy-ledger-order`, `entropy-map`, `gaussian-spread`, `held-edges`,
    `lumped-cooling`, `material-properties`, `parallel-resistance`, `second-law`, `second-order`,
    `series-resistance`, `slab-steady-state`, `steady-entropy-production`. The owner confirmed the
    measured values on 2026-12-28 (P4-D9).
  - **`save` and `restore`** (P4-D3): a host can store a run and carry on from it bit for bit.

  Needs kernel 0.4.0.

## 0.1.2

### Patch Changes

- The manifest names the SI unit of every value declared by its dimension: W/m for the heat
  flows, J/m for the heat totals and the energy balance, W/(m·K) and J/(m·K) for the entropy
  rates and totals. They showed in base units before (m·kg·s⁻³ for W/m). No number and no golden
  trace changes, and the manifest still passes `checkManifest` from kernel 0.2.0.

## 0.1.1

### Patch Changes

- c8b46f4: The model card records the physics review of 0.1.0: approved by JRJune on 2026-12-12. Its one
  comment is addressed here: the `block-in-air` preset and the model card say that the air
  around the block only conducts. The model has no convection inside the plate, which in a real
  room would carry heat away from the block much faster. No number changed.

## 0.1.0

First release. The engine moved here from [thermo-explore](https://github.com/jarojune/thermo-explore)
(`packages/core` at `d6d551c`) with its git history and its tests. It reproduces all 39 golden
traces recorded from thermo-explore's own engine bit for bit.

- Two-dimensional heat conduction in a plate of mixed materials, explicit and in flux form,
  with heaters, coolers, insulated, held or convective edges, painting and entropy
  bookkeeping.
- Engine contract v2: a manifest with observables, four live inputs (`Thot`, `Tcold`, `T0`,
  `hconv`), energy and entropy ledgers, a snapshot layout, a verified envelope of 250–400 K,
  measured cost, seven references and five presets. `diagnostics` reports runs outside the
  envelope, ledger drift and heavy substepping.
- `MODEL.md`, the model card, and `verification/verification.json`, the record of the 15
  claims and 10 conformance checks this version passed.
