# @simengr/equations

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
