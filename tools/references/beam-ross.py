"""Record Beam's reference frequencies with ROSS (P4-D11, P6-D9).

    python -I tools/references/beam-ross.py [--check]

ROSS is a rotordynamics library. With shear, rotary inertia and gyroscopic effects switched off, its
ShaftElement is the element Beam uses: cubic Hermite, with the consistent mass matrix. So the two
should agree to rounding at the same element count, and a difference is a mistake in one of them
(docs/spikes/phase6-references.md, section 1).

The script takes a steel shaft's element matrices from ROSS, keeps the unknowns of bending in one
plane, applies the supports and solves for the six lowest frequencies with LAPACK (SciPy). ROSS's
shafts are round, so a case's flexural rigidity and mass per length follow from a diameter.

Writes engines/beam/reference/ross.json. With --check, records again and fails if a frequency moves
by more than the rounding of the eigensolvers.

Environment used: Python 3.13, `pip install ross-rotordynamics==3.2.0`.
"""

import hashlib
import json
import math
import pathlib
import sys
import warnings

import numpy as np
import ross
import scipy
from scipy.linalg import eigh

warnings.filterwarnings("ignore")

ROOT = pathlib.Path(__file__).resolve().parents[2]
SCRIPT = "tools/references/beam-ross.py"
OUT = ROOT / "engines/beam/reference/ross.json"

MODES = 6
E, RHO = 208e9, 7850.0  # Pa, kg/m^3
# (diameter, length) in m: a steel shaft, and a thin rod.
SHAFTS = [(0.05, 1.0), (0.004, 0.35)]
SUPPORTS = ("cantilever", "simply supported", "fixed at both ends")


def frequencies(diameter, length, n, supports):
    material = ross.Material(name="steel", rho=RHO, E=E, G_s=80e9)
    element = ross.ShaftElement(
        L=length / n, idl=0, odl=diameter, material=material,
        shear_effects=False, rotary_inertia=False, gyroscopic=False,
    )  # fmt: skip
    dof = element.K().shape[0] // 2
    K, M = np.zeros((2, dof * (n + 1), dof * (n + 1)))
    for i in range(n):
        s = slice(dof * i, dof * (i + 2))
        K[s, s] += element.K()
        M[s, s] += element.M()
    plane = [dof * i + k for i in range(n + 1) for k in (0, 4)]  # deflection x, slope beta
    held = ([0, 1], [0, 2 * n], [0, 1, 2 * n, 2 * n + 1])[supports]
    free = np.ix_(*[[d for j, d in enumerate(plane) if j not in held]] * 2)
    return np.sqrt(eigh(K[free], M[free], eigvals_only=True)[:MODES]).tolist()


def record():
    cases = []
    for diameter, length in SHAFTS:
        for supports, name in enumerate(SUPPORTS):
            for n in (8, 16, 32):
                cases.append(
                    {
                        "name": f"{1000 * diameter:g} mm shaft, {name}, {n} elements",
                        "params": {
                            "EI": E * math.pi * diameter**4 / 64,
                            "rhoA": RHO * math.pi * diameter**2 / 4,
                            "L": length,
                            "supports": supports,
                            "elements": n,
                        },
                        "frequencies": frequencies(diameter, length, n, supports),
                    }
                )
    return {
        "engine": "beam",
        "reference": "ROSS",
        "rossVersion": ross.__version__,
        "scipyVersion": scipy.__version__,
        "script": SCRIPT,
        "scriptSha256": hashlib.sha256(pathlib.Path(__file__).read_bytes()).hexdigest(),
        "cases": cases,
    }


def main():
    data = record()
    if "--check" in sys.argv:
        old = json.loads(OUT.read_text())
        bad = [c["name"] for c, d in zip(old["cases"], data["cases"]) if c["params"] != d["params"]]
        for c, d in zip(old["cases"], data["cases"]):
            if not np.allclose(c["frequencies"], d["frequencies"], rtol=1e-5, atol=0):
                bad.append(c["name"])
        if bad or len(old["cases"]) != len(data["cases"]):
            print("These cases differ:", *bad, sep="\n", file=sys.stderr)
            sys.exit(1)
        print("The reference frequencies reproduce.", file=sys.stderr)
        return
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, indent=1) + "\n")
    print(f"Wrote {OUT.relative_to(ROOT)}", file=sys.stderr)


if __name__ == "__main__":
    main()
