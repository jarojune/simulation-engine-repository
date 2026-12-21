# Exploration: what Anthropic's Rattle offers our verification

- **Status:** exploration, not a plan. It proposes no change to the contract, the claims or
  any engine. The owner answered its two questions on 2026-12-20 (section 7), each as
  recommended.
- **Date:** 2026-12-20
- **Checked against:** [anthropics/rattle](https://github.com/anthropics/rattle) at `3237c14`
  (2026-12-17), and this repository's `main` at `0eea68e`.

The owner asked whether Rattle, released by Anthropic in December 2026 with a verified ray
tracer among its demos, could add to the evidence our engines publish, and whether anything in
its method would help this repository. In short: Rattle cannot check our engines, and its ray
tracer does not cover our `ray-tracer` candidate, but four of its methods would make our claims
stronger, and two of them are cheap.

---

## 1. Summary

| Question                                            | Answer                                                                                                                                 |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Can Rattle verify our engines?                      | No. It proves programs written in its own language, built with Bazel, for x86-64 Linux only. Our engines are TypeScript (concept E3).  |
| Can its ray tracer be a reference for `ray-tracer`? | No. It renders 3D scenes of spheres and boxes with mirror and matte surfaces, and has no refraction. Our candidate is 2D lens optics.  |
| Can we depend on it?                                | No. Its README calls it a research preview, "not maintained and not accepting contributions".                                          |
| Is there anything to borrow?                        | Yes: flawed-engine tests, tests of the claims themselves, a check that refuses degenerate inputs, and tolerances from an error budget. |
| May we borrow from it?                              | Yes. It is under the Apache License 2.0; ideas need only a citation, and code would need its notice kept.                              |

## 2. What Rattle is

Rattle is a Rust-like language with dependent types. Functions carry `requires` and `ensures`
contracts written in AnTT, its proof assistant, and the compiler proves each contract over its
intermediate representation (MIR), then lowers MIR to x86 through backends that are themselves
proved to preserve the program's meaning. The proofs end at a formal model of x86 processors
and Linux, which is tested against real machines, not proved to match them. The repository
also holds a translation of most of Lean's Mathlib into AnTT and the x86 model itself.

Its [threat model](https://github.com/anthropics/rattle/blob/main/rattle/docs/THREAT_MODEL.md)
lists what is trusted: the front end that turns source into MIR, AnTT's checker, the x86 and
Linux model, and the Rust toolchain that bootstraps it. The README lists known holes and says
not to use it in production.

## 3. The verified ray tracer

[`rattle/examples/ray_tracer`](https://github.com/anthropics/rattle/blob/main/rattle/examples/ray_tracer/README.md)
is a path tracer for the rendering equation (Kajiya 1986). A scene is spheres and boxes, each a
mix of mirror and matte, lit by a sun and a sky. It is verified in three layers:

1. **The rendering equation** (`solution`), over the real numbers, with any number of bounces.
2. **The specification** (`picture`), an idealised path tracer over the reals, about 170 lines
   of AnTT. It defines a _set_ of acceptable images, and names four ways a result may differ
   from an exact tracer: a hit anywhere within ε of a surface, an aim off by up to ε, any
   stratified sampling pattern of at least 256 samples a pixel shifted by caller-supplied
   random numbers, and each output byte rounded either way.
3. **Two implementations** (`render`): `plain`, a direct translation in `f64` with ε = 10⁻⁹,
   and `fast`, with 8-wide AVX2, threads and a wide bounding volume hierarchy, with
   ε = 3 × 10⁻⁵ (scene coordinates run from −1 to 1).

Two theorems join the layers. `SpecConverges` proves that the specification's expected value
tends to the rendering equation's unique answer as bounces and sample precision grow and ε
shrinks. Each implementation's contract proves that every image it returns is in `picture`.
A separate bound on the bias at fixed ε is proved small for one test scene only, a "furnace
test" (a matte floor under a white sky shows its own colour).

Three parts matter for us more than the proofs themselves:

- **Theorems about the specification.** `theorems/specs/Lib.antt` proves, with no axiom, that
  at ε = 0 a sphere hit is the textbook quadratic, that an empty scene shows only sky, that no
  light gets into a sealed room with walls thicker than ε, that some slack is needed (exact
  rays would decide whether any real is zero), and that the slack does not allow "acne" (a ray
  stopped by the surface it leaves).
- **Degenerate scenes.** The convergence proof needs a unique solution, so the authors had to
  say which scenes have none: every surface absorbs some light, shapes that share an exposed
  face share a material, and the camera is outside every shape. They then wrote a checker
  proved never to accept a scene that breaks these conditions. Run on the demo scenes, it found
  64 places in `town` where differently coloured shapes shared a sliver of face, and 675 shapes
  in `hall` that reflected all the light in one channel.
- **Tests that the checks are not too loose.** A contract that lets the checker refuse every
  scene would still verify. `tests/flaws` checks that it accepts near misses and gives the
  right reason for each refusal.

## 4. Why we cannot use Rattle directly

- **Language and platform.** Rattle verifies Rattle programs on x86-64 Linux. Our engines run
  unchanged in Node, Web Workers and browsers, which concept E3 (TypeScript only, decided
  2026-12-16) fixes. Porting an engine to Rattle would give a proof about a different program.
- **Maintenance.** It is a research preview with no promise of fixes or releases. P4-D11's
  references are checked-in traces from tools we can re-run; a Bazel build of an unmaintained
  compiler would be a poor thing to rerun at each release.
- **Different physics.** Our [`ray-tracer` candidate](exploration-five-candidates.md),
  section 5, traces rays through lenses, mirrors and stops in 2D, with Snell's law, total
  internal reflection and Fresnel reflectance; its reference is rayoptics 0.9.10. Rattle's
  tracer has no refraction and reports colours of pixels, not focal lengths or spot sizes.
  Nothing in it checks any of that candidate's claims, so its score (12) does not change.
- **Where it could fit later.** The rendering equation over diffuse grey surfaces is the same
  integral equation as radiative exchange between surfaces in an enclosure. A future
  radiation engine could take the furnace test as a claim and cite Rattle's specification as
  a statement of it. No such candidate is ranked today.

## 5. Methods worth borrowing

Ordered by what each adds for its cost.

### 5.1 Flawed-engine tests

**What Rattle does.** `tests/flaws` shows that the checker's contract is not trivially met.

**What we would do.** A claim passes against the engine as written; nothing shows that it
would fail against a wrong one. A test-only tool could build each engine with a handful of
planted faults (drop a source term, flip a sign in a flux, add a small bias to the timestep,
skip a boundary) and record, for each fault, which claims catch it. A fault no claim catches
is either harmless, which the model card should say, or a gap in the claims. This is mutation
testing aimed at physics rather than at code coverage.

**Cost.** Small for one engine: a list of faults, a way to apply each in the test build, and
a table in `docs/spikes/`. Heat Grid is the simplest to start with. It adds no runtime code
and changes no claim, so it needs no physics review; the gaps it finds would.

### 5.2 Tests of the claims themselves

**What Rattle does.** It proves that its specification reduces to the textbook at zero
tolerance, gives the obvious answer in trivial scenes, and forbids known cheats.

**What we would do.** For each claim with a tolerance, a check that the measured error falls
as the discretisation is refined (most convergence claims already do this), and that trivial
inputs give the exact answer: no flow in a network with equal heads, no heat flux in a
uniform grid, a free shaft keeping its speed. Several engines have some of these; listing
them per claim in the model card would show where they are missing.

**Cost.** Small, engine by engine, as part of each new engine's claims.

### 5.3 A check that refuses degenerate inputs

**What Rattle does.** It defines degenerate scenes precisely, checks for them before
rendering, and proves the check conservative.

**What we would do.** Our envelope says where claims hold, and `diagnostics` warns outside it;
[ADR 0027](adr/0027-model-input-and-results.md) refuses a structured model that fails its
schema. Neither asks whether a model inside the envelope is degenerate. Pipe Network's
`convergence` claim is "typical, not a bound" and is declared to fail in 1 run in 300: over
3 million random networks, 31 had a head error above its bound, and the model card notes that
ordinary flow speeds do not rule them out. If a condition behind those networks can be found
and stated, a check before `init` could warn about or refuse them, and the claim could then be
a bound for every network the check accepts. Rattle's experience suggests that trying to state
the condition is itself useful: it found real faults in its own demo scenes. The same applies
to any engine whose setup is a graph or a geometry.

**Cost.** Medium, and only worth it where an engine has known degenerate inputs. It changes
what a claim states, so it would need a physics review.

**Tried on Pipe Network (2026-12-21).** The condition behind those networks is the continuity
residual, mostly rounding, which depends on the flows and so cannot be checked before the solve.
The engine estimates its effect after each solve instead, as an empirical estimate rather than a
proven bound, warns when it is large, and `convergence` allows for it. The structural refusals
were already there, and are now listed together before a run
([notes](spikes/pipe-network-input-checker.md)).

### 5.4 Tolerances from an error budget

**What Rattle does.** It bounds the IEEE 754 rounding error of each operation and proves that
the accumulated error stays within ε.

**What we would do.** Several claims' tolerances came from measured spread
([ADR 0024](adr/0024-tolerances-tuned-to-a-seed.md)), which is honest but says nothing about
why the number is what it is. For deterministic claims with short chains of arithmetic (the
head-loss laws, exact solutions, ledgers at rounding), a written error budget, with
conservative bounds on each step, would justify the tolerance, and would show when a change
widens it. Exact maths (P4-D1, the fdlibm port in phase 4 step 1) makes such budgets hold in
every host.

**Cost.** Medium per claim. Not for statistical claims, where the failure rate already does
this job.

### 5.5 Smaller ideas

- **Name the allowed deviations.** Rattle's specification lists the four ways a result may
  differ from exact. Each model card could say the same of its engine in one list:
  discretisation error, solver tolerance, rounding, and float32 snapshots.
- **Say what the evidence does not cover.** A page modelled on Rattle's threat model, listing
  what our claims, goldens and physics reviews assume (that the reference tools are right,
  that the hosts' arithmetic matches until exact maths lands, that the tests themselves are
  right) and what they do not check.
- **Seeded shifts of a fixed pattern.** Rattle's specification lets an implementation choose
  its sampling pattern only if the caller shifts it by random numbers, so the choice cannot
  bias the estimate. Our seeded `Rng`, passed in, and the random-seed nightly runs already
  serve this purpose; nothing to change.

## 6. What does not carry over

- **Proofs.** Machine-checked proofs need a language built for them. Our evidence stays
  empirical: claims, goldens, seed sweeps and physics review (ADRs 0017, 0019, 0022).
- **Rattle's ray tracer as an engine.** It is a renderer; its output is an image, and the
  quantity that would interest a host (radiance per surface) is not exposed.

## 7. Answered questions

Answered by the owner on 2026-12-20, each as recommended.

1. **Should a spike try flawed-engine tests (5.1) on Heat Grid? Yes.** A test-only spike,
   recorded in `docs/spikes/`, after the phase 3 gate. If it finds gaps, a later plan step
   would add the tool for every engine and add claims where needed.
2. **Should the `ray-tracer` candidate change because of Rattle? No.** Its scope stays 2D lens
   optics with rayoptics as reference. A radiation engine with a furnace test could be
   explored later as a candidate of its own.

## Sources

- [anthropics/rattle](https://github.com/anthropics/rattle), commit `3237c14` (2026-12-17),
  Apache-2.0: the [README](https://github.com/anthropics/rattle/blob/main/README.md), the
  [threat model](https://github.com/anthropics/rattle/blob/main/rattle/docs/THREAT_MODEL.md)
  and the
  [ray tracer's README](https://github.com/anthropics/rattle/blob/main/rattle/examples/ray_tracer/README.md),
  with its `theorems/specs/Lib.antt`, `equation/specs/Ordinary.antt`,
  `equation/specs/Furnace.antt` and `tests/flaws`.
- J. T. Kajiya, "The rendering equation", SIGGRAPH 1986,
  [doi:10.1145/15922.15902](https://doi.org/10.1145/15922.15902).
