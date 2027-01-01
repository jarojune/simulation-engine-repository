# Beam: build notes (phase 6, step 3, first part)

**Status: written 2026-12-24**, with the pull request that adds the engine. It records the choices, the
margins behind the tolerances, the answer to the plan's go/no-go on results that are not in time
(gap G11), and what the references and tools turned up. Measured on an Intel Xeon 2.30 GHz cloud VM
(4 vCPUs), Linux 6.18, Node 22.24.0.

## 1. What was built

`engines/beam`, as P6-D5 describes it: one uniform beam set by params, three supports, a live point
load and uniform load, cubic Hermite elements and average-acceleration Newmark. Choices the plan did
not make:

- **Pure numbers inside.** The engine keeps slope times element length instead of slope, so both unknowns
  are lengths, and the element matrices are fixed numbers scaled by EI/ℓ³ and ρAℓ. The eigenproblem is
  then the same for every beam with the same supports and element count.
- **Damping proportional to stiffness**, set by the first mode's damping ratio. It has a physical
  reading (a material that resists the rate of strain) and keeps the step's matrix banded; the same
  ratio for every mode would need a full matrix. Mass-proportional damping was the other candidate; it
  damps high modes less, where real beams damp them more.
- **The point load may sit anywhere,** and may be moved during a run. It acts through the element's shape
  functions, which keeps the nodes exact and the work consistent.
- **`preload`:** a run can start bent by a point load that is let go at t = 0. The plan's ringing claim
  needs a released beam, and presets can set params only.
- **The timestep and damping follow the exact first frequency,** not the finite element one, so
  `timestep` needs no eigenvalue solve.
- **8 to 32 elements.** At least 8, because the sixth mode of a simply supported beam of 6 elements is
  zero at every node. At most 32, because rounding in the eigensolver then overtakes the elements' own
  error ([eigensolver notes](eigensolver.md), section 4).
- **A kernel quantity, `qload`** (load per unit length, N/m). The registry had only stiffness with that
  unit.
- **No `Math` beyond √,** so the engine gives the same bits on every host without waiting for exact
  maths, as Driveline does.

## 2. Claims and their margins

One run of the tests. "Ratio" is measured ÷ tolerance, at its worst.

| Claim                 | Measured                            | Worst ratio | Where the tolerance comes from                          |
| --------------------- | ----------------------------------- | ----------- | ------------------------------------------------------- |
| `static-point-load`   | 7 × 10⁻¹⁵ to 4 × 10⁻¹¹              | 0.11        | roundoff × the stiffness matrix's condition number, 4n⁴ |
| `static-uniform-load` | 7 × 10⁻¹⁵ to 4 × 10⁻¹¹              | 0.11        | the same                                                |
| `settles`             | up to 5.3 × 10⁻¹³                   | 0.01        | the same, + 10⁻¹¹ for the slowest modes                 |
| `natural-frequencies` | 8 × 10⁻⁹ to 2.3 × 10⁻²              | 0.998       | (βℓ)⁴/1440, + the eigensolver's stated rounding         |
| `mode-shapes`         | 5 × 10⁻¹⁵ to 6.9 × 10⁻³             | 0.46        | (βℓ)⁴/1440, as a scale: **not derived**, see below      |
| `frequency-order`     | orders 0.011 to 0.016 from 4        | 0.31        | the next term's size                                    |
| `time-order`          | orders 0.0002 from 2                | 0.02        | the next term's size                                    |
| `sudden-load`         | 1.4 × 10⁻⁴ of the static deflection | 0.23        | each mode's share × the phase it loses                  |
| `ringing`             | up to 5 × 10⁻⁹                      | 0.005       | what the other modes can move the crossings by          |
| `energy-ledger`       | 1.1 × 10⁻¹⁴                         | 0.001       | the manifest's bound (section 3)                        |
| `ross`                | up to 2.3 × 10⁻¹³ EI/(ρAℓ⁴)         | 0.002       | both eigensolvers' stated rounding, which is generous   |
| `pychrono`            | see section 4                       | 0.38        | the two methods' error estimates                        |

**The frequency tolerance is sharp.** The leading error of a cubic element with consistent mass is
(βℓ)⁴/1440 of the frequency, whatever the supports. The measured errors are 0.76 to 0.999 of it, always
high, and closest to it where βℓ is small.

**The mode-shape tolerance is not derived.** Dimensional reasoning gives the scale (βℓ)⁴; the constant is
borrowed from the frequencies. The worst case is the sixth mode of a cantilever with 8 elements; at 32
elements every shape is within 1.5 × 10⁻⁶. This is a point for the physics reviewer.

## 3. The energy ledger's rounding

- **Random runs.** 19,558 runs of 300 steps, 24 to 32 elements, loads and settings drawn at random: the
  worst residual was 9.3 × 10⁻¹³ of the turnover. The bad cases are all cantilevers near 50 steps a
  period, below the envelope.
- **Long runs.** 10⁶ steps at six settings (undamped at 200 and 10,000 steps a period, loads changed
  every step and every 1,000 steps, a steady load, and 8 elements): at most 1.4 × 10⁻¹³.
- **The bound is 10⁻¹¹,** ten times the worst found.

## 4. The references

**PyChrono, and a correction to step 0.** The first recording used the artificial rotary inertia step 0
recommended, a factor of 10⁻⁶ ([references](phase6-references.md), section 2). The engine then
differed from Chrono by 4 to 5 × 10⁻⁵ of the peak on two presets, about 1,000 times Chrono's own error
estimate. Varying the factor, with 32 elements over 2.5 periods, found the cause:

| Factor | Sudden load, difference | Fixed ends, difference |
| ------ | ----------------------- | ---------------------- |
| 10⁻⁵   | 2.7 × 10⁻⁴              | 1.3 × 10⁻⁴             |
| 10⁻⁶   | 2.8 × 10⁻⁵              | 1.5 × 10⁻⁵             |
| 10⁻⁸   | 9.7 × 10⁻⁷              | 1.6 × 10⁻⁶             |
| 0      | 7.0 × 10⁻⁷              | 1.4 × 10⁻⁶             |

The recorded traces use 0. The differences that remain, over the peak:

| Preset                    | Deflection | Velocity   |
| ------------------------- | ---------- | ---------- |
| `released-cantilever`     | 1.2 × 10⁻⁶ | 4.6 × 10⁻⁶ |
| `sudden-load`             | 5.3 × 10⁻⁷ | 3.8 × 10⁻⁵ |
| `uniform-load-fixed-ends` | 7.0 × 10⁻⁷ | 1.4 × 10⁻⁶ |

- Chrono's lumped mass costs a cantilever 6 × 10⁻⁴ of the peak even at 128 elements, so the traces are
  extrapolated. On the other two supports it costs almost nothing.
- Chrono never meets a tolerance set below rounding, so it runs every Newton iteration it is allowed.
  The problem is linear: 2, 4 and 20 iterations agree to 10⁻¹², and the script allows 3. The simply
  supported case is six times slower than the others, because its supports are constraints.

**ROSS** agrees to rounding on 18 shafts, as step 0 expected of the same element.

## 5. Go/no-go for G11: go

The plan asks that a host read deflection and modes from the driver, a worker, a run record and the
protocol without a special case. `packages/protocol/src/beam.test.ts` does it, with code that would
serve any engine:

| Host               | How it reads them                              | Result                     |
| ------------------ | ---------------------------------------------- | -------------------------- |
| Driver             | `driver.results()`, also before the first step | float64                    |
| Run record         | replay it, then `driver.results()`             | float64, bit for bit       |
| Protocol           | the `results` operation                        | float64, number for number |
| Worker (`SimHost`) | `await host.results()`                         | float64, bit for bit       |
| Worker, each frame | the snapshot, by the declared layout           | float32                    |

**The gap this found, now closed.** When Beam was built, `SimHost` had no `results()`: a page whose
engine ran in a worker had only the snapshot. That affected Pipe Network as much as Beam, and nothing
about results that are not in time. Pull request 101 added the call, answered after the commands before
it, as `save()` and `record()` are; the owner merged it on 2026-12-24. It is an addition to the runtime
and changes nothing in the contract. The design in P6-D3 stands: `init` and `reconfigure` find the
modes, `results` reports them, and no `solve` entry point is needed.

## 6. What the guide and tools turned up

1. The driver's `advance` takes a time and `tick` takes steps, which the plan's text ("`advance` counts
   whole steps") blurs. A test written from the plan called the wrong one.
2. A param that shares its unit but not its meaning with a registry quantity has nowhere to say so: a
   `ParamSpec` has a quantity or nothing. Hence `qload`.

## 7. The second part of step 3

The gallery page (2026-12-24) draws the beam from the snapshot, with a mode picker, and the
[reviewer's guide](../beam-physics-review.md) is written. Left: the physics review, and the release,
which waits for phase 5's engines (P6-D2).

## 8. After the first physics review (2026-12-29)

JRJune's review asked for changes before release; the
[guide](../beam-physics-review.md#changes-after-the-first-review-2026-12-29) answers each point. The
engine now has 19 claims. No computed number changed, and the golden traces still match. What the work
measured that sections 1 to 7 do not say:

- **Nodal mode shapes converge at sixth order.** Section 2 argued a (βℓ)⁴ scale. The elements shift ω by
  the same share for the sines and the hyperbolic functions, since (iβ)⁴ = β⁴, so that term cancels in
  the shape. Measured orders from 16 to 32 elements: 5.88 to 6.01 for modes 3 to 6.
- **Coming to rest.** Section 2's `settles` row looked at the deflection after a run. Over a whole last
  period, after 6/ζ₁ periods, the worst nodal speed is 1.9 × 10⁻⁶ of ω₁ times the static deflection,
  within 1 % of what the exact step leaves in the fastest modes.
- **The default step, after a sudden load with no damping** (16 elements, three periods, every step):

  | Steps a period | Deflection, of static | Velocity, of its peak |
  | -------------- | --------------------- | --------------------- |
  | 200            | 1.6 %                 | 19 %                  |
  | 400            | 0.56 %                | 14 %                  |
  | 800            | 0.32 %                | 10 %                  |

- **Chrono's and the engine's error estimates apart,** at the load over 5 periods. The claim allows their sum:

  | Preset, quantity                         | Difference | Engine's   | Chrono's    |
  | ---------------------------------------- | ---------- | ---------- | ----------- |
  | `released-cantilever`, deflection, m     | 9.4 × 10⁻⁹ | 6.7 × 10⁻⁹ | 4.2 × 10⁻⁸  |
  | `released-cantilever`, velocity, m/s     | 1.8 × 10⁻⁶ | 9.5 × 10⁻⁶ | 7.0 × 10⁻⁶  |
  | `sudden-load`, deflection, m             | 2.4 × 10⁻⁹ | 1.2 × 10⁻⁸ | 1.9 × 10⁻¹⁰ |
  | `sudden-load`, velocity, m/s             | 1.3 × 10⁻⁵ | 3.1 × 10⁻⁵ | 3.0 × 10⁻⁶  |
  | `uniform-load-fixed-ends`, deflection, m | 1.8 × 10⁻⁹ | 9.1 × 10⁻⁹ | 1.5 × 10⁻¹⁰ |
  | `uniform-load-fixed-ends`, velocity, m/s | 6.0 × 10⁻⁷ | 3.0 × 10⁻⁶ | 4.9 × 10⁻⁸  |

## 9. Static moments, shears and reactions (2027-01-01)

Step 1a of the [roadmap](../exploration-beam-roadmap.md). Ten results, no new param, input or observable,
and nothing in `step`. Choices the roadmap left open:

- **Signs.** Sagging moments are positive, V = dM/dx, and a reaction is positive against the loads, so the
  usual textbook diagrams come out with their usual signs when a positive load is drawn downwards.
- **The element's own stiffness gives its end forces,** rather than integrating the loads from the
  reactions. That leaves equilibrium as something to check, not something assumed.
- **Forces are worked out in newtons before EI enters,** so they do not depend on EI or ρA, to the last
  bit.
- **A load meant for a node is put on it.** 0.28 × 25 comes out as 7.000000000000001, which would hide the
  jump inside an element.
- **Extremes carry their signs,** least and greatest, because a fixed beam has both, and ties go to the
  leftmost place, or rounding would pick between the two ends of a symmetric beam. The first version judged ties while
  it searched, and could miss the leftmost; the physics review found it. The extreme is now found first.
- **The snapshot is unchanged,** so the gallery lists the new results but does not draw them.

Measured at the fixed seeds; "ratio" is measured ÷ tolerance, at its worst:

| Claim                 | Measured                                 | Ratio |
| --------------------- | ---------------------------------------- | ----- |
| `static-moment-shear` | 7 × 10⁻¹⁵ to 6.8 × 10⁻¹¹                 | 0.30  |
| `static-reactions`    | 3 × 10⁻¹⁵ to 4.5 × 10⁻¹¹                 | 0.15  |
| `static-extremes`     | 4 × 10⁻¹⁵ to 4.5 × 10⁻¹¹                 | 0.21  |
| `static-equilibrium`  | 0.30 of the tolerance, at the worst beam | 0.30  |

The cantilever is the worst case and fixed ends the best, as the stiffness matrix's condition number
says. Over the golden cases, every result the engine had before is the same to the last bit (1,540
arrays compared with the version before), and only the results' hashes moved in the golden traces.
