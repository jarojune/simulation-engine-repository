# ADR 0031: A manifest may say that time means nothing to its engine

- **Status:** accepted by the owner on 2026-12-22, as written. The owner had accepted the direction
  with P6-D3 (the phase 6 plan, accepted the same day); this record settles the details.
- **Date:** 2026-12-22
- **Implements:** [phase 6 plan](../phase-6-plan.md), step 2 (P6-D3); part of gap G11 in the
  [gap register](../spikes/phase5-contract-gaps.md)
- **Amends:** [ADR 0011](0011-engine-contract-v2.md) (contract v2), by addition

## Context

Some engines give results that are not in time. `torsional-modes` will report the natural
frequencies of a shaft line and its forced response. Its step has nothing to advance: it evaluates
the model for the params and inputs in effect. P5-D7 and P6-D3 settled that such an engine uses
the ordinary contract, with no `solve` entry point.

A host cannot tell. It shows a play button that changes nothing but `t`, draws flat charts against
time and averages a constant. Nothing checks, either, that an engine described as steady really
is.

## Decision

**`steady?: true`, a new optional manifest field.** It says that time means nothing to the
engine: a step evaluates it for the params, inputs and model in effect. Repeating the step with
those unchanged changes nothing but `t`, bit for bit, whatever its `dt`. An engine without the
field runs in time, as every engine does today.

### What a host does with it

- It takes **one step after each change** of a param or input, and after an action or a reset.
  Any `dt` in the range [ADR 0029](0029-steps-of-varying-length.md) allows will do.
- It offers no play button, charts nothing against time and averages nothing.
- A host that does not know the field still gets correct results. It only repeats steps that
  change nothing.

The gallery does this for its demo, its datasheet and its usage snippets.

### What the manifest may not say as well

`checkManifest` refuses a steady engine that declares:

- `timeUnit`, since its steps count nothing;
- an observable that is not `instant`, since a tally or an interval average needs time;
- `se` on an observable, since there is nothing to average;
- a ledger of class `order`, since there is no timestep for its error to depend on. `rounding`
  and `solver` ledgers are allowed: a flow balance closes in a steady engine too.

Each of these can be loosened later without breaking an engine.

### What the conformance suite checks

`checkSteady` runs for engines that declare `steady`, over random params, inputs and models. Two
copies of a run get the same settings. One takes a single step; the other goes on to repeat it at
`dt` and half of `dt`. It then does the same after a change of inputs. At each stage the two must
have the same observables and snapshot, apart from `t`, and the same `results`, bit for bit. The
random generator must not have been drawn from.

It does not check that a result is independent of the path that led to it. A solver that starts
from its last answer may give other last digits after a different history, within its tolerance.
Replays are unaffected, since a run record holds the history. An engine that solves this way says
so in its model card.

### What a steady engine should not report

**Work done by the last step.** An iteration count falls to zero when the step is repeated, so it
changes when nothing has. Such an engine reports the work of the last evaluation that had any to
do, or leaves the count out.

## Which engines it fits

- **`torsional-modes`** will be the first.
- **`beam` is not steady.** It vibrates in time. Its modes come from `init` and `reconfigure`
  and are reported through `results`, which needs no flag.
- **`pipe-network` stays as it is**, for two reasons. Its 0.1.0 is a release candidate waiting for
  re-verification, and its stage 2 (tanks, pumps, patterns) runs in time. It was still a useful
  test. Over 200 random runs, `checkSteady` fails on it only because the observable `iterations`
  reports the last step's work. With `iterations` and `maxFlowChange` left out, 2,000 random runs
  of 20 repeated steps each agree bit for bit.

## Consequences

- No existing engine, golden trace, run record or verification record changes. The suite registers
  the new check only for engines that declare the field.
- The evidence so far is a small test engine in verify (a cantilever's tip deflection), with
  broken variants that the check must catch, and a trial of the gallery's demo with `pipe-network`
  marked steady for the occasion. No published engine uses the field yet, so G11 stays argued
  until `beam` and `torsional-modes` are built.
- Steady engines couple like any other ([ADR 0030](0030-coupling-engines-in-the-runtime.md)).
- The kernel and verify each get a minor at the next release.

## Considered

- **A `solve` entry point.** A second way to run an engine, which the driver, the worker, run
  records, sweeps and the protocol would each have to learn. One step does the same.
- **Letting hosts work it out**, by stepping twice and comparing. A run in time that has settled
  would look the same.
- **A `kind` field with several values.** Only this one distinction has a use today. A field that
  is `true` or absent can sit beside another later.

## Answered question

1. **Accept this record as written?** Recommendation: yes. It adds one optional field, changes no
   existing engine, and `torsional-modes` (step 4) needs it. **Answered (2026-12-22): yes, as
   written.**
