# Pipe Network: model card

`@simengr/pipe-network` 0.1.0 · engine contract 2 · physics review: **pending**

Pipe Network computes the steady flows and heads in a network of water pipes: junctions that
draw water, reservoirs of fixed head that supply it, and pipes that lose head to friction. It
is stage 1 of EPANET's hydraulics (phase 5, step 5): the same equations, head-loss laws and
solver as OWA-EPANET 2.2, without tanks, pumps, valves or time patterns.

The network comes in as a model (ADR 0027): a JSON description checked against the schema in
the manifest ([`src/manifest.ts`](src/manifest.ts)), which also declares every observable,
both ledgers, the inputs, the per-element results, the verified envelope, the measured cost and
the references. This card explains them.

## Equations

A network of $n_j$ junctions, $n_r$ reservoirs and $n_p$ pipes. Pipe $k$ runs from node
$a(k)$ to node $b(k)$ and carries flow $Q_k$ (m³/s), positive from $a$ to $b$. At every
junction $i$, with demand $d_i$ (m³/s) and the input demand multiplier $m$:

$$\sum_{k:\,b(k)=i} Q_k - \sum_{k:\,a(k)=i} Q_k = m\,d_i \qquad \text{(flow balance)}$$

In every pipe the head $H$ (m) falls by the head lost to friction and fittings:

$$H_{a(k)} - H_{b(k)} = h_k(Q_k) \qquad \text{(head balance)}$$

so the losses round any loop add to zero. A reservoir's head is fixed: its given head, plus the
input `headShift` for the first reservoir.

The head-loss law is one for the whole network, from `@simengr/equations/models/head-loss` in
EPANET 2.2's forms (Rossman et al., Table 3.1), with $h$ in m and $Q$ in m³/s:

- **Hazen–Williams:** $h = r\,Q|Q|^{0.852}$, $r = 4.727\,L\,C^{-1.852}\,D^{-4.871}$ in EPANET's
  foot units, converted.
- **Darcy–Weisbach:** $h = f(\mathrm{Re}, \varepsilon/D)\,r\,Q|Q|$, $r = 8L/(\pi^2 g D^5)$, with
  EPANET's friction factor: $64/\mathrm{Re}$ below Re 2000, Swamee–Jain above 4000 and
  Dunlop's cubic between. Laminar flow is linear in $Q$.
- **Chezy–Manning:** $h = r\,Q|Q|$, $r = \left(4n/(1.49\,\pi D^2)\right)^2 (D/4)^{-1.333} L$ in
  EPANET's foot units, converted. EPANET's code (4.634 with 1.49) and its manual (4.66 with
  1.486) disagree; the functions follow the code.
- **Minor loss:** $h_m = K\,8Q|Q|/(\pi^2 g D^4)$, added to the pipe's friction loss.

The equations' coefficients use EPANET's own conversions ($g$ = 32.2 ft/s², 1 ft = 0.3048 m,
1 ft³ = 0.028317 m³) so that the engine can agree with OWA-EPANET to rounding. The equations
package claims these forms against the textbook ones and the manual's printed coefficients.

## Discretisation

The network is already discrete; the work is solving the nonlinear system. The engine ports
EPANET's global gradient algorithm (Todini and Pilati, 1988), as in OWA-EPANET 2.2's
`hydcoeffs.c` and `hydsolver.c`:

1. For every pipe, at its current flow, $P_k = 1/h_k'(Q_k)$ and $Y_k = h_k(Q_k)/h_k'(Q_k)$.
   Below a gradient of `RQTOL` = 10⁻⁷ ft/(ft³/s) a power law becomes the line
   $h = \mathrm{RQTOL}\cdot Q$, as EPANET does, so a pipe with no flow keeps a finite $P$.
2. Assemble the junctions' head system $A\,H = F$: $A_{ii} = \sum P_k$ over the pipes at $i$,
   $A_{ij} = -P_k$ for a pipe joining junctions $i$ and $j$, and $F$ the junction's flow excess
   plus the $Y$ terms and $P_k H_r$ for every reservoir neighbour.
3. Solve it with the kernel's sparse Cholesky (minimum-degree order and symbolic factorisation
   once in `init`; numeric factorisation and solve with no allocation).
4. Update each flow by $\Delta Q_k = Y_k - P_k(H_a - H_b)$.

**The datum.** The solve works with heads less the first reservoir's, and adds that head back for
the results. EPANET solves for the heads themselves. The solution is the same, but a head of
80 m is rounded to 10⁻¹⁴ m, which is too coarse when almost no water flows and the heads differ
by microns ([build notes](../../docs/spikes/pipe-network.md), sections 10 and 11).

Starting flows are EPANET's: a velocity of 1 ft/s in every pipe. After that each solve starts
from the last solution.

**Stopping.** The solve stops when both balances hold: every pipe's head imbalance
$|H_a - H_b - h_k(Q_k)|$ is at most `tol` times the head range (the highest node head less
the lowest), and every junction's flow imbalance is at most 10⁻¹³ of `flowRounding` (below).
The method keeps the flow balance to rounding at every iteration, so the head balance decides
when to stop. It stops at 200 iterations, EPANET's `MAXITER`, and reports `not-converged`.

This differs from EPANET's test, which is on the relative change in flow (`ACCURACY`, at least
10⁻⁵ from an .inp file). A residual test was chosen because it is what the ledgers state, and
because a pipe with no flow under a power law cannot meet a test on the flow change: its
$P \approx 9\times10^5$ m²/s turns rounding of 10⁻¹⁴ m in its end heads into 10⁻⁸ m³/s of flow,
so the flow change never falls below about 10⁻⁸ m³/s ([spike](../../docs/spikes/pipe-network.md)).

**Steps (P5-D7).** A step re-solves for the inputs in effect, starting from the last solution,
and advances time by a nominal 3600 s that only labels the step. With the inputs unchanged the
balances already hold, so a step does no iteration and changes nothing.

## Units

SI at every boundary: heads, elevations, lengths and diameters in m, flows and demands in m³/s,
Darcy–Weisbach roughness ε in m, viscosity in m²/s. Hazen–Williams C and Manning's n are as
usual (C dimensionless, n in s/m^⅓). Inside, the laws apply EPANET's coefficients through its
conversions, not exact SI ones; the difference is part of EPANET's model, and the engine keeps
it so that it agrees with EPANET.

## Assumptions

- Steady, incompressible flow of water at 20 °C (Darcy–Weisbach viscosity 1.1×10⁻⁵ ft²/s as
  EPANET's default, overridable per network).
- Pipes always flow full; demands are fixed (demand-driven analysis), whatever the pressure.
- Reservoirs are infinite sources at fixed head.
- One head-loss law for the whole network, as in an EPANET input file.
- Every junction reaches a reservoir through pipes; `init` refuses a network that does not, or
  whose pipes name an unknown node or join a node to itself.

## Inputs and envelope

The model is the network. Its schema allows 1–5000 junctions, 1–100 reservoirs and 1–10,000
pipes, with ids of 1–31 characters and no spaces or semicolons, as EPANET's. Elevations,
demands, lengths, diameters and roughnesses are SI numbers; `minorLoss` is optional.

| Key                | Meaning                                            | Range       | Default |
| ------------------ | -------------------------------------------------- | ----------- | ------- |
| `tol` (param)      | Head balance tolerance, relative to the head range | 10⁻¹²–10⁻⁶  | 10⁻¹⁰   |
| `demandMultiplier` | Multiplies every junction's demand                 | 0–3         | 1       |
| `headShift`        | Added to the first reservoir's head, m             | −50 to 50 m | 0       |

The verified envelope covers pipe diameters of 0.1–1 m and lengths of 1–15,000 m, which
`diagnostics` checks on the model. Its notes state the rest: stage 1 elements only; some water
must flow; C from 40 to 150, ε from 0.01 to 5 mm, n from 0.009 to 0.02, the ranges the
claims cover; networks up to a few thousand junctions, because the minimum-degree order costs
the square of the junctions in `init`.

`diagnostics` also reports `not-converged` (error) when the last solve hit the iteration limit
or a singular head system, and `negative-pressure` (warning) when a junction's head is below
its elevation.

## Ledgers

| Ledger         | Residual        | Class                                            | Closes to                            |
| -------------- | --------------- | ------------------------------------------------ | ------------------------------------ |
| `flow-balance` | `flowImbalance` | rounding, bound 10⁻¹³, scale `flowRounding`      | the largest junction imbalance, m³/s |
| `head-balance` | `headImbalance` | solver, bound 1 × `headRange` × `tol` (ADR 0028) | the largest pipe head imbalance, m   |

`flowRounding` is $\sum_k |Q_k| + 2\max(|H|)\sum_k P_k$, with $H$ from the datum: the flows' own
size, plus the flow that rounding in the heads moves through the pipes' conductances $P$. The
second term matters only for a pipe with almost no flow under a power law, where $P$ is about 10⁶
m²/s.

P5-D6 put both balances in the solver class. The flow balance closes to rounding instead: the
gradient method enforces it exactly at every iteration, as exactly as the head system is solved,
and over 450,000 random solves it never exceeded 8.8 units of rounding of `flowRounding`. A
rounding ledger states that more strongly. The bound 10⁻¹³ is about 450 units of rounding.

## Presets

| Preset            | Network          | What it shows                                                                 |
| ----------------- | ---------------- | ----------------------------------------------------------------------------- |
| `two-loops`       | `loop`           | Six junctions in two loops fed by one reservoir: the default                  |
| `balanced-bridge` | `bridge`         | A balanced Wheatstone bridge: the cross pipe carries no water                 |
| `two-reservoirs`  | `two-reservoirs` | Water runs from one reservoir to the other; a head shift of −15 m reverses it |

The examples also include `single-pipe`, `series` (Chezy–Manning, with a minor loss) and
`parallel` (Darcy–Weisbach, with a minor loss). EPANET's Net1, Net2 and Net3, reduced to stage
1, are in [`networks/`](networks) for the tests; [the reference README](reference/README.md)
lists what the reduction changed.

## Claims

Each claim is a test tagged `@claim:pipe-network/<id>`, in
[`src/claims.test.ts`](src/claims.test.ts). Its measured error and tolerance go to
`verification/verification.json`, which ships in the package.

| Class              | Claim             | Statement                                                                                                                                                                                       | Tolerance                  |
| ------------------ | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Exact              | `one-junction`    | Single pipe under each law, with a minor loss; series; parallel; a junction between two reservoirs, at peak demand and reversed: the head and every flow match bisection of the exact equations | 2 `tol` of the head range  |
| Exact              | `bridge-symmetry` | The balanced bridge's cross pipe carries no flow                                                                                                                                                | 8u (1/h′)(\|H₂\| + \|H₃\|) |
| Conservation       | `flow-balance`    | Every junction balances, and the reservoirs supply the demand, from the results arrays, over 211 networks                                                                                       | 10⁻¹³ of `flowRounding`    |
| Conservation       | `head-balance`    | Every pipe loses the head between its ends, by a head loss computed independently, over the same networks                                                                                       | `tol` of the head range    |
| Convergence        | `convergence`     | At `tol` = 10⁻⁶, 10⁻⁸ and 10⁻¹⁰, every head within 10 `tol` of the head range of the solution at 10⁻¹², in ≤ 30 iterations, over 300 random networks                                            | 10                         |
| Independent routes | `epanet`          | Heads and flows match OWA-EPANET 2.2 on the six examples, two input changes and Net1 to Net3                                                                                                    | 1 (ratio to the allowance) |
| Independent routes | `epanet-fill`     | The sparse factor of the head system has at most 10 % more entries than EPANET's, on every network with fill                                                                                    | 1.1                        |

How the tolerances were set:

- **`one-junction`.** The reference is bisection to the last bit on the junction's head, with
  each pipe's flow by bisection on $h(Q)$; flow errors are compared as head, $|\Delta Q|\,h'(Q)$.
  The solve stops at a head imbalance of `tol` of the head range; the factor 2 covers the flow
  balance's share. Measured: at most 2.8×10⁻¹¹ of the range (series), against 2×10⁻¹⁰.
- **`bridge-symmetry`.** By symmetry the cross pipe's flow is exactly zero. On the RQTOL line
  its $P$ is 9.3×10⁵ m²/s, so rounding $u = 2^{-53}$ in its end heads allows
  $8u\,P(|H_2| + |H_3|)$ = 1.1×10⁻⁷ m³/s. Measured 8.6×10⁻¹³ m³/s.
- **`head-balance`.** The tolerance is the solve's own stopping rule. The heads are measured from
  the datum: the drop between two heads of 80 m, read from the results, is itself rounded to
  about 10⁻¹⁴ m, which exceeds 10⁻¹⁰ of a head range below 0.1 mm.
- **`epanet`.** EPANET is built from a pinned commit and run to `HEADERROR` 10⁻⁹ m with
  `FLOWCHANGE` 0, then again one iteration short to record each element's last correction
  (the [reference README](reference/README.md) says how). For each head the allowance is
  $2(\delta_E + \delta) + 10^{-12}$ of the head range, where $\delta_E$ and $\delta$ are
  EPANET's and this engine's last corrections of that head; for each flow,
  $2(\delta_E + \delta) + \max_k 8u\,P_k(|H_a| + |H_b|) + 10^{-12}\sum|Q|$. Twice the corrections:
  where a power law's flow tends to zero, Newton converges linearly at rate about
  $1 - 1/1.852 = 0.46$, so the error left after a step is about 0.85 of the step. The $P$
  term is rounding in the heads, as for the bridge. It is the network's largest, not the
  pipe's own, because the flow balance is exact: an error in a pipe with no flow has to be
  carried by the pipes round it. It is 1.1×10⁻⁷ m³/s on the bridge and
  1.8×10⁻⁷ m³/s on Net3, which have pipes with no flow, and at most 10⁻¹² m³/s elsewhere.
  Measured: at most 0.5 of the allowance (the bridge), 0.37 on Net3, under 0.08 on all others;
  heads agree to 3.2×10⁻¹³ m on eight of the eleven cases, and to 2.8×10⁻⁸ m at worst (Net3).
- **`epanet-fill`.** The kernel's minimum-degree order is not EPANET's (EPANET's breaks ties
  differently). The factor has 48 entries below the diagonal against EPANET's 44 on Net2
  (+9 %), 177 against 169 on Net3 (+4.7 %), and the same on the loop and Net1. The margin of
  10 % is set from these; a larger factor costs only proportionally more time.
- **`convergence`.** The stopping test bounds the residual, not the error; the error is the
  residual times the network's conditioning. Over 1000 random networks the worst error was 1.08
  `tol` of the head range, at `tol` 10⁻⁶. The tolerance of 10 is not a bound: 13 of 1.2 million
  random networks exceeded it (known limitations). Flows are not claimed relative to $\sum|Q|$: a
  pipe near zero flow has an error up to 1600 `tol` of it, again its large $P$.

Classes that do not apply:

- **Statistical.** The engine is deterministic; nothing is sampled.
- **Reference data.** No measured flows or heads exist for these networks; the published
  results for Net1 to Net3 are EPANET's own, which `epanet` covers directly. The head-loss
  coefficients are claimed against the EPANET manual in `@simengr/equations`.

## Cost

Measured with `pnpm cost:engine pipe-network` on an Intel Core i9-14900HX laptop (32 logical
CPUs), Windows 11, Node 22.23.4, on 2026-12-18: **56–94 ns per pipe** for a step with the
inputs unchanged, which evaluates every head loss once and does no iteration.

A step after an input change re-solves: 140–184 ns per pipe per iteration, in 2–5 iterations.
Net3 (116 pipes, 91 junctions) re-solves in 65 µs after a change of demand multiplier.
`init` solves from EPANET's starting flows: 17 µs for the two-loop network, 247 µs for Net3.
`observe` takes 0.02 µs, and `snapshot` 0.6–1.0 µs on the presets' networks. The snapshot is for
drawing, in float32: where each node is, its head and pressure head, and each pipe's flow. For
numbers, read `results`, which are float64.

## Known limitations

- Stage 1 only: no tanks, pumps, valves, check valves, closed pipes, demand patterns, controls,
  emitters or pressure-driven demand. The benchmark networks were reduced to fit (pumps held
  as fixed-head reservoirs at their design head, tanks at their initial level), so they are
  EPANET's networks only in shape.
- Inputs are global: one demand multiplier and one reservoir's head. Per-element inputs and
  steps of varying length wait for stage 2 (P5-D7).
- No .inp reader in the engine (P5-D10): networks come as JSON. The dev-only converter in
  `tools/references/` reads .inp for the tests.
- A junction cut off from every reservoir is refused by `init`.
- The minimum-degree order costs the square of the junctions in `init`: networks of tens of
  thousands of junctions would take seconds to set up.
- **The `convergence` claim can fail on a badly conditioned network.** Over 1.2 million random
  networks at `tol` = 10⁻¹⁰, 13 had a head error above the claim's 10 `tol` of the head range, 33
  at most. They lose 44 m to 26 km of head through small pipes, and the errors are at most
  3.7×10⁻⁵ m. The claim passes at its own seed and failed at 1 of 200 random ones
  ([build notes](../../docs/spikes/pipe-network.md), section 11).
- Heads in the results are float64 values in m, so a head of 80 m carries rounding of 10⁻¹⁴ m
  however exactly the solve knew it. The flows keep their digits.

## References

From the shared bibliography ([`bibliography/references.ts`](../../bibliography/references.ts)):

- **todini-pilati-1988**: the global gradient algorithm the solver ports.
- **rossman-epanet-2-2** (§3, Table 3.1, §12): the network equations, the head-loss laws and
  their coefficients, and the hydraulic solver.
- **swamee-jain-1976**: the explicit friction factor of Darcy–Weisbach in turbulent flow.

The solver follows OWA-EPANET 2.2's source at commit `4d8d82d` (`hydcoeffs.c`, `hydsolver.c`,
`smatrix.c`), which is also the independent route of the `epanet` claim.

## Physics review

**Pending.** No review has been recorded for 0.1.0. JRJune, the owner, who has experience in pipe
flow analysis, will review it (2026-12-18). The `epanet` claim against OWA-EPANET is the
independent check of the solver (P4-D11). The
[reviewer's guide](../../docs/pipe-network-physics-review.md) lists what to read, every claim
with its measured error, and the points that need judgment.
