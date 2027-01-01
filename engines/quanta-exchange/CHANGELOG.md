# @simengr/quanta-exchange

## 0.2.1

### Patch Changes

- No change to the code or to any number. This version is published through npm trusted publishing,
  with no npm token, which npm needs to see once for each package before it will keep the setting.

## 0.2.0

### Minor Changes

- The same bits in every JavaScript engine, and a state that can be saved.

  - **Exact maths** (P4-D1): the engine takes `exp`, `log`, `pow`, `sin` and their kin from the
    kernel's `exact` instead of from `Math`, so a run gives the same bits in Chromium and in Node.
    All 27 golden traces are unchanged.
  - **Claims re-verified**, all 11, at their fixed seeds and over 200 random seeds, with no
    tolerance, seed or statement changed: `boltzmann-entropy`, `ehrenfest-binomial`,
    `ehrenfest-mean`, `equal-likelihood`, `equal-temperatures`, `fluctuation-scaling`,
    `hop-symmetry`, `quanta-conservation`, `reservoir-boltzmann`, `second-law`,
    `separated-solids`. The owner confirmed the measured values on 2026-12-28 (P4-D9).
  - **`save` and `restore`** (P4-D3): a host can store a run and carry on from it bit for bit.

  Needs kernel 0.4.0 and equations 0.2.0.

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
