"""
Solves Pipe Network's equations in 60-digit decimal arithmetic, for the comparison that
`pipe-network-exact.ts` prints (docs/spikes/pipe-network-input-checker.md, section 8).

The equations are the engine's own, regularised as it implements them: the head-loss laws of
`@simengr/equations/models/head-loss` with EPANET's constants (each JavaScript double taken at
its exact value), EPANET's straight line below the gradient RQTOL for a power law, minor
losses, and the engine's resistances, demands and reservoir heads as given. So the solution is
the exact solution of the engine's equations, not of nature's: this is a numerical check, not a
physical validation.

The method is the engine's (the global gradient algorithm, Newton's method on heads and flows),
with a dense elimination, started from the engine's flows at tol 1e-12 and run until no flow
changes by more than 1e-45 m3/s. Standard library only. Reads a JSON list of cases on stdin,
writes a JSON list of solutions on stdout: each junction head less the first reservoir's, and
each flow, as decimal strings.
"""

import json
import math
import sys
from decimal import Decimal as D, getcontext

getcontext().prec = 60


def dd(x):
    """A JavaScript number at its exact binary value."""
    return D(float(x))


PI = dd(math.pi)
FT = dd(0.3048)
FT3 = dd(0.028317)
RE_SCALE = FT * FT * FT / FT3
LN10 = dd(math.log(10))
A9 = D(-2) / LN10
AB = D("5.74") / (D(4000) ** dd(0.9))
AC = (D(-2) * dd(0.9) * 2 / LN10) * AB


def ln(x):
    return x.ln()


def friction(re, e):
    """EPANET's friction factor and its slope in Re, as `frictionFactor` and its slope."""
    if re <= 2000:
        return D(64) / re, D(-64) / (re * re)
    if re >= 4000:
        y1 = D("5.74") / (re ** dd(0.9))
        y2 = e / dd(3.7) + y1
        y3 = A9 * ln(y2)
        f = 1 / (y3 * y3)
        return f, (dd(1.8) * f * y1 * A9) / y2 / y3 / re
    y2 = e / dd(3.7) + AB
    y3 = A9 * ln(y2)
    fa = 1 / (y3 * y3)
    fb = (2 + AC / (y2 * y3)) * fa
    r = re / 2000
    x1 = 7 * fa - fb
    x2 = dd(0.128) - 17 * fa + dd(2.5) * fb
    x3 = -dd(0.128) + 13 * fa - (fb + fb)
    x4 = dd(0.032) - 3 * fa + dd(0.5) * fb
    f = x1 + r * (x2 + r * (x3 + r * x4))
    slope = (x2 + r * (2 * x3 + r * 3 * x4)) / 2000
    return f, slope


def head_loss(c, k, q):
    """Head loss h(q) and its gradient for pipe k, as the engine's `coefficients`."""
    res = c["resistance"][k]
    ml = c["minor"][k]
    a = abs(q)
    if c["law"] == "darcy-weisbach":
        d = c["diameter"][k]
        nu = c["viscosity"]
        re = 4 * a * RE_SCALE / (PI * nu * d)
        if re <= 2000:
            lam = (16 * PI * nu * d) / RE_SCALE * res
            h, g = lam * q, lam
        else:
            e = c["roughness"][k] / d
            f, slope = friction(re, e)
            dfdq = slope * re / a
            h = f * res * q * a
            g = 2 * f * res * a + dfdq * res * a * a
        return h + ml * q * a, g + 2 * ml * a
    n = c["exponent"]
    g = n * res * (a ** (n - 1)) if a > 0 else D(0)
    if g < c["rqtol"]:
        g = c["rqtol"]
        h = g * a
    else:
        h = g * a / n
    h += ml * a * a
    g += 2 * ml * a
    return (h if q >= 0 else -h), g


def solve_dense(a, b):
    n = len(b)
    m = [row[:] + [b[i]] for i, row in enumerate(a)]
    for col in range(n):
        piv = max(range(col, n), key=lambda r: abs(m[r][col]))
        m[col], m[piv] = m[piv], m[col]
        for r in range(col + 1, n):
            if m[r][col] == 0:
                continue
            f = m[r][col] / m[col][col]
            for k in range(col, n + 1):
                m[r][k] -= f * m[col][k]
    x = [D(0)] * n
    for r in range(n - 1, -1, -1):
        s = m[r][n] - sum(m[r][k] * x[k] for k in range(r + 1, n))
        x[r] = s / m[r][r]
    return x


def solve(c):
    nj, np_ = c["nj"], len(c["from"])
    fr, to = c["from"], c["to"]
    hres = c["relReservoirHead"]
    q = list(c["flows"])
    h = [D(0)] * nj
    for it in range(1000):
        coef = [head_loss(c, k, q[k]) for k in range(np_)]
        p = [1 / g for _, g in coef]
        y = [hl / g for hl, g in coef]
        excess = [-d for d in c["demand"]]
        for k in range(np_):
            if fr[k] < nj:
                excess[fr[k]] -= q[k]
            if to[k] < nj:
                excess[to[k]] += q[k]
        a = [[D(0)] * nj for _ in range(nj)]
        rhs = excess[:]
        for k in range(np_):
            i, j = fr[k], to[k]
            if i < nj:
                a[i][i] += p[k]
                rhs[i] += y[k]
            elif j < nj:
                rhs[j] += p[k] * hres[i - nj]
            if j < nj:
                a[j][j] += p[k]
                rhs[j] -= y[k]
            elif i < nj:
                rhs[i] += p[k] * hres[j - nj]
            if i < nj and j < nj:
                a[i][j] -= p[k]
                a[j][i] -= p[k]
        h = solve_dense(a, rhs) if nj else []
        node = lambda n: h[n] if n < nj else hres[n - nj]
        biggest = D(0)
        for k in range(np_):
            dq = y[k] - p[k] * (node(fr[k]) - node(to[k]))
            q[k] -= dq
            biggest = max(biggest, abs(dq))
        if biggest < D("1e-45"):
            return h, q, it + 1
    raise RuntimeError(f"{c['name']}: no convergence in 1000 iterations")


def main():
    out = []
    for raw in json.load(sys.stdin):
        c = dict(raw)
        for key in ("resistance", "minor", "diameter", "roughness", "flows"):
            c[key] = [dd(v) for v in raw[key]]
        for key in ("exponent", "viscosity", "rqtol"):
            c[key] = dd(raw[key])
        # The doubles the engine itself solves with: each demand times the multiplier, and each
        # reservoir head less the datum, both rounded as the engine rounds them.
        c["demand"] = [dd(v) for v in raw["demand"]]
        c["relReservoirHead"] = [dd(v) for v in raw["relReservoirHead"]]
        h, q, its = solve(c)
        out.append(
            {"name": c["name"], "heads": [str(v) for v in h], "flows": [str(v) for v in q], "iterations": its}
        )
    json.dump(out, sys.stdout)


if __name__ == "__main__":
    main()
