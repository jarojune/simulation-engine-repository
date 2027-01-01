# ADR 0032: The kernel computes `exp`, `log`, `sin` and their kin itself

- **Status:** accepted by the owner: the exact functions on 2026-12-15 (P4-D1, P4-D10), the strict
  comparison on 2026-12-17 (P4-D8). Written down at phase 4's gate.
- **Date:** 2027-01-01
- **Implements:** [phase 4 plan](../phase-4-plan.md), steps 0 and 1

## Context

ECMAScript leaves the accuracy of `Math.exp`, `Math.log`, `Math.sin` and similar functions to each
implementation. Phase 3 found Chromium and Node differing in the last bit, so four engines gave
different numbers in the two. It promised determinism within one JavaScript engine and version only.
Phase 4's gate needs a run recorded in a browser to replay bit for bit behind another program.

Engines seldom call these functions while stepping: at most one `pow` a step, and a `log` about once
in 100 steps ([count](../spikes/phase4-maths-calls.md)).

## Decision

- **The kernel supplies them** as `exact` (`import { exact } from '@simengr/kernel'`), a port of
  fdlibm. It uses only `+`, `−`, `×`, `÷` and `sqrt`, which IEEE 754 requires every engine to round
  the same way.
- **Not correctly rounded functions**, the other candidate. Both gave the same bits everywhere at no
  measurable cost. The fdlibm port changed 3 of the 189 golden traces; the other changed 110
  ([measurements](../spikes/phase4-baseline/README.md)).
- **Everything uses them:** the kernel and its generator, the equations, verify and the engines. A
  lint rule forbids the approximated `Math` functions in package sources, and `**` with any exponent
  but 2. Tests may use `Math`, as an independent check.
- **Any difference fails** (P4-D8). The browser tests compare Chromium with Node for every preset
  and for random params, and Python replays the browser's records. Firefox and WebKit are not tested
  in CI, which installs only Chromium.
- **It waited for phase 3's 14 nightly runs** (P4-D10), so that those nights tested the code phase
  3's gate was about. Steps that changed no number did not wait.

## Consequences

- The same run record gives the same observables whatever the JavaScript engine, from kernel 0.4.0
  and the engine versions released with it. Earlier versions keep phase 3's narrower promise.
- 12 of 282 golden traces changed, in their last digits
  ([write-up](../spikes/phase4-exact-maths.md)). [ADR 0019](0019-physics-review.md)'s amendment says
  how such a change is reviewed.
- A new engine must take these functions from the kernel. If it needs one the kernel lacks, the
  function is added there, with its accuracy measured.
