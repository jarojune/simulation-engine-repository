# Pipe Network physics review: a guide for the reviewer

This guide is for the physics review of `pipe-network`, stage 1 of the EPANET port
([phase 5 plan](phase-5-plan.md), step 5; [ADR 0019](adr/0019-physics-review.md)). It lists what
to read, in a suggested order, each claim with its measured error and tolerance, the points that
need an engineer's judgment, the references, and how to record the outcome.

The version to review is the 0.1.0 in this repository. It is not published, and will not be
until kernel 0.4.0 brings exact maths (P5-D3). The kernel's exact `pow` and logarithm will change
the last bits of some numbers, so the golden traces will be recorded again then; no claim's
tolerance depends on those bits. If anything the review covers changes before the release, I
will say so on the pull request and in this guide.

## Who reviews

Water distribution is outside the thermal physics the owner reviewed in phases 2 and 3. P4-D11
(an amendment to ADR 0019) therefore asks for a named outside specialist where one is available,
chosen by the owner, with the owner accepting the outcome. The plan asks for one in water
distribution, if the owner finds one. Whoever reviews, the engine already carries the
independent-routes claim P4-D11 requires, against OWA-EPANET 2.2.

**Open: the owner has not yet said who reviews.** The model card records the review, the
reviewer and the date once it is done.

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

| What                        | File                                                                                          |
| --------------------------- | --------------------------------------------------------------------------------------------- |
| **Model card** (start here) | [MODEL.md](../engines/pipe-network/MODEL.md)                                                  |
| The engine                  | [pipe-network.ts](../engines/pipe-network/src/pipe-network.ts)                                |
| The manifest                | [manifest.ts](../engines/pipe-network/src/manifest.ts)                                        |
| The example networks        | [examples.ts](../engines/pipe-network/src/examples.ts)                                        |
| The claims                  | [claims.test.ts](../engines/pipe-network/src/claims.test.ts)                                  |
| The head-loss laws          | [head-loss.ts](../packages/equations/src/models/head-loss.ts)                                 |
| EPANET's figures            | [reference/README.md](../engines/pipe-network/reference/README.md): how they were recorded    |
| Net1 to Net3, reduced       | [networks/](../engines/pipe-network/networks), and the changes listed in the reference README |
| Measurements and margins    | [build notes](spikes/pipe-network.md)                                                         |
| The live demo               | the gallery's Pipe Network page (`pnpm build`, then `pnpm --filter @simengr/gallery preview`) |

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

Measured at the default seeds on 2026-12-18. Ratio is measured ÷ tolerance. No claim is
statistical, so none has a designed failure rate; the claims over random networks draw them from
a seed. A sweep of 200 random seeds passed every claim at every seed except `convergence`, which
failed at 35 of them (point 1 below). Here u = 2⁻⁵³, and the head range is the highest node head
less the lowest.

| Claim             | Statement                                                                                                                                                                                      | Measured                                                                                   | Tolerance, and where it comes from                                                                                        | Ratio        |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `one-junction`    | One pipe under each law and with a minor loss, two in series, three in parallel, a junction between two reservoirs (also at peak demand and reversed): the head and every flow match bisection | at most 2.8 × 10⁻¹¹ of the head range (series)                                             | 2 × `tol` (10⁻¹⁰): the solve stops at a head imbalance of `tol`, and the factor 2 covers the flows' share                 | ≤ 0.14       |
| `bridge-symmetry` | The balanced bridge's cross pipe carries no flow                                                                                                                                               | 2.6 × 10⁻¹¹ m³/s                                                                           | 9 × 10⁻⁹ m³/s: 8u (1/h′)(\|H₂\| + \|H₃\|), the flow that rounding in the end heads drives through the pipe                | 0.003        |
| `flow-balance`    | Every junction balances and the reservoirs supply the demand, on 211 networks                                                                                                                  | 2.5 × 10⁻¹⁶ of `flowRounding`                                                              | 10⁻¹³, about 450 units of rounding on each side (2u); 1.05 was the worst of 6000 random solves                            | 0.003        |
| `head-balance`    | Every pipe loses the head between its ends, by a head loss computed in the test, on the same networks                                                                                          | 8.9 × 10⁻¹¹ of the head range                                                              | `tol` = 10⁻¹⁰, the stopping rule itself                                                                                   | 0.89         |
| `convergence`     | At `tol` = 10⁻⁶, 10⁻⁸ and 10⁻¹⁰, every head is within 10 `tol` of the head range of the solution at 10⁻¹², in at most 30 iterations, on 300 random networks                                    | 1.32, 0.84 and 0.58 × `tol` × head range                                                   | 10: the error is the residual times the network's conditioning, with room for networks worse conditioned than those drawn | 0.13 or less |
| `epanet`          | Heads and flows match OWA-EPANET 2.2 on the six examples, two input changes and Net1 to Net3                                                                                                   | 0.83 of the allowance (Net3), 0.50 (bridge), 0.32 (Net2), at most 0.013 on the other eight | 1: twice both solvers' last corrections, plus 8u(1/h′)(\|Hₐ\| + \|H_b\|) for a flow, plus 10⁻¹² of the network's scale    | 0.83         |
| `epanet-fill`     | The sparse factor of the head system has at most 10 % more entries than EPANET's                                                                                                               | 1.09 (Net2), 1.05 (Net3), 1 on the rest                                                    | 1.1, set from these measurements: a claim about cost, not physics                                                         | 0.99         |

In metres, the heads agree with EPANET to 3 × 10⁻¹³ m on seven of the eleven cases; the worst is
1.4 × 10⁻⁷ m, on Net3.

**Why `head-balance` sits at 0.89.** The tolerance is the rule the solve stops on, so a solve
that stops just inside it is expected: with 211 networks, some will. It cannot pass it.

## Points that need an engineer's judgment

1. **The `convergence` claim fails when almost no water flows.** It passes at its own seed and
   failed at 35 of 200 random ones. With one reservoir and a demand multiplier near zero the
   head range is tiny, and rounding in heads of about 80 m is more than 10 `tol` of it. The head
   errors are at most 4.5 × 10⁻⁹ m, and a few such networks end with `not-converged` (build
   notes, section 10). I recommend solving for heads measured from the first reservoir, which
   removed every failure found; the owner decides (plan, step 5). If that is adopted the
   engine's last bits change, and I will update this guide before you sign off.
2. **How independent is the EPANET claim?** The engine ports EPANET's algorithm and uses its
   coefficients, so `epanet` compares two implementations of one method: it would catch a
   mistake in the port, not one in EPANET. What does not rest on EPANET's algorithm is
   `one-junction` (bisection) and the two balances, which the tests compute from the heads and
   flows and the head-loss laws. A steady network with fixed demands has one solution, the one
   that meets both balances, so together they check the answer whatever the method. Does that
   satisfy P4-D11?
3. **EPANET's coefficients instead of exact SI.** The engine keeps EPANET's rounded constants
   (g = 32.2 ft/s², 1 ft³ = 0.028317 m³, 4.727 for Hazen–Williams, 4.634 with 1.49 for
   Chezy–Manning, where the manual prints 4.66 with 1.486) so that it agrees with EPANET to
   rounding. The differences are far below the uncertainty of any roughness. Is agreeing with
   EPANET the right choice for this engine, and does the card say it plainly enough?
4. **A pipe with no flow.** Below a head-loss gradient of 10⁻⁷ ft/(ft³/s) a power law becomes a
   straight line through zero, as in EPANET. The gradient is continuous where they meet; the
   head loss jumps by the factor 1.852 (or 2), at a head loss too small to matter. Is that
   acceptable, and stated well enough?
5. **The stopping rule.** The solve stops when every pipe's head imbalance is within `tol` of
   the head range, not on EPANET's relative flow change, which a pipe with no flow cannot meet.
   JRJune accepted this on 2026-12-18 (pull request 81). Is the head range the right scale? In a
   network with a steep main and a flat district, the flat part is held only to the steep
   part's scale; at the default 10⁻¹⁰ that is still 10⁻⁸ m in a range of 100 m.
6. **Errors in the flows.** The `convergence` claim is on heads only. A flow near zero can be
   wrong by up to about 1600 `tol` of Σ|Q| at `tol` = 10⁻⁶ (build notes, section 5). The card
   says so. Should the engine claim something about the flows, or narrow the range of `tol`?
7. **The flow balance as a rounding ledger.** P5-D6 expected a solver-class ledger; the method
   keeps the balance exact at every iteration, so it closes to rounding (accepted by JRJune on
   2026-12-18). The scale, `flowRounding`, adds 2 max|H| Σ 1/h′ to Σ|Q|. On the balanced bridge
   that term is 10⁷ m³/s, so the bound there allows 10⁻⁶ m³/s (the measured imbalance is
   3.5 × 10⁻¹¹ m³/s). Is that a fair scale, or should it be taken junction by junction?
8. **The `epanet` allowance.** It is twice both solvers' last corrections, because Newton's
   method converges linearly, at about 0.46 an iteration, where a power law's flow tends to
   zero. Is that argument sound? EPANET's last correction is the difference between its run and
   one an iteration shorter.
9. **Net1 to Net3, reduced.** Pumps and tanks became reservoirs at a fixed head (the reference
   README lists each change), so these are the published networks only in shape, and their
   numbers are not the published ones. Do they still test what a reader will assume from the
   names?
10. **Demand-driven analysis.** Demands are met whatever the pressure. A junction below zero
    pressure head gives a warning (`negative-pressure`), not an error, as in EPANET. Is a
    warning enough? Service needs a pressure well above zero; should the engine say anything
    about low but positive pressure, or leave that to the host?
11. **The envelope.** Diameters of 0.1 to 1 m and lengths of 1 to 15,000 m are checked by
    `diagnostics`; the roughness ranges (C from 40 to 150, ε from 0.01 to 5 mm, n from 0.009 to
    0.02) are stated in its notes only. Are they the right ranges, and should a roughness
    outside them raise a diagnostic too?
12. **Darcy–Weisbach and Chezy–Manning are barely compared with EPANET.** Net1 to Net3 and
    four of the six examples use Hazen–Williams. Darcy–Weisbach is compared with EPANET on
    three pipes (`parallel`), all turbulent, and Chezy–Manning on two (`series`). No laminar or
    transitional Darcy–Weisbach pipe is compared, although EPANET's cubic between Re 2000 and
    4000 (Dunlop's) is where a port could most easily go wrong. The balance claims do reach it:
    of 1000 random networks' pipes, about 1 in 70 under Darcy–Weisbach is laminar or
    transitional. I suggest recording Net1 to Net3 under the other two laws as well. Would you
    ask for that before the release?
13. **No flow at all.** With no demand and every reservoir at one head the head range is zero,
    so the solve reports `not-converged` although its heads are right. The card lists it as a
    limitation outside the envelope. Should it be fixed before the release?
14. **The reference-data class.** The card says it does not apply, because the published results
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

Tell me in chat or in a comment on the pull request. The outcome is one of three:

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
