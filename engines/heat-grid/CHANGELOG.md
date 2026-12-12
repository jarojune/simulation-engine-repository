# @simengr/heat-grid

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
