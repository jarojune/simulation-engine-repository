# Phase 6 references: what was confirmed (step 0)

**Status: written 2026-12-22**, for step 0 of the [phase 6 plan](../phase-6-plan.md). It says which
outside software each new engine can be compared with, how to set it up, and where it falls short.
ROSS and PyChrono were run in a cloud session by two scripts that print the figures below and
write nothing. EPANET's source was read, not run.

| Engine            | Reference                                      | Confirmed                                                                                          |
| ----------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `torsional-modes` | ROSS 3.2.0                                     | Yes, gear pairs included                                                                           |
| `beam`, statics   | PyChrono 11.0.0.dev20461, `ChElementBeamEuler` | Yes, to 6×10⁻¹³                                                                                    |
| `beam`, motion    | The same                                       | Yes, with two defaults switched off and an allowance for its lumped mass                           |
| `beam`, modes     | ROSS 3.2.0, `ShaftElement`                     | Yes: the same element `beam` will use. This replaces the plan's search for a way to Chrono's modes |
| `pipe-network`    | OWA-EPANET 2.2, commit `4d8d82d`               | Its clock is read; events fall on whole seconds, with two exceptions to allow for (section 3)      |

## 1. ROSS

`tools/references/phase6-ross-check.py`, with ROSS 3.2.0 and Python 3.13.

**A gear pair is two rotors joined by a spring.** `MultiRotor` couples two `Rotor`s, each with a
`GearElement` at the coupled node, through a mesh stiffness along the line of action (N/m, at the
base radii). `torsional-modes` will treat teeth as rigid, so the two differ by the mesh's give. A
line of four inertias, 23:57 teeth, against the rigid-teeth frequencies worked out by hand
(338.596 and 1190.730 rad/s):

| ROSS, twist only                                   | Error, mode 1 | Error, mode 2 |
| -------------------------------------------------- | ------------- | ------------- |
| Mesh 10⁸ N/m                                       | −4.6×10⁻²     | −4.3×10⁻³     |
| Mesh 10¹⁰ N/m                                      | −4.9×10⁻⁴     | −4.3×10⁻⁵     |
| Mesh 10¹² N/m                                      | −4.9×10⁻⁶     | −4.3×10⁻⁷     |
| Mesh removed, ratio imposed on ROSS's own matrices | −3×10⁻¹³      | −1.5×10⁻¹²    |

The error falls as one over the stiffness, as a spring in series should. The last row is the
comparison to record: ROSS's shaft and inertia matrices, with the ratio imposed by the script.

Three things to set when recording:

- **Take the twist degrees of freedom out of ROSS's matrices.** A full `MultiRotor` model also
  bends and stretches; with a mesh of 10¹² N/m it gives a first frequency of 338.5915 rad/s, not
  338.5965.
- **Give the shafts almost no density** (the script uses 10⁻⁶ kg/m³). ROSS spreads the shaft's own
  inertia along it; the engine takes only the inertias the host lists.
- **A gear's ratio is negative.** Meshed gears turn opposite ways. It does not change a frequency,
  but it does change the sign of a mode's components.

**ROSS also covers `beam`'s frequencies.** With shear, rotary inertia and gyroscopic effects
switched off, a `ShaftElement` is the cubic Hermite element with consistent mass. Its error in the
first frequency, against the exact roots:

| Supports           | 4 elements | 8 elements | 16 elements |
| ------------------ | ---------- | ---------- | ----------- |
| Cantilever         | 3.3×10⁻⁵   | 2.1×10⁻⁶   | 1.3×10⁻⁷    |
| Simply supported   | 2.6×10⁻⁴   | 1.6×10⁻⁵   | 1.0×10⁻⁶    |
| Fixed at both ends | 1.3×10⁻³   | 8.4×10⁻⁵   | 5.3×10⁻⁶    |

That is fourth order, as step 3 of the plan expects. Because the element is the same, `beam` should
agree with ROSS to rounding at equal element counts, which tests the code; the exact roots test
the method. ROSS shafts are round, so a case's stiffness and mass follow from a diameter.

## 2. PyChrono

`tools/references/phase6-pychrono-beam-check.py`, with `11.0.0.dev20461` from the project's conda
channel.

`pychrono.fea` does expose the Euler–Bernoulli element, `ChElementBeamEuler`, and the system gives
its mass and stiffness matrices (`GetMassMatrix`, `GetStiffnessMatrix`, filled once a solve has
run). What they hold:

- **Stiffness:** the Hermite element's, bit for bit. Static deflections under a point load and a
  uniform load, for all three supports with 8 elements, are within 6×10⁻¹³ of the closed forms.
- **Mass:** lumped at the nodes, not consistent. Frequencies are low, and converge at second order:
  the first is 0.71 % low with 8 elements and 0.011 % low with 64.

**Two of Chrono's defaults spoil a comparison without a warning:**

| Default                                  | Effect                                                                                                       | Set instead                                    |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| Artificial rotary inertia, factor 1/500  | Frequencies converge to the wrong value: the first 0.5 % low, the third 7 % low, however many elements       | `SetArtificialJyyJzzFactor(1e-6)`              |
| Stiffness-proportional damping of 0.01 s | After a sudden tip load the motion is off by 20 % of its peak within two periods, on the script's cantilever | `SetRayleighDamping(0)`, or the engine's value |

**Correction (2026-12-24, step 3):** set the rotary inertia factor to 0, not 10⁻⁶. At 10⁻⁶ it still
moved Beam's traces by up to 5 × 10⁻⁵ of the peak, far more than Chrono's other errors; zero works
([build notes](beam.md), section 4).

With both set, a cantilever's tip after a sudden load, over two periods at 400 steps each:

| Chrono with                      | Against the trapezoidal rule on its own matrices | Against consistent mass |
| -------------------------------- | ------------------------------------------------ | ----------------------- |
| 16 elements                      | 5.5×10⁻⁹ of the peak                             | 1.7×10⁻²                |
| 32 elements                      | 5.3×10⁻⁹                                         | 4.6×10⁻³                |
| 64 elements                      | 9.7×10⁻⁹                                         | 1.3×10⁻³                |
| 32 and 64 elements, extrapolated |                                                  | 4.2×10⁻⁴                |

So `beam`'s motion claim against Chrono needs either an allowance for the lumped mass, worked out
from two element counts as above, or a load applied smoothly, which leaves the high modes, where
lumping is worst, nearly still. Step 3 chooses.

## 3. EPANET's clock (for P6-D8)

Read in `hydraul.c`, `hydstatus.c`, `input1.c` and `types.h` at the pinned commit.

Time is a whole number of seconds (`long`). Before each step, `timestep` takes the smallest of the
hydraulic step, the time to the next pattern period, the time to the next report, the time for a
tank to fill or empty, and the time to a control. The last two assume the tank's present inflow
holds: volume to go over flow, **rounded to the nearest second** (`ROUND`, halves away from zero).
A time that rounds to 0 is ignored. The step then moves each tank's volume by flow × step.

What follows for an event time, given the same flow over the step:

1. **A tank fills or a control fires up to 0.5 s early or late.**
2. **Either can come up to 1 s early** if a step that ends for another reason lands close to it. A
   tank within one second's flow of full is set to full (`tanklevels`), and a level control acts
   when its tank is within one second's flow of the set level (`controls`).
3. **A draining tank may not stop at empty.** The matching test at the bottom has its sign the other
   way round: it reads `V − Q ≤ Vmin` with `Q` negative for a draining tank, so a tank just above
   empty is not set to empty. If the time to empty rounds down, up to half a second of outflow is
   left. The outflow is then closed only if the level is within the head tolerance of the bottom
   (0.0005 ft, 0.15 mm). If it is not, the next time to empty rounds to 0 and is ignored, so the
   tank can run below its minimum level for a whole step. That needs the level to be falling
   faster than 0.001 ft/s (1.1 m/h). The same test sets a _filling_ tank back to empty when it is
   within one second's inflow of the bottom.

**Recommendation for step 6.** Allow each tank event 1 s, which is a volume of |Q| × 1 s and a level
of |Q| × 1 s over the tank's area, carried forward to later events. Keep tanks that empty faster than
1.1 m/h out of the comparison networks, or expect point 3 there; the engine should not copy it.
Point 3 is a reading of the code; confirm it by a run when step 6 builds EPANET.

## 4. Not done

- ROSS's forced response was not run. Step 4 needs it only if the closed form at one frequency and
  the static twist are thought too weak.
- No reference trace is recorded. Each comes with its engine, as in phase 5 (P5-D9).
