"""Record Vibration Lab's reference traces with PyChrono (P4-D11, P5-D9).

    python -I tools/references/vibration-lab-pychrono.py [--check]

Builds each case as a Chrono model: a body of mass m, free in space with no gravity, joined to
a fixed ground body by a ChLinkTSDA spring-damper (stiffness k, damping c, rest length 1 m)
along x, and driven along x by a ChForce whose magnitude is modulated by a ChFunctionSine. The
body starts at displacement x0 with velocity v0 along x, so it stays on the x axis without a
joint. Chrono integrates it with its trapezoidal timestepper and the sparse QR direct solver.

The engine is compared at stepsPerPeriod = 2000, and at 1000 for its own error estimate. Chrono's step is that timestep over 16, and
each case is integrated a second time at half that step, so the file carries Chrono's own error
estimate at every sample (Richardson: the trapezoidal rule is second order, so the error of the
finer run is about a third of the difference between the two). The traces are of the finer run.

Writes engines/vibration-lab/reference/pychrono.json, with the Chrono version, this script's
SHA-256 and the case list. With --check, records again and fails if the cases differ (names,
params, timestep, sampling, sample counts) or if any sample of x or v moves by more than its
error estimate; this is what CI's re-recording job would run (P5-D9).

The engine itself is never imported: the cases are written out here, and the claim in
engines/vibration-lab/src/reference.test.ts checks that they match the manifest's presets.

Environment used for the checked-in file: micromamba, `-c projectchrono -c conda-forge pychrono
python=3.12` (see engines/vibration-lab/reference/README.md).
"""

import hashlib
import json
import math
import pathlib
import sys

import pychrono as chrono

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "engines/vibration-lab/reference/pychrono.json"

# The engine's default params (engines/vibration-lab/src/vibration-lab.ts), and its presets
# (src/manifest.ts) over them. stepsPerPeriod is the engine's resolution for the comparison.
DEFAULTS = dict(m=1.0, k=100.0, c=1.0, driveAmplitude=0.0, driveFrequency=10.0, x0=0.1, v0=0.0)
STEPS_PER_PERIOD = 2000
CASES = [
    ("free-decay", dict(c=1.0, driveAmplitude=0.0, x0=0.1, v0=0.0)),
    ("critically-damped", dict(c=20.0, driveAmplitude=0.0, x0=0.1, v0=0.0)),
    ("overdamped", dict(c=50.0, driveAmplitude=0.0, x0=0.1, v0=0.0)),
    ("driven-resonance", dict(c=1.0, driveAmplitude=1.0, driveFrequency=10.0, x0=0.0, v0=0.0)),
]
DURATION = 10.0  # s, simulated time per case
SAMPLE_INTERVAL = 0.03  # s of simulated time between samples, at least
SUBSTEPS = 16  # Chrono steps per engine step, for the recorded run's coarser half


def engine_timestep(p):
    """The engine's timestep for params p, by the same formula as `timestep` in the engine."""
    rate = max(math.sqrt(p["k"] / p["m"]), p["c"] / p["m"])
    n = p["stepsPerPeriod"] * max(1, math.ceil(rate / p["driveFrequency"]))
    return 2 * math.pi / (p["driveFrequency"] * n)


def simulate(p, h, steps_per_sample, samples):
    """Chrono's x and v of the body every steps_per_sample steps of h, starting with t = 0."""
    system = chrono.ChSystemNSC()
    system.SetGravitationalAcceleration(chrono.ChVector3d(0, 0, 0))
    ground = chrono.ChBody()
    ground.SetFixed(True)
    system.Add(ground)
    rest = 1.0
    body = chrono.ChBody()
    body.SetMass(p["m"])
    body.SetPos(chrono.ChVector3d(rest + p["x0"], 0, 0))
    body.SetPosDt(chrono.ChVector3d(p["v0"], 0, 0))
    system.Add(body)
    spring = chrono.ChLinkTSDA()
    spring.Initialize(
        ground, body, False, chrono.ChVector3d(0, 0, 0), chrono.ChVector3d(rest + p["x0"], 0, 0)
    )
    spring.SetRestLength(rest)
    spring.SetSpringCoefficient(p["k"])
    spring.SetDampingCoefficient(p["c"])
    system.AddLink(spring)
    drive = chrono.ChForce()
    body.AddForce(drive)
    drive.SetMode(chrono.ChForce.FORCE)
    drive.SetAlignment(chrono.ChForce.WORLD_DIR)
    drive.SetDirAbs(chrono.ChVector3d(1, 0, 0))
    drive.SetForceMagnitude(p["driveAmplitude"])
    drive.SetMagnitudeModulation(
        chrono.ChFunctionSine(1.0, p["driveFrequency"] / (2 * math.pi), 0.0)
    )
    system.SetSolver(chrono.ChSolverSparseQR())
    system.SetTimestepperType(chrono.ChTimestepper.Type_TRAPEZOIDAL)
    # Newton's iterations converge to rounding, not to Chrono's default tolerances, so that
    # only the trapezoidal rule's own error is left (the defaults leave about 10⁻⁶ of x₀).
    stepper = chrono.CastToChTimestepperImplicit(system.GetTimestepper())
    stepper.SetRelTolerance(1e-14)
    stepper.SetAbsTolerances(1e-16)
    stepper.SetMaxIters(50)
    stepper.SetStepControl(False)
    xs, vs = [p["x0"]], [p["v0"]]
    for _ in range(samples):
        for _ in range(steps_per_sample):
            system.DoStepDynamics(h)
        xs.append(body.GetPos().x - rest)
        vs.append(body.GetPosDt().x)
    return xs, vs


def record():
    cases = []
    for name, over in CASES:
        p = dict(DEFAULTS, **over, stepsPerPeriod=STEPS_PER_PERIOD)
        dt = engine_timestep(p)
        # Even, so that the engine's run at half the resolution samples at the same times.
        every = 2 * math.ceil(SAMPLE_INTERVAL / (2 * dt))
        samples = round(DURATION / (dt * every))
        coarse_x, coarse_v = simulate(p, dt / SUBSTEPS, every * SUBSTEPS, samples)
        fine_x, fine_v = simulate(p, dt / (2 * SUBSTEPS), every * 2 * SUBSTEPS, samples)
        cases.append(
            {
                "name": name,
                "params": p,
                "dt": dt,
                "every": every,
                "chronoStep": dt / (2 * SUBSTEPS),
                "x": fine_x,
                "v": fine_v,
                "xError": [abs(a - b) / 3 for a, b in zip(coarse_x, fine_x)],
                "vError": [abs(a - b) / 3 for a, b in zip(coarse_v, fine_v)],
            }
        )
        print(f"{name}: {samples} samples, Chrono step {dt / (2 * SUBSTEPS):.3e} s", file=sys.stderr)
    script = pathlib.Path(__file__).read_bytes()
    return {
        "engine": "vibration-lab",
        "reference": "PyChrono",
        "chronoVersion": chrono_version(),
        "script": "tools/references/vibration-lab-pychrono.py",
        "scriptSha256": hashlib.sha256(script).hexdigest(),
        "model": "ChBody joined to a fixed ground by ChLinkTSDA (k, c, rest 1 m) along x, driven by ChForce × ChFunctionSine; no gravity, no joint",
        "integrator": "ChTimestepperTrapezoidal with ChSolverSparseQR, Newton tolerances 1e-14 relative and 1e-16 absolute",
        "cases": cases,
    }


def chrono_version():
    """The installed pychrono package's version, from conda's metadata where pip has none."""
    try:
        from importlib.metadata import version

        return version("pychrono")
    except Exception:
        meta = pathlib.Path(sys.prefix) / "conda-meta"
        for f in sorted(meta.glob("pychrono-*.json")):
            return json.loads(f.read_text())["version"]
    return "unknown"


def compare(old, new):
    """What differs between a checked-in recording and a new one, as messages; empty if none.

    The cases must match one for one, by name, params, timestep, sampling and Chrono's step,
    and every channel must have the same number of samples, before any sample is compared:
    zip would stop at the shorter list and skip what it could not pair. Then each sample of x
    and of v must agree within the new run's own error estimate (at least 10⁻¹² in m or m/s,
    for rounding)."""
    bad = []
    names = [c["name"] for c in old["cases"]]
    if names != [c["name"] for c in new["cases"]]:
        return [f"cases differ: {names} → {[c['name'] for c in new['cases']]}"]
    for a, b in zip(old["cases"], new["cases"]):
        for key in ("params", "dt", "every", "chronoStep"):
            if a[key] != b[key]:
                bad.append(f"{a['name']}: {key} {a[key]} → {b[key]}")
        lengths = {f"{w} {ch}": len(c[ch]) for w, c in (("old", a), ("new", b))
                   for ch in ("x", "v", "xError", "vError")}
        if len(set(lengths.values())) != 1:
            bad.append(f"{a['name']}: sample counts differ: {lengths}")
            continue
        for ch in ("x", "v"):
            for i, (y0, y1, e) in enumerate(zip(a[ch], b[ch], b[ch + "Error"])):
                if abs(y0 - y1) > max(e, 1e-12):
                    bad.append(f"{a['name']} {ch} sample {i}: {y0} → {y1}")
    return bad


def main():
    data = record()
    if "--check" in sys.argv:
        bad = compare(json.loads(OUT.read_text()), data)
        if bad:
            print("\n".join(bad[:20]), file=sys.stderr)
            sys.exit(1)
        print("The reference traces reproduce, x and v, sample for sample.", file=sys.stderr)
        return
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, indent=1) + "\n")
    print(f"Wrote {OUT.relative_to(ROOT)}", file=sys.stderr)


if __name__ == "__main__":
    main()
