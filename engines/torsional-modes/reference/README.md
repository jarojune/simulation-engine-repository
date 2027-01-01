# Torsional Modes' references

Two other programs, recorded once and checked in (P4-D11, P6-D9). The claims in
[`../src/reference.test.ts`](../src/reference.test.ts) compare the engine with them in CI, which needs
neither. Each file names its script's SHA-256, and a test checks it, so a changed script needs a new
recording. Both were recorded on 2027-01-01, on Linux x86-64.

## `ross.json`: natural frequencies

- **Recorded by**
  [`tools/references/torsional-modes-ross.py`](../../../tools/references/torsional-modes-ross.py), with
  ROSS 3.2.0 from PyPI, SciPy 1.18.1, Python 3.13.
- **What it holds:** every natural frequency of the engine's four example lines, with the lines as they
  were. A test checks that they are still the examples.
- **The model:** a ROSS `ShaftElement` for each spring, its diameter chosen for the stiffness, and a
  `DiskElement` for each inertia, in twist only. ROSS joins gears by an elastic mesh; the script imposes
  the ratio on the matrices instead, since the engine's teeth are rigid
  ([step 0's check](../../../docs/spikes/phase6-references.md), section 1).

```bash
python -m venv ross && ross/bin/pip install ross-rotordynamics==3.2.0
ross/bin/python -I tools/references/torsional-modes-ross.py [--check]
```

## `driveline.json`: motion in time

- **Recorded by**
  [`tools/references/torsional-modes-driveline.ts`](../../../tools/references/torsional-modes-driveline.ts),
  with `@simengr/driveline` at the version the file names. Engines may not import each other, so its
  motion is recorded.
- **What it holds:** three undamped lines let go from a twist of 0.01 rad, every 20th of 2,000 steps; and
  four runs of a damped line under a swinging torque, with the part of the twist at the torque's
  frequency once the start has died away.
- **When it changes:** a Driveline release that changes its numbers needs a new recording.

```bash
pnpm exec tsx tools/references/torsional-modes-driveline.ts [--check]
```
