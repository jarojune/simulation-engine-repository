# Vibration Lab: build notes (phase 5, step 1)

**Status: written 2026-12-18**, with the first pull request of step 1. It records the numbers
behind the engine's choices and tolerances, and every place where the
[engine authoring guide](../engine-authoring.md) or the step 7b tools fell short, as the
[phase 5 plan](../phase-5-plan.md) asks. Measured on an Intel Xeon 2.10 GHz cloud VM (4 vCPUs),
Linux 6.18, Node 22.23.5, at commit `3749254` plus this pull request.

## 1. What was built

`pnpm new-engine vibration-lab --title "Vibration Lab"`, then the template's damped oscillator
extended to

$$m\,\ddot x + c\,\dot x + k\,x = F_0\sin\Omega t + u,$$

with params m, k, c (SI, on the registry quantities of P5-D4), the drive's amplitude and
angular frequency, the starting state and a step count; one live input, the force u; and an
energy ledger with three flows (the drive's work, the input's work, the damper's loss). The
integrator stays the template's implicit midpoint rule, with the force taken at each step's
midpoint, so the ledger still closes to rounding.

Two choices the template did not have to make:

- **The timestep divides the drive period.** h = 2π/(ΩN), with N = `stepsPerPeriod` ×
  max(1, ⌈max(ω₀, c/m)/Ω⌉). A steady state then repeats exactly every N steps, so amplitude and
  phase come out of a whole number of periods with no windowing error. c/m is in the rate
  because the midpoint rule is A-stable but not L-stable: at the template's timestep an
  overdamped run with c/m ≫ ω₀ rings (R(λh) → −1).
- **The ledger's scale is the turnover**, E₀ plus the size of every transfer, not E₀ as in the
  template: a driven run from rest has E₀ = 0.

## 2. Claims and their margins

Measured over one run of the tests at the default seeds. "Ratio" is measured ÷ tolerance.

| Claim                | Cases                                          | Measured                                      | Ratio         | Where the tolerance comes from                      |
| -------------------- | ---------------------------------------------- | --------------------------------------------- | ------------- | --------------------------------------------------- |
| `free-decay`         | ζ = 0.05, 1, 2.5                               | 8.9 × 10⁻⁶ to 6.4 × 10⁻⁸ m                    | 0.990         | t h² x‴(t)/12, the leading error, + 1 %             |
| `frequency-response` | Ω/ω₀ = 0.3, 0.9, 0.98, 1, 1.02, 1.1, 3         | 3.9 × 10⁻⁶ to 1.6 × 10⁻³                      | 0.985–0.990   | the exact discrete response (below), + 1 % and 10⁻⁹ |
| `step-response`      | F = 5 N, ζ = 0.05, x and v                     | 1.2 × 10⁻⁶ m, 1.2 × 10⁻⁵ m/s                  | 0.990         | t h² x‴/12 and t h² x⁗/12, + 1 %                    |
| `resonance-accuracy` | ζ = 0.005 at ω₀, 200 steps a period            | 9.4 × 10⁻⁵, 0.0165 rad                        | 0.09, 0.82    | 10⁻³ and 0.02 rad: the envelope's promise           |
| `static-deflection`  | F = 7 N, ζ = 0.5                               | 4.0 × 10⁻¹⁵ relative                          | 0.14          | 4u/(1 − ρ) + κρⁿ: the slow mode's contraction       |
| `second-order`       | driven, 100 → 200 → 400 steps                  | order 2.0003, 2.00008                         | 0.03, 0.008   | ± 0.01, from the next term's size                   |
| `energy-ledger`      | 50 random runs × 20,000 steps; 3 corners × 10⁶ | 2.2 × 10⁻¹²; ≤ 1.7 × 10⁻¹¹ of the turnover    | 0.06; ≤ 0.009 | 16u a step (section 3); 2 × 10⁻⁹ at 10⁶             |
| `pychrono`           | the four presets, 10 s each, x and v           | 1.2 × 10⁻⁹ to 1.6 × 10⁻⁶ m; to 1.6 × 10⁻⁵ m/s | 0.907         | the two methods' Richardson estimates, + 10 %       |

`step-response`, `resonance-accuracy`, the ledger's corners and the velocity half of `pychrono`
were added after the physics review (issue #76); the reviewer's guide lists every change.

The analytic claims sit at 0.99 because the analysis is exact to leading order: the measured
error _is_ the predicted error, and the 1 % is room for the next term. Each test also checks
the other side (the error reaches 99 % of the prediction, or the measured response equals the
discrete prediction to 10⁻⁹), so a claim cannot pass by being loose.

**The discrete frequency response.** Putting xₙ = Im(X̂ e^{iΩtₙ}) into the update, with the
force at each step's midpoint, gives X̂ (k − mΩ̂² + icΩ̂) = F₀ sec(Ωh/2), with
Ω̂ = (2/h) tan(Ωh/2). So the engine's steady state is the analytic response at a slightly higher
frequency, times sec(Ωh/2), and the error in amplitude and phase is known in closed form. At the
default 200 steps a period the amplitude error is 1.7 × 10⁻⁴ at resonance and the phase error
1.6 × 10⁻³ rad at 0.98 ω₀, where the phase turns fastest.

`pnpm seed-sweep:engine vibration-lab --runs 200` (random bases, 2026-12-18): 35 tests, 7,000
test runs, none failed. The engine draws no random numbers, but the ledger claim draws its
random runs from the seed, so the sweep checks it over 200 × 50 random parameter sets.

The `pychrono` ratio is 0.907 = 1/1.1 because the engine's own error estimate is almost the whole
gap: Chrono's error is 10³ times smaller at its finer step.

## 3. The energy ledger's bound

The template allows 4u (u = 2⁻⁵³) of E₀ a step. A first claim at 8u of the turnover passed at
its seed, at 1u a step, but a sweep of 2,400 random runs (2,000 and 20,000 steps, random params,
drive and input force over their whole ranges) found up to **11.0u a step**, in heavily
overdamped runs with a small stiffness and a short step: the state barely changes, so the
rounding of x₁ and v₁ (about 6u each, so 12u of E) repeats in sign every step. The bound was
then derived again from that analysis, as 16u of the turnover a step, and the manifest's bound
raised to 2 × 10⁻⁹ of the turnover for 10⁶ steps (1.8 × 10⁻⁹ at 16u). The claim's tolerance
moved before any recording or review, so ADR 0024 does not apply; it is recorded here because
the template's figure did not carry over.

## 4. PyChrono

- **Installed in a cloud session** with micromamba (from github.com) and the `projectchrono`
  conda channel (conda.anaconda.org is allowed): `pychrono` 11.0.0.dev20363, Python 3.12, in
  about two minutes. So P4-D11's references can be recorded in a session, without the owner's
  machine.
- **The model:** a free body joined to ground by a `ChLinkTSDA` along x, driven by a `ChForce`
  modulated by a `ChFunctionSine`. No joint is needed: with no gravity and a start on the x
  axis, the body stays on it.
- **Chrono's defaults are not a reference.** With the default Newton tolerances, the
  trapezoidal stepper's error at a 10 µs step was 4.6 × 10⁻⁷ m on 0.1 m, 60 times its
  discretisation error, and its Richardson estimate missed it. Tightening the tolerances to
  10⁻¹⁴ relative and 10⁻¹⁶ absolute left 5.86 × 10⁻¹⁰ m, matching the estimate to three figures.
  `ChTimestepperHHT` with α = 0 was only first order in this test; the trapezoidal stepper is
  second order. Both settings are in the script, with the reason.
- **Recording takes about a minute** for the four presets at two resolutions; the file is
  310 kB.

## 5. A run replayed in Python

A run record of `driven-resonance` (2,000 steps, the input force set at step 1,000, the damper
changed at step 1,600, checkpoints every 200 steps), made with the runtime's `EngineDriver`,
replays bit for bit through `clients/python/replay.py` and `simengr serve --engine
engines/vibration-lab/src/vibration-lab.ts`:

```text
MATCHED  driven.json: vibration-lab 0.1.0, 2000 steps, 11 checkpoints bit for bit
```

The CLI serves an engine it does not depend on through `--engine`, so a private engine needs no
change to `@simengr/protocol`.

**With the gallery page (second pull request of step 1).** CI's browser tests record a run of
every preset in Chromium's Web Worker, and CI replays them in Python. The gallery's "Use it"
snippets run `npx simengr` with no `--engine`, so `@simengr/protocol` now depends on the engine
and serves it by id, as the plan's package dependencies say for every phase 5 engine. Three presets and the demo's link
match bit for bit; `driven-resonance` differs from step 50 in the last bit of `driveWork`
(0.004160468380727235 recorded in Chromium, …236 replayed in Node). `Math.sin` differs between
the two V8s, as P4-D8 found for `Math.exp`; the free presets call `sin` only at zero amplitude.
So Vibration Lab joins the lenient engines in CI's replay until the kernel's exact `sin` lands,
which is what P5-D3 foresaw.

## 6. Where the guide and the tools fell short

1. **`pnpm new-engine` left a placeholder in the model card and README.** Prettier rewrites
   `__ENGINE_TITLE__` in the template's Markdown as bold text, `**ENGINE_TITLE**`, which the
   scaffold did not replace, so the card's first line was `# **ENGINE_TITLE**: model card`. The
   template's own tests do not read the title, so CI's throwaway engine passed. Fixed here: the
   scaffold replaces both forms, and the CI job now fails if a placeholder is left.
2. **A ledger scaled by E₀ fails a run from rest.** The guide says only "relative to a `scale`
   observable"; a new engine needs an observable that bounds every term of its ledger. Added to
   the guide.
3. **A sweep from `@simengr/runtime` cannot give amplitude and phase.** The plan asked for the
   frequency-response claim to use one, but `sweep` reports the average of each observable,
   and amplitude and phase need products of an observable with the drive's phase. The claim runs
   the engine directly. An engine that wants it through a sweep needs lock-in observables (x sin
   Ωt, x cos Ωt), which would exist only for the test, so none was added.
4. **The registry already had a quantity with a damping coefficient's dimension.** `zeta` is
   "Drag coefficient" (kg/s), with the symbol ζ, which mechanical engineers use for the damping
   ratio. P5-D4's damping coefficient was added as `cdamp` (N·s/m, symbol c); the two share a
   dimension, as `F` and `W` share none. Worth a line in step 2's ADR.
5. **The kernel's units have no `rad` or `Hz`**, so an angular frequency must be declared by
   its quantity id (`omega`), not by a dimension with `unit: 'rad/s'`.
6. **The guide had no layout for reference traces.** This engine puts the script in
   `tools/references/<engine>-<reference>.py`, the traces and a README in the engine's
   `reference/` folder, and the claim in `src/reference.test.ts`, which also checks the script's
   SHA-256 and that the cases are the manifest's presets. Added to the guide as this engine's
   convention; P5-D9's re-recording job in CI is still to come.
7. **The template's numbers do not carry over.** Its ledger bound (section 3) and its cost both
   needed measuring again. The guide says so for cost; it now says so for the ledger too.
8. **The gallery has three lists, not two.** Besides `ENGINE_PACKAGES` and the demo's
   `ENGINES`, `LOAD` in `apps/gallery/src/demo/demo.ts` loads each page's demo. Without it the
   page builds and says "No live demo", and the browser tests time out waiting for the play
   button. The guide's section 11 now names it.
9. **Chromium and Node already disagree on `Math.sin`** (section 5), so the engine is lenient in
   CI's Python replay until the kernel's exact maths.
