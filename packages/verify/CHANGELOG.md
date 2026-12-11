# @simengr/verify

## 0.1.1

### Patch Changes

- 0dd13e1: Accept any 0.x release of `@simengr/kernel` from 0.1.0 (`>=0.1.0 <1.0.0`) as the peer dependency, instead of only 0.1.x. A host can then upgrade the kernel to a new minor version without a second copy being installed.

## 0.1.0

First release. The code moved here from [thermo-explore](https://github.com/jarojune/thermo-explore)
(`packages/core` at `4d11e58`) with its git history and its tests; nothing in it behaves
differently.

- Equation contract checks: `checkExamples`, `checkRoundTrip`, `checkDimensions` and
  `checkEquationContracts`, with `sampleConsistent` and `drawFromRange`.
