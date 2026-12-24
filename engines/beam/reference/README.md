# Beam's references

Two outside programs, recorded once and checked in (P4-D11, P6-D9). The claims `beam/pychrono` and
`beam/ross` in [`../src/reference.test.ts`](../src/reference.test.ts) compare the engine with them in
CI, which needs neither. Each file names its script's SHA-256, and a test checks it, so a changed
script needs a new recording. Both were recorded on 2026-12-24, on Linux x86-64.

## `pychrono.json`: motion

- **Recorded by** [`tools/references/beam-pychrono.py`](../../../tools/references/beam-pychrono.py),
  with `pychrono` 11.0.0.dev20461 from the `projectchrono` conda channel, Python 3.12.
- **What it holds:** deflection and velocity at the load, for the three presets, over 5 periods of the
  first mode at the engine's own timestep, with an error estimate for every sample.
- **The model:** `ChElementBeamEuler` elements with lumped mass, 64 and 128 of them, extrapolated to
  none on the elements' second-order error. The estimate is a third of the distance to the same
  extrapolation from 32 and 64.
- **Settings that matter:** the stiffness-proportional damping is the engine's β, and the artificial
  rotary inertia is zero. Left at 10⁻⁶, the value step 0 of the plan suggested, that inertia was the
  largest difference between the two programs.

```bash
micromamba create -p ./chrono -c projectchrono -c conda-forge pychrono python=3.12
./chrono/bin/python -I tools/references/beam-pychrono.py          # writes pychrono.json, 4 minutes
./chrono/bin/python -I tools/references/beam-pychrono.py --check  # compares, writes nothing
```

## `ross.json`: natural frequencies

- **Recorded by** [`tools/references/beam-ross.py`](../../../tools/references/beam-ross.py), with ROSS
  3.2.0 from PyPI, SciPy 1.18.1, Python 3.13.
- **What it holds:** six frequencies of two round steel shafts, for each support, with 8, 16 and 32
  elements: 18 cases.
- **The model:** ROSS's `ShaftElement` without shear, rotary inertia or gyroscopic effects. That is the
  engine's own element, so the two should agree to rounding.

```bash
python -m venv ross && ross/bin/pip install ross-rotordynamics==3.2.0
ross/bin/python -I tools/references/beam-ross.py [--check]
```
