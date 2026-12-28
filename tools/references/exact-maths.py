"""Correctly rounded results for the kernel's exact maths (phase 4, step 1; P4-D1).

MPFR (through gmpy2) rounds every function correctly, so its 53-bit result is the double
nearest the exact value. For each function of `exact` this draws inputs from the ranges below,
with a fixed seed, and writes them with that result and its own error, (exact - rounded) / ulp,
from a 200-bit result. JSON prints a double so that it reads back exactly.

`packages/kernel/src/numerics/exact.test.ts` compares the kernel's functions with the file.
Dev-only, run by hand; CI never runs it.

Usage: uv run --no-project --python 3.12 --with gmpy2 python -I tools/references/exact-maths.py \
           packages/kernel/reference/exact-maths.json
"""

import json
import math
import random
import sys

import gmpy2
from gmpy2 import mpfr

DOUBLE = gmpy2.context(precision=53, emin=-1073, emax=1024, subnormalize=True)
WIDE = gmpy2.context(precision=200)
PER_RANGE = 60
rnd = random.Random(20261228)


def uniform(lo, hi):
    return lambda: rnd.uniform(lo, hi)


def magnitude(lo, hi, signed=True):
    """Log-uniform between 2^lo and 2^hi, of either sign."""

    def draw():
        x = math.ldexp(1 + rnd.random(), rnd.randrange(lo, hi))
        return -x if signed and rnd.random() < 0.5 else x

    return draw


def choice(*xs):
    return lambda: rnd.choice(xs)


ANGLES = [(uniform(-7, 7),), (magnitude(-30, 19),), (magnitude(20, 1023),)]
WHOLE_LINE = [(uniform(-3, 3),), (magnitude(-30, 9),)]
FUNCTIONS = {
    "exp": (gmpy2.exp, [(uniform(-40, 1),), (uniform(-745, 709),), (magnitude(-60, 9),)]),
    "expm1": (gmpy2.expm1, [(uniform(-40, 40),), (magnitude(-60, 9),)]),
    "log": (gmpy2.log, [(uniform(0, 2),), (uniform(0.99, 1.01),), (magnitude(-1022, 1023, False),)]),
    "log1p": (gmpy2.log1p, [(uniform(-1, 2),), (magnitude(-60, 60, False),)]),
    "log10": (gmpy2.log10, [(uniform(0, 1000),), (magnitude(-1022, 1023, False),)]),
    "pow": (lambda x, y: x**y, [
        (uniform(0, 1000), uniform(-3, 3)),
        (magnitude(-30, 30, False), choice(-6.0, -4.0, -2.0, 0.9, 1.5, 1.852, 3.0, 4.0, 12.0)),
        (uniform(0.999, 1.001), uniform(-1e5, 1e5)),
    ]),
    "sin": (gmpy2.sin, ANGLES),
    "cos": (gmpy2.cos, ANGLES),
    "tan": (gmpy2.tan, ANGLES),
    "acos": (gmpy2.acos, [(uniform(-1, 1),), (magnitude(-60, 0),)]),
    "atan": (gmpy2.atan, [(uniform(-5, 5),), (magnitude(-30, 70),)]),
    "atan2": (gmpy2.atan2, [
        (uniform(-10, 10), uniform(-10, 10)),
        (magnitude(-40, 40), magnitude(-40, 40)),
    ]),
    "sinh": (gmpy2.sinh, [*WHOLE_LINE, (uniform(-710, 710),)]),
    "cosh": (gmpy2.cosh, [*WHOLE_LINE, (uniform(-710, 710),)]),
    "tanh": (gmpy2.tanh, [*WHOLE_LINE, (uniform(-25, 25),)]),
    "asinh": (gmpy2.asinh, [*WHOLE_LINE, (magnitude(-30, 1000),)]),
    "atanh": (gmpy2.atanh, [(uniform(-1, 1),), (magnitude(-30, 0),)]),
    "cbrt": (gmpy2.cbrt, [(uniform(-1000, 1000),), (magnitude(-1022, 1023),)]),
    "hypot": (gmpy2.hypot, [
        (uniform(-10, 10), uniform(-10, 10)),
        (magnitude(-40, 40), magnitude(-40, 40)),
        (magnitude(1000, 1022), magnitude(1000, 1022)),
    ]),
}

out = {
    "about": "Correctly rounded results from MPFR; written by tools/references/exact-maths.py",
    "columns": ["the arguments", "the nearest double", "(exact - nearest) / ulp"],
    "mpfr": gmpy2.mpfr_version(),
    "functions": {},
}
for name, (f, ranges) in FUNCTIONS.items():
    rows = []
    for draws in ranges:
        for _ in range(PER_RANGE):
            xs = [d() for d in draws]
            args = [mpfr(x, 53) for x in xs]
            gmpy2.set_context(DOUBLE)
            nearest = float(f(*args))
            gmpy2.set_context(WIDE)
            rest = float((f(*args) - mpfr(nearest, 53)) / mpfr(math.ulp(nearest), 53))
            assert math.isfinite(nearest) and abs(rest) <= 0.5, (name, xs)
            rows.append([*xs, nearest, round(rest, 6)])
    out["functions"][name] = rows

with open(sys.argv[1], "w", encoding="utf-8", newline="\n") as file:
    # One row a line, so that a change shows up as one.
    body = ",\n".join(
        f'  "{name}": [\n' + ",\n".join("   " + json.dumps(row) for row in rows) + "\n  ]"
        for name, rows in out.pop("functions").items()
    )
    head = json.dumps(out, indent=1)[:-2]
    file.write(f'{head},\n "functions": {{\n{body}\n }}\n}}\n')
