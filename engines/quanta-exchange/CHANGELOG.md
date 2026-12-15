# @simengr/quanta-exchange

## 0.1.2

### Patch Changes

- 6347dbb: The model card's header line shows the physics review as approved with notes (JRJune,
  2026-12-14, version 0.1.0), as its "Physics review" section already did; 0.1.1 still said
  pending. No number changed.

## 0.1.1

### Patch Changes

- 08d10b3: The model card records the physics review of 0.1.0: approved with notes by JRJune on
  2026-12-14. No number changed.

## 0.1.0

First release. The engine moved here from
[thermo-explore](https://github.com/jarojune/thermo-explore) (`packages/core` at `4dedd6c`) with its
git history and its tests. It reproduces all 27 golden traces recorded from thermo-explore's own
engine bit for bit, and passes 14 claims and the conformance suite.

- Two Einstein solids sharing energy quanta, a small solid against a reservoir, or the
  Ehrenfest urn, with entropy counted from the multiplicities.
- Contact and the size of a quantum are live inputs.

On contract v2, with a manifest of its params, inputs, observables, ledgers, snapshot layout,
envelope, cost and references. Its model card, `MODEL.md`, ships with it.
