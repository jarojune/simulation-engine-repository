# Pipe Network: model card

`@simengr/pipe-network` 0.1.1 · engine contract 2 · physics review: **approved** (JRJune,
2026-12-19, version 0.1.0)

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
   $h = \mathrm{RQTOL}\cdot Q$, as EPANET does, so a pipe with no flow keeps a finite $P$. This is
   a numerical approximation, not hydraulics: see "Almost no flow" below.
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

**Almost no flow.** The line is there because a power law's gradient vanishes with the flow.
Where it takes over, at $Q_0 = (\mathrm{RQTOL}/(n r))^{1/(n-1)}$, the gradient is continuous but
the head loss is not: the line's is n = 1.852 or 2 times the law's. In a pipe 500 m long $Q_0$ is
10⁻¹³ to 10⁻⁸ m³/s for diameters of 0.1 to 0.5 m; at the envelope's extreme, 1 m wide and 1 m
long, it is 4×10⁻⁴ m³/s. The jump in head is never more than 4×10⁻¹⁰ m. So two pipes in a loop
can share a flow near $Q_0$ in more than one way, and the solve may settle on either; the two
differ by about $Q_0$. Darcy–Weisbach needs no line: laminar flow is already linear.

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

**So SI in and SI out does not mean exact SI constants inside.** The rounded constants, and what
each does to a head loss at a given flow:

| Constant in EPANET                | Exact or textbook value     | Effect on the head loss                        |
| --------------------------------- | --------------------------- | ---------------------------------------------- |
| g = 32.2 ft/s² (9.81456 m/s²)     | 9.80665 m/s²                | −0.081 % (Darcy–Weisbach), less (minor losses) |
| 1 ft³ = 0.028317 m³               | 0.0283168466 m³             | −0.001 %                                       |
| 4.727 (Hazen–Williams, feet)      | 0.849 C R^0.63 S^0.54 in SI | within 0.25 % in speed, C from 60 to 150       |
| 1.49 and exponent 1.333 (Manning) | 1.486 and 4/3               | within 0.75 %                                  |

All are far below the uncertainty of a pipe's roughness. The claims `laminar`, `turbulent` and
`chezy-manning` compare the engine with exact SI constants; the others use EPANET's.

## Assumptions

- Steady, incompressible flow of water at 20 °C (Darcy–Weisbach viscosity 1.1×10⁻⁵ ft²/s as
  EPANET's default, overridable per network).
- Pipes always flow full; demands are fixed (demand-driven analysis) and reported as met, whatever
  the pressure.
- Reservoirs are infinite sources at fixed head.
- One head-loss law for the whole network, as in an EPANET input file.
- Every junction reaches a reservoir through pipes; `init` refuses a network that does not, or
  whose pipes name an unknown node or join a node to itself.

## Inputs and envelope

The model is the network. Its schema allows 1–5000 junctions, 1–100 reservoirs and 1–10,000
pipes, with ids of 1–31 characters and no spaces or semicolons, as EPANET's. Elevations,
demands, lengths, diameters and roughnesses are SI numbers; `minorLoss` is optional.

| Key                       | Meaning                                                                 | Range       | Default |
| ------------------------- | ----------------------------------------------------------------------- | ----------- | ------- |
| `tol` (param)             | Head balance tolerance, relative to the head range                      | 10⁻¹²–10⁻⁶  | 10⁻¹⁰   |
| `demandMultiplier`        | Multiplies every junction's demand                                      | 0–3         | 1       |
| `headShift`               | Added to the first reservoir's head, m                                  | −50 to 50 m | 0       |
| `servicePressure` (param) | Pressure head below which `low-pressure` is reported, m; 0 for no check | 0–100 m     | 0       |

The verified envelope, which `diagnostics` checks on the model, pipe by pipe. A value outside it
gives an `out-of-envelope` warning; tests check every limit from both sides.

| Quantity                        | Verified range       | Checked against                       |
| ------------------------------- | -------------------- | ------------------------------------- |
| Diameter                        | 0.1–1 m              | EPANET, random networks and trees     |
| Length                          | 1–15,000 m           | EPANET (Net1 to Net3), random trees   |
| Hazen–Williams C                | 40–150               | EPANET, random networks               |
| Darcy–Weisbach ε                | 0.01–5 mm            | EPANET, the law written independently |
| Manning's n                     | 0.009–0.02 s/m^⅓     | EPANET, the law written independently |
| Viscosity (Darcy–Weisbach only) | 3×10⁻⁷–1.8×10⁻⁶ m²/s | EPANET, Hagen–Poiseuille              |

Its notes state the rest: stage 1 elements only; some water must flow; Darcy–Weisbach from Re 100
to 10⁷; networks up to a few thousand junctions, because the minimum-degree order costs the
square of the junctions in `init`.

`diagnostics` also reports:

- `not-converged` (error): the last solve hit the iteration limit or a singular head system.
- `continuity-correction` (warning, key `tol`): the continuity correction estimate (below)
  exceeds the convergence accuracy target, 10 `tol` of the head range, both given in metres:
  reducing `tol` may not improve accuracy in proportion. Also reported, with the same code, when
  the estimate is unavailable. None of the presets or benchmark networks is warned at the
  default `tol`; at 10⁻¹², Net3 and the bridge are, and 1 random network in 256.
- `junction-imbalance` (warning): a junction is out of balance by more than 10⁻⁹ m³/s plus 10⁻⁶
  of the flow through it. The result `imbalances` gives every junction's. The absolute part is
  there because a percentage means nothing where almost no water flows.
- `negative-pressure` (warning): a junction's head is below its elevation.
- `low-pressure` (warning): a junction's pressure head is below `servicePressure`. The host sets
  that threshold, because service standards differ; by default there is none.

**`init` refuses a network with structural problems**, listing every one with a code and a JSON
pointer: two nodes or two pipes with one id, a pipe whose end is no node or that starts and ends
at the same node, and a junction that reaches no reservoir. Hosts can run the same check before a
run with `checkNetwork`. It reports the structural problems it can assess; it does not promise
that an accepted network can be solved numerically, nor that it is physically adequate. Sizes
are not checked there: a pipe narrow enough to overflow its head loss passes, and its solve ends
in `not-converged`.

**The continuity correction estimate.** After each solve the engine computes
$\rho = \max|A^{-1}e|$, with $A$ the linearised head matrix at the final flows and $e$ the result
`imbalances`: the head change, in metres, that would remove the junction imbalances to first
order. It is an empirical estimate of the head error the continuity residual leaves, not a
bound, and it leaves out the energy residual's share. In the networks studied that residual is
mostly rounding, where a nearly still pipe meets a stiff one; there, against exact solutions, ρ
matches the error closely ([notes](../../docs/spikes/pipe-network-input-checker.md), section 8).

**Demands are reported as met whatever the pressure.** The analysis is demand-driven: a solution
with low or negative pressure still has `supply` equal to `demand`, though the real network would
deliver less. The two pressure warnings are the only sign.

## Ledgers

| Ledger         | Residual        | Class                                            | Closes to                            |
| -------------- | --------------- | ------------------------------------------------ | ------------------------------------ |
| `flow-balance` | `flowImbalance` | rounding, bound 10⁻¹³, scale `flowRounding`      | the largest junction imbalance, m³/s |
| `head-balance` | `headImbalance` | solver, bound 1 × `headRange` × `tol` (ADR 0028) | the largest pipe head imbalance, m   |

`flowRounding` is $\sum_k |Q_k| + 2\max(|H|)\sum_k P_k$, with $H$ from the datum: the flows' own
size, plus the flow that rounding in the heads moves through the pipes' conductances $P$. The
second term matters only for a pipe with almost no flow under a power law, where $P$ is about 10⁶
m²/s.

`flowImbalance` is the largest at any one junction, never a sum, so errors at two junctions
cannot cancel. But its scale is the whole network's, and one nearly still pipe makes that scale
large: on the balanced bridge the ledger would accept 10⁻⁶ m³/s at a junction. The claim
`junction-balance` and the diagnostic `junction-imbalance` hold each junction to its own flow
instead.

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
1, are in [`networks/`](networks) for the tests. They are modified and labelled so; [the
reference README](reference/README.md) lists every change.

## Claims

Each claim is a test tagged `@claim:pipe-network/<id>`, in
[`src/claims.test.ts`](src/claims.test.ts), [`src/friction.test.ts`](src/friction.test.ts) or
[`src/robustness.test.ts`](src/robustness.test.ts). Its measured error and tolerance go to
`verification/verification.json`, which ships in the package.

| Class              | Claim               | Statement                                                                                                                                                                                                                                                    | Tolerance                                                        |
| ------------------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| Exact              | `one-junction`      | Single pipe under each law, with a minor loss; series; parallel; a junction between two reservoirs, at peak demand and reversed: the head and every flow match bisection of the exact equations                                                              | 2 `tol` of the head range                                        |
| Exact              | `bridge-symmetry`   | The balanced bridge's cross pipe carries no flow                                                                                                                                                                                                             | 8u (1/h′)(\|H₂\| + \|H₃\|)                                       |
| Exact              | `laminar`           | Laminar heads are Hagen–Poiseuille's, $h = 128\nu LQ/(\pi g D^4)$, with exact SI constants, at three viscosities                                                                                                                                             | 0.1 %                                                            |
| Exact              | `near-zero-flow`    | Each side of the RQTOL threshold, from 10⁻⁶ to 10⁶ times its flow and in both directions, the head loss is the formula's                                                                                                                                     | 2 `tol`, relative                                                |
| Exact              | `flow-reversal`     | Under each law, a flow that passes through zero and reverses matches bisection within 10⁻⁸ to 1 m of the turning point                                                                                                                                       | 1 (ratio to the `flow-accuracy` bound plus bisection's rounding) |
| Exact              | `contrast`          | In 300 random trees over the whole range of sizes, every head is the sum of its pipes' losses                                                                                                                                                                | 1 (ratio to a bound: `tol` a pipe, plus the reported imbalances) |
| Conservation       | `junction-balance`  | Every junction balances on its own flow, from the results arrays, over 415 networks                                                                                                                                                                          | 10⁻⁹ m³/s + 10⁻⁶ of its through-flow                             |
| Conservation       | `friction-networks` | As `head-balance`, over 300 random looped networks under each of Darcy–Weisbach (more than half of the pipes laminar, a tenth transitional) and Chezy–Manning, by laws written without this repository's                                                     | 1.01 `tol` of the head range                                     |
| Conservation       | `flow-balance`      | Every junction balances, and the reservoirs supply the demand, from the results arrays, over 211 networks                                                                                                                                                    | 10⁻¹³ of `flowRounding`                                          |
| Conservation       | `head-balance`      | Every pipe loses the head between its ends, by a head loss computed independently, over the same networks                                                                                                                                                    | `tol` of the head range                                          |
| Convergence        | `convergence`       | Empirical, on the six ill-conditioned and 300 random networks at `tol` = 10⁻⁶, 10⁻⁸ and 10⁻¹⁰: every datum-relative head within 10 `tol` × head range + ρ(test) + ρ(reference) of the solve at 10⁻¹², in ≤ 30 iterations; raw discrepancy reported beside it | 10                                                               |
| Convergence        | `ill-conditioned`   | The six worst-conditioned networks of 600,000 still converge, to 100 `tol` of the head range                                                                                                                                                                 | 100                                                              |
| Convergence        | `flow-accuracy`     | At each of the three `tol`, every flow within twice `maxFlowChange` of the solution at 10⁻¹², in m³/s, over 406 networks                                                                                                                                     | 1 (ratio to that plus rounding)                                  |
| Convergence        | `newton-rate`       | In a pipe whose flow vanishes, the flow shrinks by 1 − 1/n an iteration: 0.4600 or 0.5                                                                                                                                                                       | 10⁻¹²                                                            |
| Independent routes | `darcy-weisbach`    | From Re 100 to 10⁷, at three viscosities and ε/D up to 0.05, every head is the loss of the law written independently                                                                                                                                         | 10⁻⁹, relative                                                   |
| Independent routes | `turbulent`         | Turbulent heads match Colebrook–White, with exact SI constants, for ε/D ≤ 0.01                                                                                                                                                                               | 3.6 %                                                            |
| Independent routes | `chezy-manning`     | Every head is the loss of the law written independently, and within 0.75 % of Manning's formula in SI                                                                                                                                                        | 10⁻⁹, relative                                                   |
| Independent routes | `epanet`            | Heads and flows match OWA-EPANET 2.2 on 45 cases: the six examples, two input changes, the modified Net1 to Net3, and 34 under the other two laws                                                                                                            | 1 (ratio to the allowance)                                       |
| Independent routes | `epanet-fill`       | The sparse factor of the head system has at most 10 % more entries than EPANET's, on every network with fill                                                                                                                                                 | 1.1                                                              |

**Two kinds of evidence.** `epanet` and `epanet-fill` show agreement with EPANET: the engine
ports its method and constants, so they would catch a mistake in the port, not one in EPANET.
Every other claim shows that a solution is hydraulically consistent (it meets both balances and
the head-loss law, or an exact solution) without using EPANET at all. A steady network with fixed
demands has one solution, so a consistent one is the right one for these equations. Neither kind
says that the equations fit a given real network.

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
- **The allowance is empirical.** It is kept for 0.1.0, but it was built from how these solvers
  behave, not derived as a bound. Two parts now have evidence: the factor 2 (`newton-rate`
  measures the rate it rests on) and the rounding term, which a derived allowance for each pipe
  could replace ([build notes](../../docs/spikes/pipe-network.md), section 12).
- **`darcy-weisbach`, `laminar`, `turbulent`, `friction-networks`.** The tests write the law
  again from its textbook parts. Laminar flow has an exact solution and turbulent flow an
  accepted formula, Colebrook–White, which Swamee–Jain follows to 3.5 % for ε/D ≤ 0.01. Between
  Re 2000 and 4000 there is no accepted law, because real flow there is intermittent. The test
  therefore checks that the engine has the one cubic that meets both neighbours in value and
  slope, and that head loss rises through it without a jump, so that a solution stays unique.
  Measured: 9×10⁻¹⁵ relative over 308 pipes (92 laminar, 112 transitional, 104 turbulent); 0.081
  % from Hagen–Poiseuille, all of it EPANET's g; 3.0 % from Colebrook–White.
- **`flow-accuracy`.** Head accuracy does not carry over to single flows, so this claim is in
  m³/s. Where Newton's method converges linearly, at 1 − 1/n an iteration, the error left is at
  most the last correction; elsewhere far less. Over some 2 million random networks the error was
  at most 0.56 of the last correction at `tol` = 10⁻¹⁰, and 1.36 at looser `tol`, against the 2
  claimed. The largest errors in the claim's run: 1.3×10⁻⁵ m³/s at `tol` 10⁻⁶, 4.8×10⁻⁸ at 10⁻⁸
  and 4.4×10⁻¹⁰ at the default 10⁻¹⁰.
- **`junction-balance`.** Over the same networks the largest imbalance was 2.4×10⁻⁸ m³/s, where
  heads spanned tens of km; 10⁻⁹ m³/s + 10⁻⁶ of the through-flow held on every one.
- **`contrast`.** In a tree the flows follow from the demands, so the heads are known exactly,
  and a pipe's flow error is the sum of the imbalances beyond it. The tolerance is therefore a
  true bound, and the measured 0.997 is not a narrow pass. It also shows why the imbalances are
  reported: where heads span kilometres and a pipe is nearly still, they reach 10⁻⁷ m³/s in the
  claim's trees and 7×10⁻⁶ m³/s in 20,000 others.
- **`ill-conditioned`.** A regression case, not a bound: the worst measured is 39 `tol`, 2.1×10⁻⁴
  m in a head range of 90 km.
- **`epanet-fill`.** The kernel's minimum-degree order is not EPANET's (EPANET's breaks ties
  differently). The factor has 48 entries below the diagonal against EPANET's 44 on Net2
  (+9 %), 177 against 169 on Net3 (+4.7 %), and the same on the loop and Net1. The margin of
  10 % is set from these; a larger factor costs only proportionally more time.
- **`convergence`.** The stopping test bounds the energy residual, not the error. The error
  also carries the continuity residual, which in the networks studied is mostly rounding: a
  nearly still pipe, with $P$ up to 9.3×10⁵ m²/s, turns rounding of its end heads into junction
  imbalances of up to 10⁻¹⁰ m³/s, and a stiff pipe beyond it turns those into head. The
  reference solve at 10⁻¹² carries the same kind of error, so the claim allows both solves'
  continuity correction estimates. It is empirical: it holds on its population, and asserts no
  universal bound. Measured at its seed, adjusted (raw): 1.32 (1.32), 0.84 (0.84) and 0.58
  (39.4). Over 3 million random networks the largest adjusted figure was 2.84; the raw one
  reached 342, and 31 networks passed 10, which is why the claim declared a failure rate of 1
  run in 300 until 2026-12-21 (JRJune chose to restate it). At 10⁻¹⁰ the test also checks that
  the six ill-conditioned networks break 10 `tol` raw. Against 60-digit solutions of the same
  equations on 19 cases under all three laws, the actual error exceeded ρ by at most 0.17 `tol`
  of the head range ([notes](../../docs/spikes/pipe-network-input-checker.md), section 8).
  The claim converges heads measured from the datum; the absolute heads reported add the datum
  and are rounded to about 10⁻¹⁴ m, which it does not verify on its own. Flows are not claimed
  relative to $\sum|Q|$: a pipe near zero flow has an error up to 1600 `tol` of it, again its
  large $P$.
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
- The minimum-degree order costs the square of the junctions in `init`: networks of tens of
  thousands of junctions would take seconds to set up.
- **Rounding limits the heads in some networks.** Over 3 million random networks at `tol` =
  10⁻¹⁰, 31 had a head discrepancy above 10 `tol` of the head range against the solve at 10⁻¹²,
  342 `tol` at most and up to 2.1×10⁻⁴ m in a head range of 90 km. Ordinary speeds do not rule
  it out: one such network has none above 1.3 m/s. In all 31 the discrepancy is within the two
  solves' continuity correction estimates plus 2.84 `tol`; `convergence` allows for them, and the
  `continuity-correction` warning names a solve whose estimate is large. The factor 10 rests on
  those measurements, not on a proof, and accuracy in metres is not the same for every accepted
  network ([notes](../../docs/spikes/pipe-network-input-checker.md)).
- **A `tol` below 10⁻¹⁰ does not buy accuracy in proportion.** Rounding sets a floor: at 10⁻¹²,
  0.15 % of random networks have an error above 10 `tol`, the worst 2000 `tol`, and the worst
  errors in metres are about those at 10⁻¹⁰. The claim covers 10⁻⁶, 10⁻⁸ and 10⁻¹⁰ only.
- **Nearly still pipes beside very large heads.** Where heads span kilometres, rounding leaves
  imbalances of 10⁻⁷ to 10⁻⁵ m³/s at a nearly still pipe. `junction-imbalance` reports the large
  ones.
- **Transitional flow** (Re 2000 to 4000) follows EPANET's interpolation, not a law of nature.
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

**Reviewed:** 2026-12-19 · `@simengr/pipe-network` 0.1.0 (contract 2) · JRJune, who has
experience in pipe flow analysis

**Status: Approved.** The first review ([issue
#86](https://github.com/jarojune/simulation-engine-repository/issues/86)) had twelve points and
one requirement for the release: much wider validation of Darcy–Weisbach and Chezy–Manning.
JRJune reviewed the changes in [pull request
87](https://github.com/jarojune/simulation-engine-repository/pull/87) as resolving them, and
approved the review in the project's chat: "With the review comments addressed, the physics
review can be marked as approved. The points needing engineers judgments are considered resolved,
and all gaps are addressed with adjudication of the physics review comments."

The approval above covers the engine as reviewed on 2026-12-19, and stands.

**Second review (2026-12-21): approved.** The restated `convergence` claim, the
`continuity-correction` warning and the input checker, added in [pull request
95](https://github.com/jarojune/simulation-engine-repository/pull/95). JRJune's review of that
pull request asked for seven changes (CR-01 to CR-07), answered there and in the
[notes](../../docs/spikes/pipe-network-input-checker.md). JRJune asked in the project's chat (2026-12-21) to "Mark my physics review approval of the PR" once they were answered.
No head or flow the engine reports changed. Left for later, not blocking: a combined continuity
and energy error estimator, and validation against measured data.

**Since the review (2026-12-28): the kernel's exact maths** (phase 4, step 1; P4-D1). The head-loss
laws' `pow` and logarithms now come from the kernel, not from `Math`, so heads and flows differ in
their last bits, far inside the solver's tolerance. That moved 6 of the 27 golden traces. No claim's
tolerance, seed or statement changed, and every claim passes ([the numbers, old and
new](../../docs/spikes/phase4-exact-maths.md)). JRJune confirmed the
measured values and the 200-seed sweep on 2026-12-28 (P4-D9's light re-check).

**On the release candidate (2026-12-28)**, the full verification ran again, as the review asks: all
100 claim results pass at their fixed seeds, the 27 golden traces reproduce, and the package's 150
tests pass at 200 random seeds each, 30,000 test runs with no failure
([release checks](../../docs/spikes/phase4-release.md)).

The `epanet` claim against OWA-EPANET is the independent check of the solver (P4-D11). The
[reviewer's guide](../../docs/pipe-network-physics-review.md) lists what to read, every claim
with its measured error, and the points that needed judgment.
