"""Check PyChrono's finite elements as a reference for Beam (phase 6, step 0).

    python -I tools/references/phase6-pychrono-beam-check.py

Prints how far Chrono's ChElementBeamEuler is from closed forms: static deflection, natural
frequencies from its own matrices, and the motion after a sudden tip load. Writes nothing: the
engine's recorded reference comes with the engine. Findings: docs/spikes/phase6-references.md.

Environment used: micromamba, `-c projectchrono -c conda-forge pychrono python=3.12`.
"""

import math

import numpy as np
import pychrono as chrono
import pychrono.fea as fea

L, EI, RHO_A = 1.0, 10.0, 2.0  # m, N m^2, kg/m
ROOTS = np.array([1.8751040687119611, 4.694091132974174, 7.854757438237612])
EXACT = ROOTS**2 * math.sqrt(EI / RHO_A) / L**2  # rad/s, cantilever


def beam(n, supports="cantilever", jyy_jzz_factor=1e-6, damping=0.0):
    """
    n elements along x, bending in the x-y plane. The two arguments after the supports default
    to what the engine models; Chrono's own defaults are 1/500 and 0.01.
    """
    system = chrono.ChSystemSMC()
    system.SetGravitationalAcceleration(chrono.ChVector3d(0, 0, 0))
    system.SetSolver(chrono.ChSolverSparseQR())
    mesh = fea.ChMesh()
    mesh.SetAutomaticGravity(False)
    system.Add(mesh)
    area, young = 1e-2, 1e9
    section = fea.ChBeamSectionEulerSimple()
    section.SetArea(area)
    section.SetDensity(RHO_A / area)
    section.SetYoungModulus(young)
    section.SetShearModulus(0.4 * young)
    section.SetIyy(EI / young)
    section.SetIzz(EI / young)
    section.SetJ(2 * EI / young)
    if jyy_jzz_factor is not None:
        section.SetArtificialJyyJzzFactor(jyy_jzz_factor)
    if damping is not None:
        section.SetRayleighDamping(damping)
    nodes = []
    for i in range(n + 1):
        node = fea.ChNodeFEAxyzrot(chrono.ChFramed(chrono.ChVector3d(L * i / n, 0, 0)))
        mesh.AddNode(node)
        nodes.append(node)
    for i in range(n):
        element = fea.ChElementBeamEuler()
        element.SetNodes(nodes[i], nodes[i + 1])
        element.SetSection(section)
        mesh.AddElement(element)
    if supports == "simply supported":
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
        if supports == "fixed at both ends":
            nodes[-1].SetFixed(True)
    return system, nodes, section


def matrices(n, **options):
    """Chrono's mass and stiffness matrices of a cantilever, bending in one plane only."""
    system, _, _ = beam(n, **options)
    system.DoStaticLinear()  # the matrices exist only after a solve
    out = []
    for get in (system.GetMassMatrix, system.GetStiffnessMatrix):
        sparse = chrono.ChSparseMatrix()
        get(sparse)
        plane = [6 * i + k for i in range(n) for k in (1, 5)]
        out.append(np.array([[sparse.GetItem(i, j) for j in plane] for i in plane]))
    return out


def hermite(n):
    """The textbook cantilever: cubic Hermite stiffness and consistent mass."""
    h = L / n
    k = np.array(
        [[12, 6 * h, -12, 6 * h], [6 * h, 4 * h * h, -6 * h, 2 * h * h],
         [-12, -6 * h, 12, -6 * h], [6 * h, 2 * h * h, -6 * h, 4 * h * h]]
    ) * EI / h**3  # fmt: skip
    m = np.array(
        [[156, 22 * h, 54, -13 * h], [22 * h, 4 * h * h, 13 * h, -3 * h * h],
         [54, 13 * h, 156, -22 * h], [-13 * h, -3 * h * h, -22 * h, 4 * h * h]]
    ) * RHO_A * h / 420  # fmt: skip
    K, M = np.zeros((2, 2 * n + 2, 2 * n + 2))
    for e in range(n):
        s = slice(2 * e, 2 * e + 4)
        K[s, s] += k
        M[s, s] += m
    return M[2:, 2:], K[2:, 2:]


def frequencies(M, K):
    inverse = np.linalg.inv(np.linalg.cholesky(M))
    return np.sqrt(np.linalg.eigvalsh(inverse @ K @ inverse.T))


def check_statics(n=8, P=1e-3, w=1e-3):
    P3, w4 = P * L**3 / EI, w * L**4 / EI
    exact = {
        "cantilever": (P3 / 3, w4 / 8),
        "simply supported": (P3 / 48, 5 * w4 / 384),
        "fixed at both ends": (P3 / 192, w4 / 384),
    }
    for supports, deflections in exact.items():
        at = n if supports == "cantilever" else n // 2
        for load, deflection in zip(("point", "uniform"), deflections):
            system, nodes, _ = beam(n, supports)
            h = L / n
            for i, node in enumerate(nodes):
                if load == "point":
                    force, moment = (P if i == at else 0.0), 0.0
                else:  # each element's share: w h / 2 and w h^2 / 12 at both its ends
                    left, right = i > 0, i < n
                    force, moment = w * h / 2 * (left + right), w * h * h / 12 * (right - left)
                node.SetForce(chrono.ChVector3d(0, force, 0))
                node.SetTorque(chrono.ChVector3d(0, 0, moment))
            system.DoStaticLinear()
            error = nodes[at].GetPos().y / deflection - 1
            print(f"static, {supports}, {load} load, {n} elements: relative error {error:.1e}")


def check_frequencies():
    M, K = matrices(8)
    print(f"stiffness against the Hermite element: {abs(K - hermite(8)[1]).max() / abs(K).max():.1e}")
    print(f"mass matrix is diagonal: {np.count_nonzero(M - np.diag(np.diag(M))) == 0}")
    for factor in (None, 1e-6):
        for n in (8, 16, 32, 64):
            error = frequencies(*matrices(n, jyy_jzz_factor=factor))[:3] / EXACT - 1
            print(f"frequencies, JyyJzz factor {factor or 'default'}, {n} elements: {error}")


def check_motion(P=1e-3, periods=2, steps_per_period=400):
    """A sudden tip load on a cantilever, over two periods, with the trapezoidal rule."""
    dt = 2 * math.pi / EXACT[0] / steps_per_period
    steps = periods * steps_per_period

    def newmark(M, K):
        """The same rule on the given matrices: average acceleration, constant load."""
        F = np.zeros(len(K))
        F[-2] = P
        u, v, a = np.zeros_like(F), np.zeros_like(F), np.linalg.solve(M, F)
        inverse = np.linalg.inv(4 / dt**2 * M + K)
        tip = []
        for _ in range(steps):
            new = inverse @ (F + M @ (4 / dt**2 * u + 4 / dt * v + a))
            anew = 4 / dt**2 * (new - u) - 4 / dt * v - a
            v = v + dt / 2 * (a + anew)
            u, a = new, anew
            tip.append(u[-2])
        return np.array(tip)

    def tip(n, **options):
        system, nodes, _ = beam(n, **options)
        nodes[-1].SetForce(chrono.ChVector3d(0, P, 0))
        system.SetTimestepper(chrono.ChTimestepperTrapezoidal(system))
        y = []
        for _ in range(steps):
            system.DoStepDynamics(dt)
            y.append(nodes[-1].GetPos().y)
        return np.array(y)

    consistent = newmark(*hermite(32))
    peak = abs(consistent).max()

    def worst(a, b):
        return f"{abs(a - b).max() / peak:.1e}"

    print("motion, worst difference over the peak:")
    print("  default damping, 8 elements, against no damping:", worst(tip(8, damping=None), tip(8)))
    runs = {n: tip(n) for n in (16, 32, 64)}
    for n, y in runs.items():
        print(f"  {n} elements: against its own matrices {worst(y, newmark(*matrices(n)))},",
              f"against consistent mass {worst(y, consistent)}")  # fmt: skip
    better = runs[64] + (runs[64] - runs[32]) / 3
    print("  32 and 64 elements extrapolated, against consistent mass:", worst(better, consistent))


if __name__ == "__main__":
    np.set_printoptions(precision=3, linewidth=120)
    _, _, defaults = beam(1, jyy_jzz_factor=None, damping=None)
    print("Chrono's default stiffness-proportional damping:", defaults.GetRayleighDampingBeta())
    check_statics()
    check_frequencies()
    check_motion()
