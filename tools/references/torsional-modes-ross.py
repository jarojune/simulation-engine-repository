"""Record Torsional Modes' reference frequencies with ROSS (P4-D11, P6-D9).

    python -I tools/references/torsional-modes-ross.py [--check]

ROSS is a rotordynamics library. For each of the engine's example lines the script builds every
spring as a ROSS ShaftElement (a round steel shaft 1 m long, its diameter chosen to give the spring's
stiffness) and every inertia as a DiskElement, and keeps their twist. ROSS joins gears by an elastic
mesh, and the engine's teeth are rigid, so the script imposes each gear's ratio on the assembled
matrices instead (docs/spikes/phase6-references.md, section 1). LAPACK (SciPy) then gives the
frequencies. Only ROSS's stiffness is taken from a shaft: the engine's springs have no inertia.

Writes engines/torsional-modes/reference/ross.json. With --check, records again and fails if a
frequency moves by more than the rounding of the eigensolvers. The example lines are read from the
engine's source with `pnpm exec tsx`, so run it from a checkout with `pnpm install` done.

Environment used: Python 3.13, `pip install ross-rotordynamics==3.2.0`.
"""

import hashlib
import json
import math
import pathlib
import subprocess
import sys
import warnings

import numpy as np

warnings.filterwarnings("ignore")

import ross  # noqa: E402
import scipy  # noqa: E402
from scipy.linalg import eigh  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[2]
SCRIPT = "tools/references/torsional-modes-ross.py"
OUT = ROOT / "engines/torsional-modes/reference/ross.json"

G = 80e9  # Pa
LENGTH = 1.0  # m
TWIST = 5  # the sixth of a ROSS node's unknowns


def examples():
    code = (
        "import { EXAMPLES } from './engines/torsional-modes/src/examples.ts';"
        "process.stdout.write(JSON.stringify(EXAMPLES));"
    )
    run = subprocess.run(
        ["pnpm", "--silent", "exec", "tsx", "--input-type=module", "-e", code],
        cwd=ROOT, check=True, capture_output=True, text=True,
    )  # fmt: skip
    return json.loads(run.stdout)


def frequencies(line):
    index = {x["id"]: i for i, x in enumerate(line["inertias"])}
    n = len(index)
    K, M = np.zeros((2, n, n))
    for i, x in enumerate(line["inertias"]):
        disk = ross.DiskElement(n=0, m=1, Id=x["inertia"] / 2, Ip=x["inertia"])
        M[i, i] = disk.M()[TWIST, TWIST]
    material = ross.Material(name="steel", rho=7850, E=208e9, G_s=G)
    for x in line["springs"]:
        diameter = (32 * x["stiffness"] * LENGTH / (math.pi * G)) ** 0.25
        shaft = ross.ShaftElement(L=LENGTH, idl=0, odl=diameter, material=material)
        k = shaft.K()
        twists = [TWIST, TWIST + k.shape[0] // 2]
        ends = [index[x["from"]], index[x["to"]]]
        K[np.ix_(ends, ends)] += k[np.ix_(twists, twists)]
    # Each gear takes one unknown away: the angle of `to` is that of `from` over the ratio. Going
    # outwards from the first inertia, `basis` gives every angle in terms of those that are left.
    basis = np.eye(n)
    for x in line["gears"]:
        a, b = index[x["from"]], index[x["to"]]
        column = next(c for c in range(n) if basis[b, c] != 0)
        keep = next(c for c in range(n) if basis[a, c] != 0)
        share = basis[a, keep] / x["ratio"] / basis[b, column]
        basis[:, keep] += basis[:, column] * share
        basis[:, column] = 0
    basis = basis[:, np.any(basis != 0, axis=0)]
    values = eigh(basis.T @ K @ basis, basis.T @ M @ basis, eigvals_only=True)
    return np.sqrt(values[1:]).tolist()


def record():
    return {
        "engine": "torsional-modes",
        "reference": "ROSS",
        "rossVersion": ross.__version__,
        "scipyVersion": scipy.__version__,
        "script": SCRIPT,
        "scriptSha256": hashlib.sha256(pathlib.Path(__file__).read_bytes()).hexdigest(),
        "cases": [
            {"name": x["id"], "model": x["model"], "frequencies": frequencies(x["model"])}
            for x in examples()
        ],
    }


def main():
    data = record()
    if "--check" in sys.argv:
        old = json.loads(OUT.read_text())
        same = len(old["cases"]) == len(data["cases"]) and all(
            c["model"] == d["model"] and np.allclose(c["frequencies"], d["frequencies"], rtol=1e-9, atol=0)
            for c, d in zip(old["cases"], data["cases"])
        )
        if not same:
            sys.exit("The reference frequencies differ.")
        print("The reference frequencies reproduce.", file=sys.stderr)
        return
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")
    print(f"Wrote {OUT.relative_to(ROOT)}", file=sys.stderr)


if __name__ == "__main__":
    main()
