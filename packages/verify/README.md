# @simengr/verify

Contract checks every equation must pass: worked examples, round trips between solvers,
and dimensional covariance. Install it as a dev dependency and call it from your tests.

```ts
import { checkDimensions, checkExamples, checkRoundTrip } from '@simengr/verify';
```

Takes `@simengr/kernel` as a peer dependency.

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).
The code comes from [thermo-explore](https://github.com/jarojune/thermo-explore); its
history was imported with it. Not yet published.

Licence: MIT.
