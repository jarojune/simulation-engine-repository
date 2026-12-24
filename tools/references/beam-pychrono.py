"""Record Beam's reference traces with PyChrono (P4-D11, P6-D9).

    python -I tools/references/beam-pychrono.py [--check]

Builds each preset as a Chrono finite element model: ChElementBeamEuler elements along x, bending
in the x-y plane, with no gravity. Chrono integrates it with its trapezoidal timestepper and the
sparse QR direct solver, at the engine's own timestep. On a linear beam under a load held constant
the trapezoidal rule and the engine's method are the same map, so the two share their error in time
and differ in space.

Three things to know about the model (docs/spikes/phase6-references.md, section 2):

- Chrono lumps an element's mass at its nodes; the engine spreads it (the consistent mass matrix).
  Chrono's error therefore falls as the square of the element's length. Each case runs with 32, 64
  and 128 elements, and the recorded trace is the 64 and 128 runs extrapolated to none. The file
  carries an error estimate for every sample: a third of the distance to the 32 and 64 runs
  extrapolated the same way, which is generous, since that distance should fall by 16.
- Chrono's defaults add rotary inertia and damping of their own. Both are set here. The inertia is
  set to zero: even a factor of 10^-6 slows the first mode by enough to see (3 parts in 10^5 of the
  peak after 2.5 periods).
- Chrono's elements follow large rotations; the engine's theory is linear. The loads are scaled
  down by 10^4 and the deflections scaled back up, which leaves nothing of the difference.

Writes engines/beam/reference/pychrono.json, with the Chrono version, this script's SHA-256 and the
case list. With --check, records again and fails if a case or any sample differs by more than its
error estimate.

The engine itself is never imported: the cases are written out here, and the claim in
engines/beam/src/reference.test.ts checks that they match the manifest's presets.

Environment used for the checked-in file: micromamba, `-c projectchrono -c conda-forge pychrono
python=3.12` (see engines/beam/reference/README.md).
"""

import hashlib
import json
import math
import multiprocessing
import pathlib
import sys

import pychrono as chrono
import pychrono.fea as fea

ROOT = pathlib.Path(__file__).resolve().parents[2]
SCRIPT = "tools/references/beam-pychrono.py"
OUT = ROOT / "engines/beam/reference/pychrono.json"

# The engine's default params (engines/beam/src/beam.ts), and its presets (src/manifest.ts) over
# them. The comparison runs the engine with its most elements.
DEFAULTS = dict(
    EI=875, rhoA=3.925, L=1, supports=0, elements=32, dampingRatio=0.01, loadPosition=1,
    pointLoad=0, uniformLoad=0, preload=0, stepsPerPeriod=200,
)  # fmt: skip
CASES = [
    ("released-cantilever", dict(preload=20)),
    ("sudden-load", dict(supports=1, loadPosition=0.5, pointLoad=100, dampingRatio=0.02)),
    ("uniform-load-fixed-ends", dict(supports=2, loadPosition=0.5, uniformLoad=500, dampingRatio=0.1)),
]
# The first root of each support's frequency equation, squared (cantilever, simple, fixed).
FIRST_ROOT_SQUARED = (3.5160152685001025, 9.869604401089358, 22.373285448061154)
PERIODS = 5
STEPS_PER_SAMPLE = 5
ELEMENTS = (32, 64, 128)
SMALL = 1e-4


def first_frequency(p):
    return FIRST_ROOT_SQUARED[p["supports"]] * math.sqrt(p["EI"] / p["rhoA"]) / (p["L"] * p["L"])


def model(p, n):
    """The beam with n elements: the Chrono system and its nodes."""
    system = chrono.ChSystemSMC()
    system.SetGravitationalAcceleration(chrono.ChVector3d(0, 0, 0))
    system.SetSolver(chrono.ChSolverSparseQR())
    mesh = fea.ChMesh()
    mesh.SetAutomaticGravity(False)
    system.Add(mesh)
    area, young = 1e-2, 1e9  # any pair with the same EI and rho A bends the same way
    section = fea.ChBeamSectionEulerSimple()
    section.SetArea(area)
    section.SetDensity(p["rhoA"] / area)
    section.SetYoungModulus(young)
    section.SetShearModulus(0.4 * young)
    section.SetIyy(p["EI"] / young)
    section.SetIzz(p["EI"] / young)
    section.SetJ(2 * p["EI"] / young)
    section.SetArtificialJyyJzzFactor(0)
    section.SetRayleighDamping(2 * p["dampingRatio"] / first_frequency(p))
    nodes = []
    for i in range(n + 1):
        node = fea.ChNodeFEAxyzrot(chrono.ChFramed(chrono.ChVector3d(p["L"] * i / n, 0, 0)))
        mesh.AddNode(node)
        nodes.append(node)
    for i in range(n):
        element = fea.ChElementBeamEuler()
        element.SetNodes(nodes[i], nodes[i + 1])
        element.SetSection(section)
        mesh.AddElement(element)
    if p["supports"] == 1:
        ground = chrono.ChBody()
        ground.SetFixed(True)
        system.Add(ground)
        # Held along x, y, z and about x at one end, along y and z at the other.
        for node, held in ((nodes[0], (1, 1, 1, 1, 0, 0)), (nodes[-1], (0, 1, 1, 0, 0, 0))):
            link = chrono.ChLinkMateGeneric(*(bool(h) for h in held))
            link.Initialize(node, ground, False, node.Frame(), node.Frame())
            system.Add(link)
    else:
        nodes[0].SetFixed(True)
        if p["supports"] == 2:
            nodes[-1].SetFixed(True)
    return system, nodes


def put_loads(p, nodes, point, uniform):
    """A point load at a node, and each element's share of a uniform one at its two ends."""
    n = len(nodes) - 1
    h = p["L"] / n
    at = round(p["loadPosition"] * n)
    for i, node in enumerate(nodes):
        left, right = i > 0, i < n
        force = uniform * h / 2 * (left + right) + (point if i == at else 0.0)
        moment = uniform * h * h / 12 * (right - left)
        node.SetForce(chrono.ChVector3d(0, SMALL * force, 0))
        node.SetTorque(chrono.ChVector3d(0, 0, SMALL * moment))


def simulate(p, n, dt, samples):
    """Chrono's deflection and velocity at the load's position, starting with t = 0."""
    system, nodes = model(p, n)
    node = nodes[round(p["loadPosition"] * n)]
    if p["preload"]:
        put_loads(p, nodes, p["preload"], 0)
        system.DoStaticLinear()
    put_loads(p, nodes, p["pointLoad"], p["uniformLoad"])
    system.SetTimestepperType(chrono.ChTimestepper.Type_TRAPEZOIDAL)
    stepper = chrono.CastToChTimestepperImplicit(system.GetTimestepper())
    stepper.SetRelTolerance(1e-13)
    stepper.SetAbsTolerances(1e-16)
    # The problem is linear, so one iteration solves it; the tolerances sit below rounding, which
    # keeps Chrono from stopping early. 2, 4 and 20 iterations agree to 10^-12.
    stepper.SetMaxIters(3)
    stepper.SetStepControl(False)
    w, v = [node.GetPos().y / SMALL], [node.GetPosDt().y / SMALL]
    for _ in range(samples):
        for _ in range(STEPS_PER_SAMPLE):
            system.DoStepDynamics(dt)
        w.append(node.GetPos().y / SMALL)
        v.append(node.GetPosDt().y / SMALL)
    return w, v


def extrapolated(coarse, fine):
    return [b + (b - a) / 3 for a, b in zip(coarse, fine)]


def record():
    cases = []
    for name, over in CASES:
        p = dict(DEFAULTS, **over)
        dt = 2 * math.pi / (first_frequency(p) * p["stepsPerPeriod"])
        samples = PERIODS * p["stepsPerPeriod"] // STEPS_PER_SAMPLE
        with multiprocessing.get_context("fork").Pool(len(ELEMENTS)) as pool:
            runs = pool.starmap(simulate, [(p, n, dt, samples) for n in ELEMENTS])
        case = {"name": name, "params": p, "dt": dt, "every": STEPS_PER_SAMPLE}
        for i, key in enumerate(("deflection", "velocity")):
            rough = extrapolated(runs[0][i], runs[1][i])
            best = extrapolated(runs[1][i], runs[2][i])
            case[key] = best
            case[key + "Error"] = [abs(a - b) / 3 for a, b in zip(rough, best)]
            peak = max(map(abs, best))
            print(f"{name} {key}: error estimate {max(case[key + 'Error']) / peak:.1e} of the peak,",
                  f"128 elements alone off by {max(abs(a - b) for a, b in zip(runs[2][i], best)) / peak:.1e}",
                  file=sys.stderr)  # fmt: skip
        cases.append(case)
    return {
        "engine": "beam",
        "reference": "PyChrono",
        "chronoVersion": chrono_version(),
        "script": SCRIPT,
        "scriptSha256": hashlib.sha256(pathlib.Path(__file__).read_bytes()).hexdigest(),
        "model": "ChElementBeamEuler, lumped mass, 32, 64 and 128 elements, the last two extrapolated; loads scaled by 1e-4",
        "integrator": "ChTimestepperTrapezoidal with ChSolverSparseQR, Newton tolerances 1e-13 relative and 1e-16 absolute",
        "cases": cases,
    }


def chrono_version():
    """The installed pychrono package's version, from conda's metadata where pip has none."""
    try:
        from importlib.metadata import version

        return version("pychrono")
    except Exception:
        for f in sorted((pathlib.Path(sys.prefix) / "conda-meta").glob("pychrono-*.json")):
            return json.loads(f.read_text())["version"]
    return "unknown"


def compare(old, new):
    """What differs between a checked-in recording and a new one, as messages; empty if none."""
    if [c["name"] for c in old["cases"]] != [c["name"] for c in new["cases"]]:
        return ["the cases differ"]
    bad = []
    for a, b in zip(old["cases"], new["cases"]):
        for key in ("params", "dt", "every"):
            if a[key] != b[key]:
                bad.append(f"{a['name']}: {key} {a[key]} -> {b[key]}")
        for key in ("deflection", "velocity"):
            if len(a[key]) != len(b[key]):
                bad.append(f"{a['name']}: {key} has {len(a[key])} samples, now {len(b[key])}")
                continue
            floor = 1e-9 * max(map(abs, b[key]))
            for i, (y0, y1, e) in enumerate(zip(a[key], b[key], b[key + "Error"])):
                if abs(y0 - y1) > max(e, floor):
                    bad.append(f"{a['name']} {key} sample {i}: {y0} -> {y1}")
    return bad


def main():
    data = record()
    if "--check" in sys.argv:
        bad = compare(json.loads(OUT.read_text()), data)
        if bad:
            print("\n".join(bad[:20]), file=sys.stderr)
            sys.exit(1)
        print("The reference traces reproduce, sample for sample.", file=sys.stderr)
        return
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, indent=1) + "\n")
    print(f"Wrote {OUT.relative_to(ROOT)}", file=sys.stderr)


if __name__ == "__main__":
    main()
