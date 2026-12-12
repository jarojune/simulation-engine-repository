# @simengr/thermal-network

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
