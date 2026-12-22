"""Check ROSS as a reference for Torsional Modes and for Beam's frequencies (phase 6, step 0).

    python -I tools/references/phase6-ross-check.py

Prints how far ROSS's own matrices are from closed forms. Writes nothing: the engines' recorded
references come with the engines. Findings: docs/spikes/phase6-references.md.

Environment used: Python 3.13, `pip install ross-rotordynamics==3.2.0`.
"""

import math
import warnings

import numpy as np
import ross
from scipy.linalg import eigh

warnings.filterwarnings("ignore")

G = 80e9  # Pa
E = 208e9  # Pa


def frequencies(K, M):
    """Natural frequencies in rad/s, lowest first; a zero mode's rounding is taken as positive."""
    return np.sqrt(np.abs(eigh(K, M, eigvals_only=True)))


def shaft(diameter, length, rho):
    material = ross.Material(name="check", rho=rho, E=E, G_s=G)
    return [ross.ShaftElement(L=length, idl=0, odl=diameter, material=material)]


# --- A gear pair: J1 --k1-- gear 1 (z1 teeth) | gear 2 (z2 teeth) --k2-- J2 ---------------------

Z1, Z2 = 23, 57
J1, JG1, JG2, J2 = 1.0, 0.05, 0.3, 2.0  # kg m^2
D1, L1, D2, L2 = 0.05, 1.0, 0.08, 0.7  # m


def gear_pair(mesh_stiffness):
    """The line as a ROSS MultiRotor. The shafts are nearly massless, as in the engine's model."""
    module, rho = 0.005, 1e-6

    def gear(n, inertia, teeth):
        return ross.GearElement(
            n=n, m=1, Id=inertia / 2, Ip=inertia, n_teeth=teeth,
            pitch_diameter=module * teeth, pr_angle=math.radians(20),
        )  # fmt: skip

    def bearings():
        return [ross.BearingElement(n=n, kxx=1e12, kyy=1e12, cxx=0) for n in (0, 1)]

    driving = ross.Rotor(
        shaft(D1, L1, rho), [ross.DiskElement(n=0, m=1, Id=J1 / 2, Ip=J1), gear(1, JG1, Z1)], bearings()
    )
    driven = ross.Rotor(
        shaft(D2, L2, rho), [gear(0, JG2, Z2), ross.DiskElement(n=1, m=1, Id=J2 / 2, Ip=J2)], bearings()
    )
    return ross.MultiRotor(driving, driven, coupled_nodes=(1, 0), gear_mesh_stiffness=mesh_stiffness)


def torsion(rotor):
    """ROSS's mass and stiffness matrices, and the mesh's part of the stiffness, for twist only."""
    twist = np.arange(len(rotor.nodes)) * rotor.number_dof + 5
    pick = np.ix_(twist, twist)
    mesh = rotor.K_mesh(np.zeros_like(rotor.K(0)))
    return rotor.M(0)[pick], rotor.K(0)[pick], mesh[pick]


def check_gear_pair():
    ratio = -Z1 / Z2  # external gears turn opposite ways
    k1, k2 = (G * math.pi * d**4 / 32 / length for d, length in ((D1, L1), (D2, L2)))
    exact = frequencies(
        np.array([[k1, -k1, 0], [-k1, k1 + k2 * ratio**2, -k2 * ratio], [0, -k2 * ratio, k2]]),
        np.diag([J1, JG1 + JG2 * ratio**2, J2]),
    )[1:]
    print(f"gear pair {Z1}:{Z2}, rigid teeth, by hand: {exact} rad/s")
    for mesh_stiffness in (1e8, 1e10, 1e12):
        M, K, _ = torsion(gear_pair(mesh_stiffness))
        error = frequencies(K, M)[1:3] / exact - 1
        print(f"  ROSS, twist only, mesh {mesh_stiffness:.0e} N/m: relative error {error}")
    M, K, mesh = torsion(gear_pair(1e8))
    rigid = np.array([[1, 0, 0], [0, 1, 0], [0, ratio, 0], [0, 0, 1]])
    error = frequencies(rigid.T @ (K - mesh) @ rigid, rigid.T @ M @ rigid)[1:] / exact - 1
    print(f"  ROSS's shafts and inertias, ratio imposed on them: relative error {error}")


# --- A uniform beam ------------------------------------------------------------------------------

ROOTS = {
    "cantilever": [1.8751040687119611, 4.694091132974174, 7.854757438237612],
    "simply supported": [math.pi, 2 * math.pi, 3 * math.pi],
    "fixed at both ends": [4.730040744862704, 7.853204624095838, 10.995607838001671],
}


def check_beam():
    d, length, rho = 0.05, 1.0, 7850.0
    unit = math.sqrt(E * (math.pi * d**4 / 64) / (rho * math.pi * d**2 / 4)) / length**2
    material = ross.Material(name="steel", rho=rho, E=E, G_s=G)
    for n in (4, 8, 16):
        element = ross.ShaftElement(
            L=length / n, idl=0, odl=d, material=material,
            shear_effects=False, rotary_inertia=False, gyroscopic=False,
        )  # fmt: skip
        dof = element.K().shape[0] // 2
        K, M = np.zeros((2, dof * (n + 1), dof * (n + 1)))
        for i in range(n):
            s = slice(dof * i, dof * (i + 2))
            K[s, s] += element.K()
            M[s, s] += element.M()
        plane = [dof * i + k for i in range(n + 1) for k in (0, 4)]  # deflection x, slope beta
        for name, roots in ROOTS.items():
            held = {"cantilever": [0, 1], "simply supported": [0, 2 * n]}.get(
                name, [0, 1, 2 * n, 2 * n + 1]
            )
            free = np.ix_(*[[p for j, p in enumerate(plane) if j not in held]] * 2)
            error = frequencies(K[free], M[free])[:3] / (np.square(roots) * unit) - 1
            print(f"beam, {name}, {n} elements: relative error {error}")


if __name__ == "__main__":
    np.set_printoptions(precision=9, linewidth=120)
    print("ROSS", ross.__version__)
    check_gear_pair()
    check_beam()
