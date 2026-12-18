# Vibration Lab's reference traces

`pychrono.json` holds traces of the four presets computed by
[Project Chrono](https://projectchrono.org) through PyChrono (P4-D11, P5-D9). The claim
`vibration-lab/pychrono` in [`../src/reference.test.ts`](../src/reference.test.ts) compares the
engine with them in CI, which needs no Chrono.

- **Recorded by** [`tools/references/vibration-lab-pychrono.py`](../../../tools/references/vibration-lab-pychrono.py).
  The file names the script's SHA-256, and a test checks it, so a changed script needs a new
  recording.
- **Chrono version:** the file's `chronoVersion`. The checked-in file was recorded on
  2026-12-18 with `pychrono` 11.0.0.dev20363 from the `projectchrono` conda channel, Python
  3.12, Linux x86-64.
- **The Chrono model:** a body of mass m joined to a fixed ground body by a `ChLinkTSDA`
  spring-damper along x (stiffness k, damping c, rest length 1 m), driven by a `ChForce` along x
  whose magnitude follows a `ChFunctionSine`. No gravity and no joint: the body starts on the x
  axis, moving along it, and stays there. `ChTimestepperTrapezoidal` with the sparse QR solver,
  its Newton iterations converged to rounding.
- **Resolution:** the engine at 2000 steps a period; Chrono at a step 32 times smaller, and once
  more at 16 times smaller for its error estimate (`xError`, `vError`: a third of the difference,
  since the trapezoidal rule is second order).

To record again (CI does not; P5-D9's re-recording job is a later step):

```bash
micromamba create -p ./chrono -c projectchrono -c conda-forge pychrono python=3.12
./chrono/bin/python -I tools/references/vibration-lab-pychrono.py          # writes pychrono.json
./chrono/bin/python -I tools/references/vibration-lab-pychrono.py --check  # compares, writes nothing
```

For the free presets the engine's implicit midpoint rule and Chrono's trapezoidal rule are the
same map on a linear system, so the comparison checks two independent implementations of one
method; with the drive they differ (the engine takes the force at each step's midpoint, Chrono
averages its ends), and both converge to the same solution.
