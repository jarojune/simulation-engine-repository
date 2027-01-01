# @simengr/equations

## 0.2.1

### Patch Changes

- No change to the code or to any number. This version is published through npm trusted publishing,
  with no npm token, which npm needs to see once for each package before it will keep the setting.

## 0.2.0

### Minor Changes

- Head-loss laws for full pipes, and exact maths (phases 4 and 5).

  - **In the registry**, as toolkit equations: `reynolds-pipe`, `darcy-weisbach`,
    `laminar-friction-factor`, `hagen-poiseuille`, `colebrook-white`, `swamee-jain`,
    `hazen-williams`, `chezy-manning` and `minor-loss`.
  - **A new entry point, `@simengr/equations/models/head-loss`**: the laws as EPANET 2.2 computes
    them, with each head loss's gradient, allocation-free. Ten claims check them.
  - **Exact maths**: every equation and model takes `exp`, `log`, `pow`, `sin` and their kin from
    the kernel's `exact` instead of from `Math`, so results are the same bits in every JavaScript
    engine. They can differ from 0.1.1's in the last digits.

  Needs kernel 0.4.0.

## 0.1.1

### Patch Changes

- 0dd13e1: Accept any 0.x release of `@simengr/kernel` from 0.1.0 (`>=0.1.0 <1.0.0`) as the peer dependency, instead of only 0.1.x. A host can then upgrade the kernel to a new minor version without a second copy being installed.

## 0.1.0

First release. The code moved here from [thermo-explore](https://github.com/jarojune/thermo-explore)
(`packages/core` at `4d11e58`) with its git history and its tests; nothing in it behaves
differently.

- The equation registry (curriculum units 0–6) and the analytic models.
- Entry points: `@simengr/equations`; `@simengr/equations/real-fluids` for the water and
  R134a tables; `@simengr/equations/models/<name>` for each model's functions by name.
- The fluid tables cite CoolProp and the equations of state they follow.
