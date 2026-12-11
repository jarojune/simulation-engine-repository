---
'@simengr/equations': patch
'@simengr/verify': patch
---

Accept any 0.x release of `@simengr/kernel` from 0.1.0 (`>=0.1.0 <1.0.0`) as the peer dependency, instead of only 0.1.x. A host can then upgrade the kernel to a new minor version without a second copy being installed.
