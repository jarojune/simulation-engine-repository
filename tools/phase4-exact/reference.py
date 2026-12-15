"""Phase 4, step 0 spike: a million inputs per function and their correctly rounded results.

MPFR (through gmpy2) rounds every function correctly, so its 53-bit result is the reference.
For each function this writes <name>.bin: n doubles x, n doubles y (pow and hypot only), n
correctly rounded results, and n residuals, (exact - rounded) / ulp, from a 160-bit result.
Little-endian. The ranges, in functions.json, say which inputs belong to which range.

Usage: uv run --no-project --python 3.12 --with gmpy2 python -I reference.py <out folder>
"""

import json
import math
import random
import struct
import sys
from array import array
from pathlib import Path

import gmpy2
from gmpy2 import mpfr

OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)
DOUBLE = gmpy2.context(precision=53, emin=-1073, emax=1024, subnormalize=True)
WIDE = gmpy2.context(precision=160)
rnd = random.Random(20261215)


def uniform(lo, hi):
    return lambda: rnd.uniform(lo, hi)


def magnitude(lo, hi, signed=True):
    """Log-uniform between 2^lo and 2^hi, of either sign."""

    def draw():
        x = math.ldexp(1 + rnd.random(), rnd.randrange(lo, hi))
        return -x if signed and rnd.random() < 0.5 else x

    return draw


def integer(lo, hi):
    return lambda: float(rnd.randint(lo, hi))


def choice(*xs):
    return lambda: rnd.choice(xs)


# name: (function, [(range name, count, x, y)])
FUNCTIONS = {
    "exp": (gmpy2.exp, [
        ("Boltzmann factors, -40 to 0", 400_000, uniform(-40, 0), None),
        ("-1 to 1", 200_000, uniform(-1, 1), None),
        ("every normal result, -708 to 709.7", 200_000, uniform(-708, 709.7), None),
        ("2^-60 to 2^9, both signs", 200_000, magnitude(-60, 9), None),
    ]),
    "expm1": (gmpy2.expm1, [
        ("-40 to 40", 400_000, uniform(-40, 40), None),
        ("-1 to 1", 300_000, uniform(-1, 1), None),
        ("2^-60 to 2^9, both signs", 300_000, magnitude(-60, 9), None),
    ]),
    "log": (gmpy2.log, [
        ("a random draw's 1 - u, 0 to 1", 400_000, uniform(2**-32, 1), None),
        ("temperatures and ratios, 0.5 to 2000", 200_000, uniform(0.5, 2000), None),
        ("near 1, 0.99 to 1.01", 200_000, uniform(0.99, 1.01), None),
        ("every normal double", 200_000, magnitude(-1022, 1023, False), None),
    ]),
    "log1p": (gmpy2.log1p, [
        ("-1 to 1", 400_000, uniform(-1 + 2**-40, 1), None),
        ("N/q, 0 to 2000", 300_000, uniform(0, 2000), None),
        ("2^-60 to 2^60", 300_000, magnitude(-60, 60, False), None),
    ]),
    "sin": (gmpy2.sin, [
        ("0 to 2 pi", 500_000, uniform(0, 2 * math.pi), None),
        ("-100 to 100", 300_000, uniform(-100, 100), None),
        ("2^-30 to 2^14, both signs", 200_000, magnitude(-30, 14), None),
    ]),
    "cos": (gmpy2.cos, [
        ("0 to 2 pi", 500_000, uniform(0, 2 * math.pi), None),
        ("-100 to 100", 300_000, uniform(-100, 100), None),
        ("2^-30 to 2^14, both signs", 200_000, magnitude(-30, 14), None),
    ]),
    "pow": (lambda x, y: x**y, [
        ("x 0 to 1000, y -3 to 3", 400_000, uniform(1e-9, 1000), uniform(-3, 3)),
        ("whole and simple powers", 300_000, magnitude(-30, 30, False),
         choice(-6.0, -5.0, -4.0, -3.0, -2.0, -0.5, 1.5, 3.0, 4.0, 5.0, 6.0, 12.0, 1 / 3, 1 / 6)),
        ("SI scale factors, x 2^-110 to 2^110, y -4 to 4", 100_000,
         magnitude(-110, 110, False), integer(-4, 4)),
        ("near 1 to large powers", 200_000, uniform(0.999, 1.001), uniform(-1e5, 1e5)),
    ]),
    "hypot": (gmpy2.hypot, [
        ("velocities, -10 to 10", 500_000, uniform(-10, 10), uniform(-10, 10)),
        ("2^-40 to 2^40, both signs", 500_000, magnitude(-40, 40), magnitude(-40, 40)),
    ]),
}

index = {}
for name, (f, ranges) in FUNCTIONS.items():
    xs, ys, rs, res = array("d"), array("d"), array("d"), array("d")
    spans = []
    two = ranges[0][3] is not None
    for label, n, gx, gy in ranges:
        spans.append({"label": label, "from": len(xs), "to": len(xs) + n})
        for _ in range(n):
            x = gx()
            a = (mpfr(x, 53), mpfr(gy(), 53)) if two else (mpfr(x, 53),)
            gmpy2.set_context(DOUBLE)
            r = float(f(*a))
            gmpy2.set_context(WIDE)
            wide = f(*a)
            xs.append(x)
            if two:
                ys.append(float(a[1]))
            rs.append(r)
            res.append(float((wide - mpfr(r, 53)) / math.ulp(r)) if math.isfinite(r) else 0.0)
    with open(OUT / f"{name}.bin", "wb") as out:
        for column in (xs, ys, rs, res):
            out.write(column.tobytes())
    worst = max(abs(v) for v in res)
    assert worst <= 0.5, (name, worst)
    index[name] = {"n": len(xs), "args": 2 if two else 1, "ranges": spans}
    print(name, len(xs), f"closest to a midpoint: {0.5 - worst:.2e} ulp")

(OUT / "functions.json").write_text(json.dumps(index, indent=1))
assert struct.pack("=d", 1.0) == struct.pack("<d", 1.0)
