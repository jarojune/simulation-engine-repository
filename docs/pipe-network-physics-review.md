# Pipe Network physics review: a guide for the reviewer

This guide is for the physics review of `pipe-network`, stage 1 of the EPANET port
([phase 5 plan](phase-5-plan.md), step 5; [ADR 0019](adr/0019-physics-review.md)). It lists what
to read, in a suggested order, each claim with its measured error and tolerance, the points that
need an engineer's judgment, the references, and how to record the outcome.

The version reviewed is the 0.1.0 in this repository. It is not published, and will not be
until kernel 0.4.0 brings exact maths (P5-D3). The kernel's exact `pow` and logarithm arrived on
2026-12-28 and changed the last bits of some numbers, so 6 of the 27 golden traces were recorded
again; no claim's tolerance depends on those bits, and every claim passes
([the numbers](spikes/phase4-exact-maths.md)). If anything the review covers changes before the release, I
will say so on the pull request and in this guide.

## Who reviews

**JRJune, the owner, who has experience in pipe flow analysis** (named on 2026-12-18, pull
request 84). The plan had asked for an outside specialist in water distribution if the owner
found one (P4-D11, an amendment to ADR 0019). The engine also carries an independent-routes
claim, against OWA-EPANET 2.2. The model card records the review and its date once it is done.

## What the sign-off covers

- **The model card:** the equations, solver, assumptions, units, envelope and known limitations.
- **Each claim:** the statement is correct hydraulics, and the test measures what the claim says.
- **Each tolerance:** it comes from an error analysis, is tight enough to mean something and
  loose enough to be honest.
- **The classes that do not apply:** statistical (the engine draws no random numbers) and
  reference data (no measured heads or flows exist for these networks). The reviewer accepts or
  rejects each reason.

The head-loss laws themselves are claimed in `@simengr/equations`, against textbook forms and the
EPANET manual's printed coefficients (step 4). This review covers how the engine uses them.

## Where to read

| What                        | File                                                                                                                                                                                                                                                                 |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Model card** (start here) | [MODEL.md](../engines/pipe-network/MODEL.md)                                                                                                                                                                                                                         |
| The engine                  | [pipe-network.ts](../engines/pipe-network/src/pipe-network.ts)                                                                                                                                                                                                       |
| The manifest                | [manifest.ts](../engines/pipe-network/src/manifest.ts)                                                                                                                                                                                                               |
| The example networks        | [examples.ts](../engines/pipe-network/src/examples.ts)                                                                                                                                                                                                               |
| The claims                  | [claims.test.ts](../engines/pipe-network/src/claims.test.ts), [friction.test.ts](../engines/pipe-network/src/friction.test.ts), [robustness.test.ts](../engines/pipe-network/src/robustness.test.ts), [checker.test.ts](../engines/pipe-network/src/checker.test.ts) |
| The head-loss laws          | [head-loss.ts](../packages/equations/src/models/head-loss.ts)                                                                                                                                                                                                        |
| EPANET's figures            | [reference/README.md](../engines/pipe-network/reference/README.md): how they were recorded                                                                                                                                                                           |
| Net1 to Net3, modified      | [networks/](../engines/pipe-network/networks), and the changes listed in the reference README                                                                                                                                                                        |
| Measurements and margins    | [build notes](spikes/pipe-network.md)                                                                                                                                                                                                                                |
| The live demo               | the gallery's Pipe Network page (`pnpm build`, then `pnpm --filter @simengr/gallery preview`)                                                                                                                                                                        |

## A suggested order

1. The model card's **Equations** and **Assumptions**: steady flow in full pipes, fixed demands,
   one head-loss law for the whole network.
2. The live demo, for a feel of the three presets: raise the demand multiplier on the two loops
   and watch the lowest pressure head; set the head shift to −15 m on the two reservoirs and
   watch the flow reverse. An input takes effect at the next step, so press Play or Step.
3. **Discretisation**: the global gradient algorithm, EPANET's straight line near zero flow, and
   the stopping rule, which is not EPANET's.
4. The engine's `coefficients`, `balances`, `iterate` and `solve` (about 170 lines), to see that
   they are what the card states.
5. The claims, in the order of the table below, each with its error analysis in the model card.
6. The reference: how EPANET was built and run, and what was changed in Net1 to Net3.
7. The points for judgment below.

## Claims, measured errors and tolerances

Measured at the default seeds on 2026-12-19. Ratio is measured ÷ tolerance. The claims over
random networks draw them from a seed. A sweep of 200 random seeds passed every claim at every
seed. `convergence` declared that 1 run in 300 fails until 2026-12-21, when it was restated to
allow for rounding (below the table). Here u = 2⁻⁵³, and the head range is the highest node head less the
lowest. Claims marked "new" answer issue 86.

| Claim                                            | Statement                                                                                                                                                                                                                      | Measured                                                                                                                                                                | Tolerance, and where it comes from                                                                                                           | Ratio        |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `one-junction`                                   | One pipe under each law and with a minor loss, two in series, three in parallel, a junction between two reservoirs (also at peak demand and reversed): the head and every flow match bisection                                 | at most 2.8 × 10⁻¹¹ of the head range (series)                                                                                                                          | 2 × `tol` (10⁻¹⁰): the solve stops at a head imbalance of `tol`, and the factor 2 covers the flows' share                                    | ≤ 0.14       |
| `bridge-symmetry`                                | The balanced bridge's cross pipe carries no flow                                                                                                                                                                               | 8.6 × 10⁻¹³ m³/s                                                                                                                                                        | 1.1 × 10⁻⁷ m³/s: 8u (1/h′)(\|H₂\| + \|H₃\|), the flow that rounding in the end heads drives through the pipe                                 | 10⁻⁵         |
| `flow-balance`                                   | Every junction balances and the reservoirs supply the demand, on 211 networks                                                                                                                                                  | 1.3 × 10⁻¹⁶ of `flowRounding`                                                                                                                                           | 10⁻¹³, about 450 units of rounding on each side (2u); 8.8 was the worst of 450,000 random solves                                             | 0.001        |
| `head-balance`                                   | Every pipe loses the head between its ends, by a head loss computed in the test, on the same networks; heads measured from the datum                                                                                           | 8.9 × 10⁻¹¹ of the head range                                                                                                                                           | `tol` = 10⁻¹⁰, the stopping rule itself                                                                                                      | 0.89         |
| `convergence` (restated and approved 2026-12-21) | Empirical, on the six ill-conditioned and 300 random networks at `tol` = 10⁻⁶, 10⁻⁸ and 10⁻¹⁰: every datum-relative head within 10 `tol` × head range + ρ(test) + ρ(reference) of the solve at 10⁻¹², in at most 30 iterations | adjusted 1.32, 0.84 and 0.58 × `tol` × head range; raw 1.32, 0.84 and 39.4                                                                                              | 10: the stopping rule bounds the energy residual; ρ, the continuity correction estimate of each solve, allows for the continuity residual    | 0.13 or less |
| `epanet`                                         | Heads and flows match OWA-EPANET 2.2 on 45 cases: the six examples, two input changes, the modified Net1 to Net3, and 34 under the other two laws (new)                                                                        | 0.50 of the allowance (bridge), 0.37 (Net3), 0.08 (Net2), at most 0.015 on the other eight of the first eleven; at most 0.47 (Net3 under Chezy–Manning) on the new ones | 1: twice both solvers' last corrections, plus the network's largest 8u(1/h′)(\|Hₐ\| + \|H_b\|) for a flow, plus 10⁻¹² of the network's scale | 0.50         |
| `epanet-fill`                                    | The sparse factor of the head system has at most 10 % more entries than EPANET's                                                                                                                                               | 1.09 (Net2), 1.05 (Net3), 1 on the rest                                                                                                                                 | 1.1, set from these measurements: a claim about cost, not physics                                                                            | 0.99         |
| `darcy-weisbach` (new)                           | From Re 100 to 10⁷, at three viscosities and ε/D up to 0.05, every head is the loss of the law written independently                                                                                                           | 9 × 10⁻¹⁵, relative                                                                                                                                                     | 10⁻⁹: rounding in a loss of metres, with room                                                                                                | 10⁻⁵         |
| `laminar` (new)                                  | Laminar heads are Hagen–Poiseuille's, with exact SI constants                                                                                                                                                                  | 0.081 %                                                                                                                                                                 | 0.1 %: EPANET's g is 0.081 % high                                                                                                            | 0.81         |
| `turbulent` (new)                                | Turbulent heads match Colebrook–White, with exact SI constants, for ε/D ≤ 0.01                                                                                                                                                 | 3.0 %                                                                                                                                                                   | 3.6 %: Swamee–Jain's 3.5 % and EPANET's constants                                                                                            | 0.85         |
| `chezy-manning` (new)                            | Every head is the loss of the law written independently, and within 0.75 % of Manning's formula in SI                                                                                                                          | 7 × 10⁻¹⁶, relative                                                                                                                                                     | 10⁻⁹, as `darcy-weisbach`                                                                                                                    | 10⁻⁶         |
| `friction-networks` (new)                        | 300 random looped networks under each of the two laws meet the head balance by the law written independently                                                                                                                   | 9.8 × 10⁻¹¹ of the head range                                                                                                                                           | 1.01 `tol`: the stopping rule, and rounding in the second copy of the law                                                                    | 0.97         |
| `flow-accuracy` (new)                            | At each `tol`, every flow is within twice the last correction of the solution at 10⁻¹², on 406 networks                                                                                                                        | 0.12 of the bound; 4.4 × 10⁻¹⁰ m³/s at the default `tol`                                                                                                                | 1: an error is at most the last correction where Newton converges linearly, at the rate `newton-rate` measures                               | 0.12         |
| `newton-rate` (new)                              | Where a flow vanishes, it shrinks by 1 − 1/n an iteration                                                                                                                                                                      | 0.4600 and 0.5000, to 10⁻¹⁶                                                                                                                                             | 10⁻¹²                                                                                                                                        | 10⁻⁴         |
| `junction-balance` (new)                         | Every junction balances on its own flow, on 415 networks                                                                                                                                                                       | 0.024 of the allowance; 6.3 × 10⁻¹⁰ m³/s                                                                                                                                | 10⁻⁹ m³/s + 10⁻⁶ of the junction's through-flow                                                                                              | 0.02         |
| `near-zero-flow` (new)                           | Each side of the threshold, both directions, the head loss is the formula's                                                                                                                                                    | 7 × 10⁻¹⁵, relative                                                                                                                                                     | 2 `tol`                                                                                                                                      | 10⁻⁴         |
| `flow-reversal` (new)                            | Under each law, a flow that passes through zero and reverses matches bisection                                                                                                                                                 | 0.047 of the bound; 1.5 × 10⁻⁹ m³/s                                                                                                                                     | 1: the `flow-accuracy` bound plus bisection's rounding                                                                                       | 0.05         |
| `ill-conditioned` (new)                          | The six worst-conditioned networks of 600,000 converge                                                                                                                                                                         | 39 `tol`; 2.1 × 10⁻⁴ m in 90 km                                                                                                                                         | 100 `tol`: a regression limit, not a bound                                                                                                   | 0.39         |
| `contrast` (new)                                 | In 300 random trees, every head is the sum of its pipes' losses, with losses up to 3 × 10¹⁵ times apart                                                                                                                        | 0.997 of the bound                                                                                                                                                      | 1: `tol` a pipe, plus the head the reported imbalances cost. A true bound                                                                    | 0.997        |

**Changed after the review, and approved (2026-12-21).** `convergence` now allows for both
solves' continuity correction estimates and no longer declares a failure rate (JRJune's choice);
it is an empirical claim on its population. The input checker and the `continuity-correction`
warning were added at the same time. JRJune's review of [pull request
95](https://github.com/jarojune/simulation-engine-repository/pull/95) asked for seven changes
(CR-01 to CR-07); the [notes](spikes/pipe-network-input-checker.md) answer them, with the
comparison against 60-digit solutions in section 8. JRJune approved them once answered (see
[the outcome](#recording-the-outcome)). No head or flow the engine reports changed.

In metres, on the first eleven cases the heads agree with EPANET to 3.2 × 10⁻¹³ m on eight of the
eleven cases; the worst is 2.8 × 10⁻⁸ m, on Net3.

**Why `head-balance` sits at 0.89.** The tolerance is the rule the solve stops on, so a solve
that stops just inside it is expected: with 211 networks, some will. It cannot pass it.

## The first review (issue 86) and what changed

JRJune reviewed the engine on 2026-12-19 ([issue
86](https://github.com/jarojune/simulation-engine-repository/issues/86)). The release is
conditional on point 12 and on rerunning the full verification on the release candidate. The
solver itself did not change: every head, flow and observable in the earlier golden traces is the
same, bit for bit.

| #   | You asked                                                                                                  | What changed                                                                                                                                                                                                                                          |
| --- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Convergence: qualify the bound; add ill-conditioned cases                                                  | The factor 10 is now stated as typical, with its failure rate (1 run in 300). I looked for a property that would mark the bad networks and speed is not one. `ill-conditioned` keeps the six worst found.                                             |
| 2   | Independent verification: keep bisection and the balances; separate consistency from EPANET agreement      | Kept. The model card now separates the two kinds of evidence, and the twelve new claims use no EPANET solution.                                                                                                                                       |
| 3   | Constants and units: keep EPANET's; say that SI in and out still uses rounded constants                    | Kept. The card has a table of each constant and its effect on head loss.                                                                                                                                                                              |
| 4   | Near-zero flow: document the line as an approximation; test crossings, reversal, conservation, stability   | Done: `near-zero-flow`, `flow-reversal`, and sweeps of demand down to 10⁻¹⁴ and back. **Found:** at the threshold a loop has two solutions, which differ by about the threshold flow.                                                                 |
| 5   | Stopping criterion: keep the head range; test large contrasts                                              | Kept. `contrast`, and a looped district behind a main 1000 times steeper.                                                                                                                                                                             |
| 6   | Flow accuracy: absolute flow errors; near-zero tests                                                       | `flow-accuracy` gives a bound in m³/s that a host can read from `maxFlowChange`.                                                                                                                                                                      |
| 7   | Mass conservation: residuals for each junction; no percentage alone near zero                              | New result `imbalances`, diagnostic `junction-imbalance` and claim `junction-balance`, each with an absolute floor. **Found:** where heads span kilometres, a nearly still pipe can leave up to 7 × 10⁻⁶ m³/s, which the network-wide ledger accepts. |
| 8   | EPANET comparison: keep the allowance, as empirical; test ratios; look into each pipe's own                | Kept and labelled. `newton-rate` measures the ratio. An allowance for each pipe that follows rounding through the network held on every case at 0.58 or less, and is a candidate for a later version (build notes, section 12).                       |
| 9   | Benchmark networks: keep as regression cases; label and list changes                                       | The files are named "Net1, modified" and so on, and the reference README lists every change. A test checks both.                                                                                                                                      |
| 10  | Negative pressure: keep the warning; explain demand-driven; configurable threshold                         | Explained in the card and in the message itself. New param `servicePressure` (0 to 100 m, off by default) and diagnostic `low-pressure`.                                                                                                              |
| 11  | Operating ranges: document; roughness warnings; test limits                                                | Roughness, by law, and viscosity now warn as diameter and length do. Every limit is tested from both sides.                                                                                                                                           |
| 12  | **Friction laws (required)**: independent laminar, transitional and turbulent tests, near Re 2000 and 4000 | `darcy-weisbach`, `laminar`, `turbulent`, `chezy-manning` and `friction-networks`, and 34 new EPANET cases.                                                                                                                                           |

## Points that needed an engineer's judgment

JRJune considers these resolved (2026-12-19, see [the outcome](#recording-the-outcome)), so the
engine and its claims stay as they are on each point. They are kept as they were asked.

1. **Transitional flow.** There is no accepted law between Re 2000 and 4000, so the test checks
   that the engine has EPANET's interpolation exactly, not that the interpolation is right. The
   head loss there is an estimate. Is the card's wording enough, or should a pipe in that range
   raise a diagnostic?
2. **Roughness beyond Colebrook–White's range.** `turbulent` stops at ε/D = 0.01. The envelope
   allows 5 mm in a 0.1 m pipe, ε/D = 0.05, where Swamee–Jain is checked only against itself and
   EPANET. Should the envelope limit ε/D as well?
3. **`convergence` as a claim with a failure rate.** It is now declared to fail in 1 run in 300,
   at the measured rate. Tolerance, seed and test are unchanged. Do you accept that?
4. **The junction allowance.** 10⁻⁹ m³/s plus 10⁻⁶ of the junction's through-flow was set from
   measurements: every one of 720,000 random networks met it. Is it a sensible level for a
   warning?
5. **The reference-data class.** The card says it does not apply, because the published results
   for Net1 to Net3 are EPANET's own. Do you know of measured heads and flows from a real
   network, or a laboratory loop, that a claim should use?

## References

| Key                  | Locator            | Cited for                                                      | Checked?                                                                                                        |
| -------------------- | ------------------ | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `todini-pilati-1988` | the chapter        | The global gradient algorithm                                  | Not yet: written from memory, with the editors, volume and pages unchecked (`needsChecking`)                    |
| `rossman-epanet-2-2` | §3, Table 3.1, §12 | The network equations, the head-loss laws and the solver       | Partly: Table 3.1 and §13.2 against the copy JRJune supplied; §12 and the author list not yet (`needsChecking`) |
| `swamee-jain-1976`   | the paper          | The explicit friction factor of Darcy–Weisbach, turbulent flow | Partly: the DOI's metadata against Crossref; the paper has not been read (`needsChecking`)                      |

The reviewer may know a better source for the gradient algorithm that is easier to obtain than
the 1988 chapter.

## Recording the outcome

**Outcome (2026-12-19): approved.** JRJune wrote in the project's chat: "With the review comments
addressed, the physics review can be marked as approved. The points needing engineers judgments
are considered resolved, and all gaps are addressed with adjudication of the physics review
comments." The model card's "Physics review" section records it. The release still needs the full
verification on the release candidate.

**Outcome of the second review (2026-12-21): approved.** After the seven changes (CR-01 to
CR-07) to the restated `convergence`, the `continuity-correction` warning and the input checker
were answered in pull request 95, JRJune asked in the project's chat (2026-12-21) to "Mark my physics review approval of the PR". The model card records it.

For a later review, tell me in chat or in a comment on the pull request. The outcome is one of
three:

- **Approved.**
- **Approved with notes:** notes to record, with no change needed before the release.
- **Changes needed:** say which claims, tolerances or text.

The owner then records it in the model card's "Physics review" section and its header line, for
example:

> Reviewed by <name> (<expertise>) on <date>, version 0.1.0; accepted by JRJune on <date>.
> Approved. Notes: …

Before the first release any change is free: a tolerance, a claim or the card's text changes in
this repository, and the golden traces are recorded again if the numbers move (P4-D12).

## Running the claims yourself (optional)

From a checkout of this repository, with Node 22 and pnpm 10:

```bash
pnpm install
pnpm --filter @simengr/pipe-network test
```

The run writes `engines/pipe-network/verification/verification.json` with every claim's measured
error. To run with other random networks:

```bash
SIMENGR_SEEDS=random SIMENGR_SEED_BASE=42 pnpm --filter @simengr/pipe-network test
```

Recording EPANET's figures again needs a C compiler;
[reference/README.md](../engines/pipe-network/reference/README.md) gives the command.
