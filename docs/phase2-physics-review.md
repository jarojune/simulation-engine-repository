# Phase 2 physics review: a guide for the reviewer

This guide is for the physics review of Heat Grid and Thermal Network: step 8 of the
[phase 2 plan](phase-2-plan.md), decision P2-D10. It lists what to read, in a suggested order,
the points that need a physicist's judgment, the references with links, and how to record
the sign-off.

The review is of the **published versions**: `@simengr/heat-grid` 0.1.0 and
`@simengr/thermal-network` 0.1.0. Every link below to this repository points at their release
tags, so what you read is exactly what is on npm.

## What the sign-off covers

The [admission criteria](concept.md#admission-criteria-definition-of-done-for-an-engine) ask
for a physics review "signed off by someone other than the author, with cited references".
P2-D10 says what it covers:

- **each model card:** the equations, discretisation, assumptions, units, envelope and known
  limitations;
- **each claim:** the statement is correct physics, and the test measures what the claim says;
- **each tolerance:** it is tight enough to mean something and loose enough to be honest;
- **the references:** each supports what it is cited for.

The admission criteria also let an engine skip a claim class it cannot meet, if its model card
says why. The reviewer accepts or rejects each reason. There are two:

- both engines skip **statistical** claims, because they are deterministic;
- Thermal Network skips **reference data**, because it claims no real-world property.

Everything else (conformance, golden traces, packaging, the gallery) is checked by machine and
is not part of this review.

## Where to read

| What                                                                     | Heat Grid 0.1.0                                                                                                                                           | Thermal Network 0.1.0                                                                                                                                                             |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Model card** (start here)                                              | [MODEL.md](https://github.com/jarojune/simulation-engine-repository/blob/%40simengr%2Fheat-grid%400.1.0/engines/heat-grid/MODEL.md)                       | [MODEL.md](https://github.com/jarojune/simulation-engine-repository/blob/%40simengr%2Fthermal-network%400.1.0/engines/thermal-network/MODEL.md)                                   |
| Gallery page (the same facts, laid out)                                  | [heat-grid](https://simengr-gallery.pages.dev/heat-grid/)                                                                                                 | [thermal-network](https://simengr-gallery.pages.dev/thermal-network/)                                                                                                             |
| The engine                                                               | [heat-grid.ts](https://github.com/jarojune/simulation-engine-repository/blob/%40simengr%2Fheat-grid%400.1.0/engines/heat-grid/src/heat-grid.ts)           | [thermal-network.ts](https://github.com/jarojune/simulation-engine-repository/blob/%40simengr%2Fthermal-network%400.1.0/engines/thermal-network/src/thermal-network.ts)           |
| Manifest (envelope, ledgers, references)                                 | [manifest.ts](https://github.com/jarojune/simulation-engine-repository/blob/%40simengr%2Fheat-grid%400.1.0/engines/heat-grid/src/manifest.ts)             | [manifest.ts](https://github.com/jarojune/simulation-engine-repository/blob/%40simengr%2Fthermal-network%400.1.0/engines/thermal-network/src/manifest.ts)                         |
| Claim tests (moved from thermo-explore)                                  | [heat-grid.test.ts](https://github.com/jarojune/simulation-engine-repository/blob/%40simengr%2Fheat-grid%400.1.0/engines/heat-grid/src/heat-grid.test.ts) | [thermal-network.test.ts](https://github.com/jarojune/simulation-engine-repository/blob/%40simengr%2Fthermal-network%400.1.0/engines/thermal-network/src/thermal-network.test.ts) |
| Claim tests (added in phase 2)                                           | [claims.test.ts](https://github.com/jarojune/simulation-engine-repository/blob/%40simengr%2Fheat-grid%400.1.0/engines/heat-grid/src/claims.test.ts)       | [claims.test.ts](https://github.com/jarojune/simulation-engine-repository/blob/%40simengr%2Fthermal-network%400.1.0/engines/thermal-network/src/claims.test.ts)                   |
| Measured errors (as shipped on npm; also the gallery's Verified section) | [verification.json](https://cdn.jsdelivr.net/npm/@simengr/heat-grid@0.1.0/verification/verification.json)                                                 | [verification.json](https://cdn.jsdelivr.net/npm/@simengr/thermal-network@0.1.0/verification/verification.json)                                                                   |
| How the bounds and envelope were measured                                | [step 4 measurements](https://github.com/jarojune/simulation-engine-repository/blob/%40simengr%2Fheat-grid%400.1.0/docs/spikes/phase2-step4/README.md)    | same document                                                                                                                                                                     |
| Bibliography (full entries)                                              | [references.ts](https://github.com/jarojune/simulation-engine-repository/blob/%40simengr%2Fheat-grid%400.1.0/bibliography/references.ts)                  | same file                                                                                                                                                                         |

To find a claim's test, search the test files for `@claim:heat-grid/<id>` or
`@claim:thermal-network/<id>`.

## A suggested order

For each engine, read the model card from top to bottom with the cited references open. Then
work through the claims table against the tests.

1. **Equations.** Do they state the physics correctly, with the right signs and units? For Heat
   Grid: the cell balance, the harmonic-mean face conductance, the three edge conditions, and
   the entropy production and export. For Thermal Network: the contact flows, the two-body
   closed form ($T_f$ and $\tau$), and the entropy change $C_i\ln(T_i/T_{i,0})$.
2. **Discretisation.** Is the scheme what the card says, and are its stated properties true?
   For Heat Grid: explicit Euler in flux form, the stability limit
   $\Delta t\sum_j G_{ij}/C_i \le 1$, the timestep $0.15\,h^2/\alpha_\text{max}$, and the sign
   of the entropy residual. For Thermal Network: RK4 with heat moved in pairs, and the timestep
   cap at $\min C_i/(2G)$.
3. **Assumptions and envelope.** Are the assumptions complete? Is the envelope (Heat Grid:
   250–400 K; Thermal Network: unrestricted) right for them?
4. **Claims.** For each one, check three things:
   - the statement is correct physics;
   - the test actually checks the statement, with the right reference solution;
   - the tolerance is justified (see the tables below).
5. **Ledgers.** Is the stated balance correct? Is each bound honest, given the measurements?
6. **Known limitations.** Is anything missing that a user of the engine should be warned about?
7. **References.** Does each source support what it is cited for, at the locator given?

## Claims, measured errors and tolerances

"Headroom" is the tolerance divided by the measured error. A claim with a large headroom
passes easily, but it may not test much. The tolerances of the claims moved from thermo-explore
are unchanged, and the gate checks that.

For the order and ratio claims, the measured value is the deviation from the expected value.
For example, `second-order` measured an order of 2.011.

**Heat Grid** (15 claims, all passed):

| Claim                       | Class          | Measured            | Tolerance      | Headroom |
| --------------------------- | -------------- | ------------------- | -------------- | -------: |
| `energy-conservation`       | Conservation   | 0 (exact)           | 1e-13 relative |        — |
| `energy-balance`            | Conservation   | 5.8e-15 of U        | 1e-11 of U     |    1700× |
| `entropy-balance`           | Conservation   | −4.4e-4 of S_gen    | 0.01 of S_gen  |      23× |
| `second-law`                | Conservation   | pass/fail           | exact          |        — |
| `second-order`              | Convergence    | order 2 + 0.011     | ± 0.1          |       9× |
| `entropy-ledger-order`      | Convergence    | ratio 4 + 0.47      | ± 1            |       2× |
| `gaussian-spread`           | Analytic       | 7.6e-9 relative     | 1e-6 relative  |     130× |
| `slab-steady-state`         | Analytic       | 2.4e-11 relative    | 1e-8 relative  |     420× |
| `series-resistance`         | Analytic       | 6.3e-11 relative    | 1e-8 relative  |     160× |
| `parallel-resistance`       | Analytic       | 5.0e-11 relative    | 1e-8 relative  |     200× |
| `lumped-cooling`            | Analytic       | 5.6e-4 of ΔT        | 0.005 of ΔT    |       9× |
| `held-edges`                | Analytic       | 1.4e-12 K           | 1e-6 K         |  700000× |
| `steady-entropy-production` | Analytic       | 1.5e-10 relative    | 1e-8 relative  |      66× |
| `entropy-map`               | Independent    | 6.5e-5 relative     | 1e-3 relative  |      15× |
| `material-properties`       | Reference data | 3.3 % (air density) | 5 %            |     1.5× |

**Thermal Network** (9 claims, all passed):

| Claim                     | Class        | Measured        | Tolerance         | Headroom |
| ------------------------- | ------------ | --------------- | ----------------- | -------: |
| `energy-conservation`     | Conservation | 4.6e-15         | 1e-12 relative    |     220× |
| `second-law`              | Conservation | pass/fail       | exact             |        — |
| `fourth-order`            | Convergence  | order 4 + 0.060 | ± 0.1             |     1.7× |
| `final-temperature`       | Analytic     | 4.5e-12 K       | 5e-7 K            |  110000× |
| `relaxation-time`         | Analytic     | 9.2e-12         | 5e-7 relative     |   54000× |
| `common-temperature`      | Analytic     | 9.1e-12 K       | 5e-5 K            | 5500000× |
| `equilibration-entropy`   | Analytic     | 7.5e-12 J/K     | 5e-7 J/K          |   67000× |
| `thermometer`             | Analytic     | pass/fail       | its own heat cost |        — |
| `independent-integration` | Independent  | 5.6e-9 K        | 5e-8 K            |       9× |

## Points that need a physicist's judgment

These are questions, not findings. Each is your call.

**Both engines**

- **Very loose tolerances.** Several claims pass by 4 to 7 orders of magnitude:
  - Heat Grid: `held-edges`;
  - Thermal Network: `final-temperature`, `relaxation-time`, `common-temperature` and
    `equilibration-entropy`.

  They came from thermo-explore unchanged. You might accept them as conservative, or ask for
  tighter ones. Tightening changes only tests, not the engines' numbers, and would come in a
  patch release after the gate. The gate needs the step 0 tolerances unchanged for 0.1.0.

- **Statistical claims are skipped** because both engines are deterministic. Do you accept that
  reason?

**Heat Grid**

- **Air and water conduct like solids** (the `block-in-air` preset, for one). The model has no
  convection inside them. The card states this, but is "still air" honest enough for that
  preset?
- **Material data.** Four materials are claimed within 5 % of Incropera at 300 K. The tightest
  margin is air's density: 1.2 against 1.1614 kg/m³, off by 3.3 %. The other five (foam, pine
  wood, brick, glass, steel) are "typical", not claimed. Are those values sensible for their
  classes?
- **The entropy ledger bound is 0.5 × S_gen.** The residual comes from the scheme: $\ln T$ is
  concave, so the residual is first order in the substep. It reached 0.28 in the first steps
  after a sharp start, and falls below 0.05 once the profile is smooth. Is that explanation
  right, and is the bound acceptable?
- **The convective edge** is the half cell in series with the air film:
  $1/\big(1/(2k) + 1/(h_\text{conv}h)\big)$. The plate has no radiation. Are both appropriate?
- **The envelope.** 250–400 K is where room-temperature properties are taken to hold. Is that
  range right for all nine materials? Water would freeze below 273 K and boil above 373 K, and
  the model has no phase change.
- **`lumped-cooling`** runs at Bi < 0.01 with a 0.5 % tolerance on ΔT. Is that the right test
  of the lumped limit?

**Thermal Network**

- **Reference-data claims are skipped:** heat capacities and G are whatever the host sets. Do
  you accept that reason?
- **One conductance for every contact.** Is it clearly enough stated as a limitation of the
  model, not of the physics?
- **The `thermometer` claim's tolerance** is "its own heat cost": the thermometer may disturb a
  body by no more than the heat it absorbs. Is that a sound criterion?
- **The `fourth-order` claim** has the smallest headroom of either engine (order 4.06 against
  4 ± 0.1). The order is measured between τ/10 and τ/40. Are those steps in the asymptotic
  range?

**References** (from the step 4 notes in the plan)

- The two entries new in phase 2, `patankar` and `hairer-norsett-wanner`, need their chapter
  locators checked against the books. This is not required for the sign-off: the books are
  not always at hand, so both entries are marked `needsChecking` until someone checks them
  (ADR 0018).

## References

The full entries are in [`bibliography/references.ts`](../bibliography/references.ts). Links are
given only where the bibliography has a DOI or a free edition. The two DOIs were checked
against Crossref in thermo-explore.

| Key                     | Source                                                                                                                                                  | Cited for                                                                                                          | Link                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `incropera`             | T. L. Bergman, A. S. Lavine, F. P. Incropera, D. P. DeWitt, _Fundamentals of Heat and Mass Transfer_, 7th ed., Wiley, 2011                              | Heat Grid chs. 2–5 and app. A (heat equation, resistances, lumped cooling, properties); Thermal Network §3.1, §5.1 | book                                                                     |
| `lienhard`              | J. H. Lienhard IV and V, _A Heat Transfer Textbook_, 5th ed., Dover, 2019                                                                               | Heat Grid chs. 2 and 4–5 (conduction, resistance, lumped cooling)                                                  | [ahtt.mit.edu](https://ahtt.mit.edu) (free)                              |
| `patankar`              | S. V. Patankar, _Numerical Heat Transfer and Fluid Flow_, Hemisphere, 1980                                                                              | Heat Grid ch. 4 (finite volumes, harmonic-mean face conductance)                                                   | book; locator to check                                                   |
| `crc`                   | J. R. Rumble (ed.), _CRC Handbook of Chemistry and Physics_, 104th ed., CRC Press, 2023                                                                 | Heat Grid material properties                                                                                      | book                                                                     |
| `kondepudi-prigogine`   | D. Kondepudi, I. Prigogine, _Modern Thermodynamics_, 2nd ed., Wiley, 2015                                                                               | Heat Grid entropy production by heat flow                                                                          | book                                                                     |
| `fourier-1822`          | J. Fourier, _Théorie analytique de la chaleur_, Firmin Didot, 1822 (English: A. Freeman, Cambridge University Press, 1878)                              | Heat Grid, the theory of conduction                                                                                | book                                                                     |
| `newton-1701`           | I. Newton (anonymously), "Scala graduum caloris", _Phil. Trans. R. Soc. Lond._ 22, 824–829 (1701)                                                       | Heat Grid, Newton's law of cooling                                                                                 | [doi:10.1098/rstl.1700.0082](https://doi.org/10.1098/rstl.1700.0082)     |
| `schroeder`             | D. V. Schroeder, _An Introduction to Thermal Physics_, Addison Wesley Longman, 2000 (Oxford University Press, 2021)                                     | Thermal Network §1.1, §1.7, §3.2 (equilibrium, relaxation, entropy of heat transfer)                               | book                                                                     |
| `callen`                | H. B. Callen, _Thermodynamics and an Introduction to Thermostatistics_, 2nd ed., Wiley, 1985                                                            | Thermal Network ch. 2 (conditions of equilibrium)                                                                  | book                                                                     |
| `hairer-norsett-wanner` | E. Hairer, S. P. Nørsett, G. Wanner, _Solving Ordinary Differential Equations I: Nonstiff Problems_, 2nd ed., Springer, 1993                            | Thermal Network ch. II.1 (classical RK4)                                                                           | book; locator to check                                                   |
| `clausius-1865`         | R. Clausius, "Ueber verschiedene für die Anwendung bequeme Formen der Hauptgleichungen der mechanischen Wärmetheorie", _Ann. Phys._ 201, 353–400 (1865) | Thermal Network, entropy dS = δQ/T                                                                                 | [doi:10.1002/andp.18652010702](https://doi.org/10.1002/andp.18652010702) |

## Recording the outcome

Tell me in chat or in a comment on the step 8 pull request. For each engine, the outcome is
one of three:

- **Approved.**
- **Approved with notes:** notes to record, with no change needed before the gate.
- **Changes needed:** say which claims, tolerances or text.

I then write the sign-off into each model card's "Physics review" section and its header line,
for example:

> Reviewed by JRJune on <date>, version 0.1.0. Approved. Notes: …

What a change costs:

| Change                                                     | Release                                                                     |
| ---------------------------------------------------------- | --------------------------------------------------------------------------- |
| Model card text only, including the sign-off               | patch (0.1.1)                                                               |
| A tighter tolerance or a new claim, with no number changed | patch (0.1.1)                                                               |
| A change to the physics that changes any golden trace      | minor (0.2.0), with a changelog entry naming the claims re-verified (P2-D5) |

Published 0.1.0 says "physics review: pending". The sign-off reaches npm with the next release
of each engine. I recommend a patch release for that alone, so the model card shipped on npm
says the engine was reviewed. thermo-explore's `^0.1.0` range picks up a patch with no change on
its side.

## Running the claims yourself (optional)

From a checkout of this repository, with Node 22 and pnpm 10:

```bash
pnpm install
```

```bash
pnpm --filter @simengr/heat-grid test
```

```bash
pnpm --filter @simengr/thermal-network test
```

Each run prints its claims summary and rewrites `verification/verification.json`. To run one
claim's test, give Vitest part of its name:

```bash
pnpm --filter @simengr/heat-grid exec vitest run -t "series"
```
