# ADR 0025: Engines may model mechanistic systems beyond physics, one domain at a time

- **Status:** accepted by the owner on 2026-12-16, option B, with each recommendation in
  "Questions for the owner"
- **Date:** 2026-12-16
- **Amends:** concept decision E1 (scope), and [ADR 0019](0019-physics-review.md) for the review
  of engines outside physics
- **Relates to:** [ADR 0015](0015-kernel-1-0-criteria.md), criterion 5

## Context

Concept decision E1 keeps the repository to "physics only at first (thermal, mechanical,
statistical)", with a contract "general enough to add other domains later". It does not say
when "later" is.

The [five-candidate exploration](../exploration-five-candidates.md) scored spatial epidemic
spread at 13 of 15, the same as most of tier 2 of
[the ranking](../exploration-candidate-ranking.md). It fits contract v2 unchanged: a grid of
fields, Heat Grid's diffusion operator, a population ledger, an exact final-size relation, an
analytic front speed and a statistical extinction claim. On 2026-12-16 the owner decided that
it stays out while E1 keeps to physics, and asked when the scope should widen.

Three things make the timing matter:

- **Kernel 1.0.** ADR 0015 holds 1.0 until other engine types have been checked against the
  contract on paper (criterion 5) and every gap found can be closed by additions (criterion 6).
  A domain added after 1.0 that needs a breaking change would need kernel 2.0.
- **Evidence.** The repository's value is that each engine ships evidence that it is correct.
  Outside physics, there are fewer conservation laws, parameters are usually estimated from
  data rather than measured constants, and results are easily read as forecasts.
- **Review.** ADR 0019, as amended for P4-D11, already covers physics outside the owner's
  field with a named specialist and a reference-implementation claim. Other domains are always
  outside it.

## Options

| Option                        | What it means                                                                                      | For                                                                      | Against                                                                   |
| ----------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| A. Physics until after 1.0    | E1 unchanged; reopen it once the kernel is 1.0                                                     | Phase 5 stays focused                                                    | A domain that needs a breaking contract change then waits for kernel 2.0  |
| **B. Widen now, with a gate** | E1 widens on acceptance; the first engine outside physics waits for the gate in the decision below | Domains are checked against the contract before 1.0; evidence rules stay | One more design question during phase 5                                   |
| C. Widen now, no gate         | Any mechanistic engine may enter phase 5 at once                                                   | Fastest                                                                  | The admission process has not yet run on a new engine, even a physics one |

Option B was recommended, and the owner chose it.

## Decision

1. **Scope.** The repository holds engines for _mechanistic_ models: a stated set of equations
   whose state evolves in time, deterministic or seeded, with parameters that mean something
   in the system modelled. Physics stays the core. Other domains (population dynamics and
   epidemiology, chemical kinetics outside thermal physics, ecology, and others) enter one
   domain at a time. Models fitted to data with no stated mechanism (statistical or machine
   learning models) and forecasting services are out of scope.
2. **The gate.** The first engine outside physics may enter only when both hold:
   - the first phase 5 engine (`vibration-lab`) has been admitted, so the admission process
     has run once on a new engine; and
   - its domain has a written exploration that checks it against the contract on paper (input,
     output, time stepping, ledgers and tolerances, coupling), as the EPANET exploration did. The
     exploration counts towards ADR 0015's criterion 5, and any gap it finds is closed by
     additions, or shown to be closable by them, before kernel 1.0.
3. **Evidence is the same.** Every claim class that applies needs a claim, and a class that
   does not apply is named in the model card with the reason, as now. An engine outside physics
   has at least one exact or analytic-limit claim and one ledger, or it is not admitted.
4. **Review.** An engine outside physics is reviewed as ADR 0019's amendment for physics
   outside the owner's field requires: a named specialist in the domain where one is available,
   the owner's acceptance, and an independent-routes claim against an established reference
   implementation in CI. The model card section keeps its name, "Physics review"; its text
   names the domain.
5. **Units.** SI at the boundary still holds. Quantities with no physical scale (population
   fractions, counts) use dimension `{}`, as Monte Carlo does; rates are per second. Each new
   quantity is registered in the kernel, which is a kernel minor release.
6. **Not a forecast.** The model card of an engine whose parameters are usually estimated from
   data says, under "Known limitations", that its claims verify the numerics against the model,
   not the model against the world, and that its results are not forecasts. The gallery page
   shows that statement beside the demo.

## Consequences

- **Concept E1** reads: "Physics first; other mechanistic domains one at a time, after the
  gate in ADR 0025". The concept's principle 7 ("verification by physics, not by snapshot")
  and the admission criteria keep their wording; "physics" there covers the engine's model.
- **Epidemic spread** becomes the likely first domain outside physics. Its exploration already
  exists in part (section 6 of the five-candidate exploration); a full domain exploration
  would follow the gate's second condition.
- **The ranking** ranks `epidemic-spread` at 13 (tier 2, 6=) instead of leaving it unranked.
- **ADR 0019** gains a dated amendment for point 4 (added 2026-12-16).
- **Nothing changes in code** until the first engine outside physics is built. The gallery's
  "not a forecast" statement is then a small addition to the page template.

## Questions for the owner (answered 2026-12-16)

1. **Option B?** Recommendation: yes. **Answer: yes.**
2. **Is "mechanistic models" the right boundary?** It admits epidemiology and kinetics and
   excludes models fitted to data. Recommendation: yes. **Answer: yes.**
3. **Is `vibration-lab`'s admission the right first condition,** or should the gate wait for
   kernel 1.0's other criteria too? Recommendation: `vibration-lab`, because waiting for 1.0
   is option A. **Answer: `vibration-lab`.**
