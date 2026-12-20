"""Record Driveline's reference traces with PyChrono (P4-D11, P5-D9).

    python -I tools/references/driveline-pychrono.py [--check]

Builds each of the engine's presets from Chrono's shaft elements: a ChShaft per shaft, with its
inertia and starting speed and angle; ChShaftsTorsionSpring for each spring-damper (stiffness
k, damping c); ChShaftsGear for the gear (transmission ratio 1/n, so the output turns n times
slower); ChShaftsClutch for the clutch (torque limit = the capacity, modulation = the
engagement); and the drive and load torques as each shaft's applied load. In the engine line
the gearbox's inertia J₂, which the engine refers to the gearbox input, is split between
Chrono's input and output shafts as J₂/2 and (J₂/2) n²: the gear holds them together, so the
inertia referred to the input is J₂ either way, and neither shaft is without inertia.

Scenes without a clutch are integrated with Chrono's trapezoidal timestepper and its sparse
QR direct solver, as Vibration Lab's are, with Newton's iterations converged to rounding. A
clutch is a box-constrained (frictional) constraint, which needs a complementarity solver and
Chrono's linearised implicit Euler timestepper, a first-order method: those scenes use the
projected SOR solver (PSOR), asked for 10⁻¹⁴. (ADMM ignores the clutch's limit; APGD honours it
but leaves the engine line's gear violated by 0.07 rad/s at the default resolution however many
iterations it gets, where PSOR holds it to 10⁻¹¹.)

Each preset is recorded at two of the engine's resolutions: `fine` (stepsPerPeriod = 2000,
maxTimestep = 10⁻⁴ s) and `default` (the engine's defaults, 200 and 10⁻³ s), so that the
claim also covers the resolution a host gets without asking (physics review, issue 91). The
engine compares at each and at half of it for its own error estimate. Chrono's step is the
engine's timestep over SUBSTEPS (16), and each case is integrated a second time at half that
step, so the file carries Chrono's own error estimate at every sample (Richardson: a third of
the difference between the two runs for the trapezoidal rule, which is second order; the whole
difference for implicit Euler, which is first order). The traces are of the finer run.

Channels: the time `t` (so the test can check that both sample the same instants), every
shaft's speed and every spring's twist; with a clutch also its slip (ω_a − ω_b), the torque it
passes to its second shaft, and the heat it has made, Σ |torque × slip| × step over Chrono's
steps. Scenes with a clutch are sampled every 2 ms, so that the lock-up is seen closely; the
others every 10 ms or more. Each case also records the clutch's first lock-up time, with its
error estimate: within the first of Chrono's steps in which the slip stops (ending under 10⁻³
of the starting slip and under half the change of the step before), where the slip's rate in
the step before brings it to zero. And it records how well Chrono's solvers met their
constraints, read from the motion rather than from the configured tolerances: Newton's most
iterations in a step against their limit (trapezoidal); the gear's largest violation,
|ω_out − ω_in/n|; and the clutch's largest torque past its capacity, and its largest shortfall
from the capacity in a step that slipped one way throughout (by more than the lock threshold
at both ends).

Writes engines/driveline/reference/pychrono.json, with the Chrono version, this script's
SHA-256 and the case list. With --check, records again and fails if the cases differ (names,
params, timestep, sampling, sample counts) or if any sample of any channel moves by more than
its error estimate.

The engine itself is never imported: the cases are written out here, and the claim in
engines/driveline/src/reference.test.ts checks that they match the manifest's presets.

Environment used for the checked-in file: micromamba, `-c projectchrono -c conda-forge pychrono
python=3.12` (see engines/driveline/reference/README.md).
"""

import hashlib
import json
import math
import pathlib
import sys

import pychrono as chrono

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "engines/driveline/reference/pychrono.json"

# The engine's default params (engines/driveline/src/driveline.ts), and its presets
# (src/manifest.ts) over them. stepsPerPeriod and maxTimestep are the engine's resolution for
# the comparison.
DEFAULTS = dict(
    scene=0,
    J1=1.0,
    J2=1.0,
    J3=1.0,
    k1=1000.0,
    c1=0.5,
    k2=1000.0,
    c2=0.5,
    gearRatio=4.0,
    clutchCapacity=100.0,
    driveTorque=0.0,
    loadTorque=0.0,
    clutch=1.0,
    omega0=0.0,
    twist0=0.05,
)
RESOLUTIONS = {
    "fine": dict(stepsPerPeriod=2000, maxTimestep=1e-4),
    "default": dict(stepsPerPeriod=200, maxTimestep=1e-3),
}
CASES = [
    ("torsional-rig", dict(scene=0, J1=1.0, J2=2.0, k1=1000.0, c1=0.5, twist0=0.05)),
    (
        "three-inertia-rig",
        dict(scene=1, J1=1.0, J2=0.5, J3=2.0, k1=1000.0, c1=0.5, k2=2000.0, c2=0.5, twist0=0.0,
             driveTorque=20.0),
    ),
    ("gear-pair", dict(scene=2, J1=0.5, J2=2.0, gearRatio=4.0, driveTorque=10.0)),
    (
        "clutch-lockup",
        dict(scene=3, J1=0.25, J2=1.0, clutchCapacity=100.0, clutch=1.0, driveTorque=20.0,
             omega0=200.0),
    ),
    (
        "vehicle-launch",
        dict(scene=4, J1=0.2, J2=0.02, J3=135.0, gearRatio=14.0, k1=10000.0, c1=100.0, twist0=0.0,
             clutchCapacity=300.0, clutch=0.7, driveTorque=150.0, loadTorque=100.0, omega0=100.0),
    ),
]
DURATION = {"clutch-lockup": 1.0, "vehicle-launch": 1.0}  # s of simulated time; 2 s otherwise
SAMPLE_INTERVAL = 0.01  # s of simulated time between samples, at least
CLUTCH_SAMPLE_INTERVAL = 0.002  # the same, in the scenes with a clutch
LOCK_THRESHOLD = 1e-3  # of the starting slip: below it, the clutch counts as locked
SUBSTEPS = {"trapezoidal": 16, "euler": 16}  # Chrono steps per engine step, coarser run
CLUTCH_SCENES = (3, 4)


def fastest_rate(p):
    """The engine's `fastestRate`: a bound on the fastest natural frequency or damping rate,
    from each spring's stiffness (damping) times g_a²/M_A + g_b²/M_B, in the same order of
    operations as the engine."""
    scene = p["scene"]
    if scene == 0:
        springs = [(p["k1"], p["c1"], 1**2 / p["J1"] + 1**2 / p["J2"])]
    elif scene == 1:
        springs = [
            (p["k1"], p["c1"], 1**2 / p["J1"] + 1**2 / p["J2"]),
            (p["k2"], p["c2"], 1**2 / p["J2"] + 1**2 / p["J3"]),
        ]
    elif scene == 4:
        # The driveshaft joins the gearbox output (speed ratio 1/n in the gearbox's group, of
        # inertia J₂ referred to its input) to the wheel.
        springs = [(p["k1"], p["c1"], (1 / p["gearRatio"]) ** 2 / p["J2"] + 1**2 / p["J3"])]
    else:
        springs = []
    k2 = 0.0
    c = 0.0
    for k, damping, f in springs:
        k2 += k * f
        c += damping * f
    return max(math.sqrt(k2), c)


def engine_timestep(p):
    """The engine's timestep for params p, by the same formula as `timestep` in the engine."""
    rate = fastest_rate(p)
    if rate == 0:
        return p["maxTimestep"]
    return min(p["maxTimestep"], 2 * math.pi / (rate * p["stepsPerPeriod"]))


def make_system(method):
    system = chrono.ChSystemNSC()
    if method == "trapezoidal":
        system.SetSolver(chrono.ChSolverSparseQR())
        system.SetTimestepperType(chrono.ChTimestepper.Type_TRAPEZOIDAL)
        # Newton's iterations converge to rounding, not to Chrono's default tolerances, so that
        # only the trapezoidal rule's own error is left.
        stepper = chrono.CastToChTimestepperImplicit(system.GetTimestepper())
        stepper.SetRelTolerance(1e-14)
        stepper.SetAbsTolerances(1e-16)
        stepper.SetMaxIters(50)
        stepper.SetStepControl(False)
    else:
        # The clutch's limits are box constraints: ChSolverADMM ignores them (it locks the
        # clutch at once), so a projected solver is needed. APGD honours them but does not hold
        # the engine line's gear (see the docstring); PSOR does.
        solver = chrono.ChSolverPSOR()
        solver.SetMaxIterations(5000)
        solver.SetTolerance(1e-14)
        system.SetSolver(solver)
        system.SetTimestepperType(chrono.ChTimestepper.Type_EULER_IMPLICIT_LINEARIZED)
    return system


def add_shaft(system, inertia, speed=0.0, angle=0.0):
    shaft = chrono.ChShaft()
    shaft.SetInertia(inertia)
    shaft.SetPosDt(speed)
    shaft.SetPos(angle)
    system.Add(shaft)
    return shaft


def add_spring(system, a, b, k, c):
    spring = chrono.ChShaftsTorsionSpring()
    spring.Initialize(a, b)
    spring.SetTorsionalStiffness(k)
    spring.SetTorsionalDamping(c)
    system.Add(spring)


def build(p, method):
    """The case as a Chrono system, and a function reading its channels."""
    system = make_system(method)
    scene = p["scene"]
    if scene in (0, 1):
        s1 = add_shaft(system, p["J1"], p["omega0"], p["twist0"])
        s2 = add_shaft(system, p["J2"])
        add_spring(system, s1, s2, p["k1"], p["c1"])
        shafts = [s1, s2]
        if scene == 1:
            s3 = add_shaft(system, p["J3"])
            add_spring(system, s2, s3, p["k2"], p["c2"])
            shafts.append(s3)
        twists = [(s1, s2)]
        if scene == 1:
            twists.append((s2, s3))
    elif scene == 2:
        n = p["gearRatio"]
        s1 = add_shaft(system, p["J1"], p["omega0"])
        s2 = add_shaft(system, p["J2"], p["omega0"] / n)
        gear = chrono.ChShaftsGear()
        gear.Initialize(s1, s2)
        gear.SetTransmissionRatio(1 / n)
        system.Add(gear)
        shafts = [s1, s2]
        twists = []
    elif scene == 3:
        s1 = add_shaft(system, p["J1"], p["omega0"])
        s2 = add_shaft(system, p["J2"])
        shafts = [s1, s2]
        twists = []
    else:
        n = p["gearRatio"]
        engine = add_shaft(system, p["J1"], p["omega0"])
        box_in = add_shaft(system, p["J2"] / 2)
        box_out = add_shaft(system, p["J2"] / 2 * n * n)
        wheel = add_shaft(system, p["J3"], 0.0, -p["twist0"])
        gear = chrono.ChShaftsGear()
        gear.Initialize(box_in, box_out)
        gear.SetTransmissionRatio(1 / n)
        system.Add(gear)
        add_spring(system, box_out, wheel, p["k1"], p["c1"])
        s1, s2 = engine, box_in
        shafts = [engine, box_in, wheel]
        twists = [(box_out, wheel)]
    clutch = None
    gear_pair = None
    if scene == 2:
        gear_pair = (s1, s2, p["gearRatio"])
    elif scene == 4:
        gear_pair = (box_in, box_out, p["gearRatio"])
    if scene in CLUTCH_SCENES:
        clutch = chrono.ChShaftsClutch()
        clutch.Initialize(s1, s2)
        clutch.SetTorqueLimit(p["clutchCapacity"])
        clutch.SetModulation(p["clutch"])
        system.Add(clutch)
    shafts[0].SetAppliedLoad(p["driveTorque"])
    shafts[-1].SetAppliedLoad(-p["loadTorque"])

    def read():
        out = {"t": system.GetChTime()}
        out.update({f"omega{i + 1}": s.GetPosDt() for i, s in enumerate(shafts)})
        for j, (a, b) in enumerate(twists):
            out[f"twist{j + 1}"] = a.GetPos() - b.GetPos()
        if clutch is not None:
            out["clutchSlip"] = s1.GetPosDt() - s2.GetPosDt()
            # The torque the clutch exerts on its second shaft (the engine's clutchTorque).
            out["clutchTorque"] = clutch_torque()
        return out

    def clutch_torque():
        return -clutch.GetReaction1() if clutch is not None else 0.0

    def gear_residual():
        if gear_pair is None:
            return 0.0
        a, b, n = gear_pair
        return abs(b.GetPosDt() - a.GetPosDt() / n)

    def slip():
        return s1.GetPosDt() - s2.GetPosDt() if clutch is not None else 0.0

    return system, read, dict(torque=clutch_torque, gear=gear_residual, slip=slip)


def simulate(p, method, h, steps_per_sample, samples):
    """Chrono's channels every steps_per_sample steps of h, starting with t = 0; the clutch's
    lock-up time (None if it never locks for good); and how well the solver converged."""
    system, read, probe = build(p, method)
    first = read()
    channels = {key: [value] for key, value in first.items()}
    if "clutchSlip" in channels:
        channels["clutchLoss"] = [0.0]
    heat = 0.0
    slips = [(0.0, probe["slip"]())]
    stepper = chrono.CastToChTimestepperImplicit(system.GetTimestepper())
    # The constraints are checked from what Chrono did, not from its solvers' tolerances: the
    # gear's violation; the clutch's torque past its capacity; and, in a step that slipped one
    # way throughout (by more than the lock threshold at both ends), its shortfall from the
    # capacity. Newton's iterations (trapezoidal) are counted against their limit.
    cap = p["clutchCapacity"] * p["clutch"]
    stats = dict(maxNewtonIterations=0, newtonLimit=0, gearResidual=0.0,
                 overCapacity=0.0, slidingShortfall=0.0)
    if method != "euler":
        stats["newtonLimit"] = stepper.GetMaxIters()
    threshold = LOCK_THRESHOLD * abs(probe["slip"]())
    for _ in range(samples):
        for _ in range(steps_per_sample):
            before = probe["slip"]()
            system.DoStepDynamics(h)
            if method != "euler":
                stats["maxNewtonIterations"] = max(
                    stats["maxNewtonIterations"], stepper.GetNumStepIterations()
                )
            stats["gearResidual"] = max(stats["gearResidual"], probe["gear"]())
            if "clutchSlip" in channels:
                sl = probe["slip"]()
                tq = probe["torque"]()
                heat += abs(tq * sl) * h
                slips.append((system.GetChTime(), sl))
                stats["overCapacity"] = max(stats["overCapacity"], abs(tq) - cap)
                if before * sl > 0 and min(abs(before), abs(sl)) > threshold:
                    stats["slidingShortfall"] = max(stats["slidingShortfall"], cap - abs(tq))
        for key, value in read().items():
            channels[key].append(value)
        if "clutchSlip" in channels:
            channels["clutchLoss"].append(heat)
    # The first lock-up: within the first of Chrono's steps to end with the slip under the
    # threshold and under half the change of the step before (so the slip stopped in it rather
    # than kept closing), at the time the slip's rate over the step before brings it to zero,
    # clipped to the step. The threshold then adds no bias.
    lock = None
    for i in range(2, len(slips)):
        (t0, s0), (t1, s1) = slips[i - 2], slips[i - 1]
        if abs(slips[i][1]) < threshold and abs(slips[i][1]) < 0.5 * abs(s1 - s0):
            rate = (s1 - s0) / (t1 - t0)
            lock = t1 - s1 / rate if rate != 0 else slips[i][0]
            lock = min(max(lock, t1), slips[i][0])
            break
    return channels, lock, stats


def record():
    cases = []
    for resolution, res in RESOLUTIONS.items():
        for name, over in CASES:
            p = dict(DEFAULTS, **over, **res)
            method = "euler" if p["scene"] in CLUTCH_SCENES else "trapezoidal"
            order = 1 if method == "euler" else 2
            sub = SUBSTEPS[method]
            dt = engine_timestep(p)
            interval = CLUTCH_SAMPLE_INTERVAL if p["scene"] in CLUTCH_SCENES else SAMPLE_INTERVAL
            # Even, so that the engine's run at half the resolution samples at the same times.
            every = 2 * math.ceil(interval / (2 * dt))
            samples = round(DURATION.get(name, 2.0) / (dt * every))
            coarse, lock_c, _ = simulate(p, method, dt / sub, every * sub, samples)
            fine, lock_f, stats = simulate(p, method, dt / (2 * sub), every * 2 * sub, samples)
            errors = {
                key: [abs(a - b) / (2**order - 1) for a, b in zip(coarse[key], fine[key])]
                for key in fine
            }
            case = {
                "name": name,
                "resolution": resolution,
                "params": p,
                "dt": dt,
                "every": every,
                "chronoStep": dt / (2 * sub),
                "chronoMethod": method,
                "channels": fine,
                "errors": errors,
                "solver": stats,
            }
            if lock_f is not None and lock_c is not None:
                case["lockTime"] = lock_f
                case["lockTimeError"] = abs(lock_c - lock_f) / (2**order - 1)
            cases.append(case)
            print(
                f"{name} ({resolution}): {samples} samples, Chrono {method} step "
                f"{dt / (2 * sub):.3e} s, lock {lock_f}, solver {stats}",
                file=sys.stderr,
            )
    script = pathlib.Path(__file__).read_bytes()
    return {
        "engine": "driveline",
        "reference": "PyChrono",
        "chronoVersion": chrono_version(),
        "script": "tools/references/driveline-pychrono.py",
        "scriptSha256": hashlib.sha256(script).hexdigest(),
        "model": "ChShaft per shaft; ChShaftsTorsionSpring, ChShaftsGear (ratio 1/n) and ChShaftsClutch (limit × modulation); drive and load as applied loads",
        "integrator": "Without a clutch: ChTimestepperTrapezoidal with ChSolverSparseQR, Newton tolerances 1e-14 relative and 1e-16 absolute. With a clutch: Euler implicit linearised with ChSolverPSOR, tolerance 1e-14, at most 5,000 iterations",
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
    and every channel must have the same samples, before any sample is compared. Then each
    sample must agree within the new run's own error estimate (at least 10⁻¹², for rounding)."""
    bad = []
    names = [(c["name"], c["resolution"]) for c in old["cases"]]
    if names != [(c["name"], c["resolution"]) for c in new["cases"]]:
        return [f"cases differ: {names} → {[(c['name'], c['resolution']) for c in new['cases']]}"]
    for a, b in zip(old["cases"], new["cases"]):
        for key in ("params", "dt", "every", "chronoStep", "chronoMethod"):
            if a[key] != b[key]:
                bad.append(f"{a['name']}: {key} {a[key]} → {b[key]}")
        if sorted(a["channels"]) != sorted(b["channels"]):
            bad.append(f"{a['name']}: channels {sorted(a['channels'])} → {sorted(b['channels'])}")
            continue
        for ch in a["channels"]:
            lengths = {len(a["channels"][ch]), len(b["channels"][ch]), len(b["errors"][ch])}
            if len(lengths) != 1:
                bad.append(f"{a['name']} {ch}: sample counts differ")
                continue
            for i, (y0, y1, e) in enumerate(zip(a["channels"][ch], b["channels"][ch], b["errors"][ch])):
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
        print("The reference traces reproduce, channel for channel.", file=sys.stderr)
        return
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, indent=1) + "\n")
    print(f"Wrote {OUT.relative_to(ROOT)}", file=sys.stderr)


if __name__ == "__main__":
    main()
