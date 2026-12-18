# ADR 0028: A ledger may close to an iterative solver's tolerance

- **Status:** accepted by the owner on 2026-12-18, as written. The owner decided the class with
  P5-D6 on 2026-12-17; this record settles how its bound is set.
- **Date:** 2026-12-18
- **Implements:** [phase 5 plan](../phase-5-plan.md), step 2 (P5-D6; gap G3 in the
  [gap register](../spikes/phase5-contract-gaps.md))
- **Amends:** [ADR 0011](0011-engine-contract-v2.md) (contract v2), by addition

## Context

A ledger states how closely a conserved total balances, and its tolerance has a class that says
where the residual comes from: `rounding` (zero up to floating-point rounding) or `order` (the
time integration's error, shrinking as dtᵒʳᵈᵉʳ). `pipe-network` solves for heads and flows by
Newton iteration and stops when the change falls below a tolerance, as EPANET does. Its flow
balance at each junction and its head balance round each loop then close to what the solve
leaves: neither rounding nor a power of dt. The same holds for any implicit solve:
`mechanism-lab`'s constraint drift, an implicit `batch-reactor`.

## Decision

- **A third member of `LedgerTolerance`:** `{ class: 'solver', bound, scale?, param? }`.
- **`bound`** is in the residual's unit, or relative to `scale` as in the other classes. It
  holds anywhere in the envelope, whenever the solve has converged.
- **`param`**, optional, names the param that sets the solver's convergence tolerance (EPANET's
  `ACCURACY`). The residual allowed is then `bound` times that param's value (and times
  `|scale|` if given), so the ledger follows the tolerance the host chose. `checkManifest`
  requires the param to exist and to be positive over its whole range. Without `param`, the
  tolerance is fixed inside the engine and `bound` alone applies.
- **The conformance suite** checks a solver ledger over random runs as it checks a `rounding`
  one, with the allowed residual computed as above (`allowedResidual` in verify). There is no
  convergence-in-dt check, since dt does not set the residual.
- **A new diagnostic code, `not-converged`**: the solve stopped (at its iteration limit, say)
  before reaching its tolerance. Then the ledger is not expected to close, and a host should
  say the result is unreliable. `pipe-network`'s go/no-go test in step 5 asks for a clear
  diagnostic in that case.
- **The gallery** shows the class in words: "solver tolerance: |residual| ≤ 10 × tol when the
  solve stops".

## Consequences

- `pipe-network` can state its flow and head balances as ledgers, with a bound tied to the
  tolerance a user sets, rather than as claims alone.
- The class says nothing about how the solve converges. A convergence claim (the residual
  shrinks as the tolerance does, the iteration count stays bounded) remains a claim of the
  engine's own, in the convergence class.
- Existing engines and hosts are unchanged: a host that switches on `class` meets a value it
  has not seen, so a host written before this record should show an unknown class as its
  bound alone. The gallery is updated with this record.

## Answered question

1. **Accept this record, with the bound tied to a param through `param`?** Recommendation: yes.
   **Answered (2026-12-18): yes, as written.**
   The alternative, a fixed bound only, would make a user who loosens the tolerance see a
   ledger that "drifts" when the engine is behaving as asked.
