#!/usr/bin/env python3
"""
Property tables for water and R134a (curriculum 6.4), generated from CoolProp.

    python3 -m venv .venv && .venv/bin/pip install CoolProp==8.1.0
    .venv/bin/python packages/equations/tools/fluid-tables/generate.py

Writes two files in packages/equations/src/models/data/:

- fluid-tables.ts: the tables `models/real-fluids.ts` interpolates. Do not edit by hand.
- fluid-reference.ts: CoolProp values at points *off* the table knots, and whole cycles
  computed with CoolProp directly, for `real-fluids.test.ts` to check the interpolation
  and the cycle models against.

Layout (architecture §4.7):

- Saturation: knots uniform in u = sqrt(1 - T/T_c) from the low end to just below T_c, so
  they crowd towards the critical point where the dome closes. Columns ln P, h_f, h_g, s_f,
  s_g, ln v_f, ln v_g. The model interpolates h and s against u and ln P and ln v against
  1/T (Clausius-Clapeyron makes those nearly linear in 1/T).
- Superheated vapour: rows of pressure (logarithmic up to P_break, then linear, since the
  vapour near saturation changes fastest at high pressure), columns of superheat
  dT = dT_max * w^3 with w uniform in [0, 1] (crowded near the saturated-vapour line).
  Values h and s (cycles never need the vapour's volume). w = 0 is the saturated vapour
  itself. Six significant figures: rounding is far below the interpolation error (~1e-4).

Reference states are CoolProp's defaults: water (IAPWS) u = s = 0 for the saturated liquid
at the triple point; R134a (IIR) h = 200 kJ/kg and s = 1 kJ/(kg K) for the saturated liquid
at 0 degC.
"""

import json
import math
import os

import CoolProp
import CoolProp.CoolProp as CP
import numpy as np

# Written into both files: CoolProp asks users to cite it, and the values come from the
# reference equations of state it implements for each fluid.
ATTRIBUTION = [
    "// Values from CoolProp (MIT licence): I. H. Bell, J. Wronski, S. Quoilin, V. Lemort,",
    "// Ind. Eng. Chem. Res. 53, 2498-2508 (2014), doi:10.1021/ie4033999. Equations of state:",
    "// water, IAPWS-95 (W. Wagner, A. Pruss, J. Phys. Chem. Ref. Data 31, 387 (2002),",
    "// doi:10.1063/1.1461829); R134a, R. Tillner-Roth, H. D. Baehr, J. Phys. Chem. Ref. Data 23,",
    "// 657 (1994), doi:10.1063/1.555958.",
]

# The @simengr/equations package folder.
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "src", "models", "data")

FLUIDS = {
    "water": dict(
        coolprop="Water",
        name="Water",
        T_low=273.16,
        n_sat=120,
        P_min=1e3,
        P_break=2e6,
        P_max=16e6,
        n_log=25,
        n_lin=29,
        n_w=40,
        dT_max=650.0,
    ),
    "r134a": dict(
        coolprop="R134a",
        name="R134a (1,1,1,2-tetrafluoroethane)",
        T_low=200.0,
        n_sat=120,
        P_min=4e4,
        P_break=1e6,
        P_max=3.2e6,
        n_log=16,
        n_lin=23,
        n_w=40,
        dT_max=100.0,
    ),
}

W_POWER = 3


def sig(x, digits=8):
    """Shortest text for x to `digits` significant figures."""
    if x == 0:
        return "0"
    return f"{float(f'{x:.{digits}g}'):.{digits}g}".replace("e+0", "e").replace("e-0", "e-").replace("e+", "e")


def arr(xs, digits=8):
    return "[" + ", ".join(sig(float(x), digits) for x in xs) + "]"


def sat_props(fl, T):
    out = {}
    for name, prop, q in [
        ("P", "P", 0),
        ("hf", "H", 0),
        ("hg", "H", 1),
        ("sf", "S", 0),
        ("sg", "S", 1),
        ("df", "D", 0),
        ("dg", "D", 1),
    ]:
        out[name] = CP.PropsSI(prop, "T", T, "Q", q, fl)
    return out


def vapour(fl, P, T):
    return [CP.PropsSI(k, "P", P, "T", T, fl) for k in "HSD"]


def pressures(c):
    return np.concatenate(
        [
            np.geomspace(c["P_min"], c["P_break"], c["n_log"]),
            np.linspace(c["P_break"], c["P_max"], c["n_lin"])[1:],
        ]
    )


def table(key, c):
    fl = c["coolprop"]
    Tc = CP.PropsSI("Tcrit", fl)
    Pc = CP.PropsSI("pcrit", fl)
    u_hi = math.sqrt(1 - c["T_low"] / Tc)
    u_lo = 1e-3
    us = np.linspace(u_lo, u_hi, c["n_sat"])
    Ts = Tc * (1 - us**2)
    Ts[-1] = c["T_low"]
    rows = [sat_props(fl, T) for T in Ts]
    sat = dict(
        T=Ts,
        lnP=[math.log(r["P"]) for r in rows],
        hf=[r["hf"] for r in rows],
        hg=[r["hg"] for r in rows],
        sf=[r["sf"] for r in rows],
        sg=[r["sg"] for r in rows],
        lnvf=[-math.log(r["df"]) for r in rows],
        lnvg=[-math.log(r["dg"]) for r in rows],
    )
    Ps = pressures(c)
    ws = np.linspace(0, 1, c["n_w"])
    h = []
    s = []
    for P in Ps:
        Tsat = CP.PropsSI("T", "P", P, "Q", 1, fl)
        for w in ws:
            if w == 0:
                hh, ss = [CP.PropsSI(k, "P", P, "Q", 1, fl) for k in "HS"]
            else:
                hh, ss, _ = vapour(fl, P, Tsat + c["dT_max"] * w**W_POWER)
            h.append(hh)
            s.append(ss)
    return dict(
        Tc=Tc,
        Pc=Pc,
        M=CP.PropsSI("molarmass", fl),
        Ttriple=CP.PropsSI("Ttriple", fl),
        sat=sat,
        lnP=np.log(Ps),
        nW=c["n_w"],
        dTmax=c["dT_max"],
        h=h,
        s=s,
    )


def emit_tables(tables):
    lines = [
        "// Generated by tools/fluid-tables/generate.py from CoolProp "
        + CoolProp.__version__
        + ". Do not edit by hand.",
        *ATTRIBUTION,
        "// Layout and interpolation: models/real-fluids.ts and architecture §4.7.",
        "",
        "export interface FluidTableData {",
        "  readonly id: string;",
        "  readonly name: string;",
        "  /** Critical temperature (K) and pressure (Pa); molar mass (kg/mol); triple point (K). */",
        "  readonly Tc: number;",
        "  readonly Pc: number;",
        "  readonly M: number;",
        "  readonly Ttriple: number;",
        "  /** Saturation knots, T decreasing from just below T_c (uniform in sqrt(1 − T/T_c)). */",
        "  readonly sat: {",
        "    readonly T: readonly number[];",
        "    readonly lnP: readonly number[];",
        "    readonly hf: readonly number[];",
        "    readonly hg: readonly number[];",
        "    readonly sf: readonly number[];",
        "    readonly sg: readonly number[];",
        "    readonly lnvf: readonly number[];",
        "    readonly lnvg: readonly number[];",
        "  };",
        "  /** Superheated vapour: rows ln P (Pa), columns ΔT = dTmax·w³, w uniform on [0, 1]. */",
        "  readonly lnP: readonly number[];",
        "  readonly nW: number;",
        "  readonly dTmax: number;",
        "  /** Row-major: h (J/kg), s (J/(kg·K)). */",
        "  readonly h: readonly number[];",
        "  readonly s: readonly number[];",
        "}",
        "",
    ]
    for key, t in tables.items():
        c = FLUIDS[key]
        lines += [
            f"export const {key.upper()}_TABLE: FluidTableData = {{",
            f"  id: '{key}',",
            f"  name: '{c['name']}',",
            f"  Tc: {sig(t['Tc'], 10)},",
            f"  Pc: {sig(t['Pc'], 10)},",
            f"  M: {sig(t['M'], 10)},",
            f"  Ttriple: {sig(t['Ttriple'], 10)},",
            "  sat: {",
        ]
        for col in ["T", "lnP", "hf", "hg", "sf", "sg", "lnvf", "lnvg"]:
            lines.append(f"    {col}: {arr(t['sat'][col], 10 if col == 'T' else 7)},")
        lines += [
            "  },",
            f"  lnP: {arr(t['lnP'], 10)},",
            f"  nW: {t['nW']},",
            f"  dTmax: {sig(t['dTmax'])},",
            f"  h: {arr(t['h'], 6)},",
            f"  s: {arr(t['s'], 6)},",
            "};",
            "",
        ]
    return "\n".join(lines)


def rankine(fl, Pb, Pc, T3, eta_t, eta_p):
    """A simple Rankine cycle computed with CoolProp throughout (exact pump state)."""
    h1 = CP.PropsSI("H", "P", Pc, "Q", 0, fl)
    s1 = CP.PropsSI("S", "P", Pc, "Q", 0, fl)
    h2s = CP.PropsSI("H", "P", Pb, "S", s1, fl)
    h2 = h1 + (h2s - h1) / eta_p
    if T3 is None:
        h3 = CP.PropsSI("H", "P", Pb, "Q", 1, fl)
        s3 = CP.PropsSI("S", "P", Pb, "Q", 1, fl)
    else:
        h3 = CP.PropsSI("H", "P", Pb, "T", T3, fl)
        s3 = CP.PropsSI("S", "P", Pb, "T", T3, fl)
    h4s = CP.PropsSI("H", "P", Pc, "S", s3, fl)
    h4 = h3 - eta_t * (h3 - h4s)
    x4 = CP.PropsSI("Q", "P", Pc, "H", h4, fl)
    wt = h3 - h4
    wp = h2 - h1
    qin = h3 - h2
    return dict(Pb=Pb, Pc=Pc, T3=T3, eta_t=eta_t, eta_p=eta_p, h1=h1, h2=h2, h3=h3, h4=h4, x4=x4, wt=wt, wp=wp, qin=qin, eta=(wt - wp) / qin)


def refrigeration(fl, Te, Tc, eta_c, superheat, subcool):
    Pe = CP.PropsSI("P", "T", Te, "Q", 1, fl)
    Pcd = CP.PropsSI("P", "T", Tc, "Q", 0, fl)
    if superheat > 0:
        h1 = CP.PropsSI("H", "P", Pe, "T", Te + superheat, fl)
        s1 = CP.PropsSI("S", "P", Pe, "T", Te + superheat, fl)
    else:
        h1 = CP.PropsSI("H", "P", Pe, "Q", 1, fl)
        s1 = CP.PropsSI("S", "P", Pe, "Q", 1, fl)
    h2s = CP.PropsSI("H", "P", Pcd, "S", s1, fl)
    h2 = h1 + (h2s - h1) / eta_c
    T2 = CP.PropsSI("T", "P", Pcd, "H", h2, fl)
    if subcool > 0:
        h3 = CP.PropsSI("H", "P", Pcd, "T", Tc - subcool, fl)
    else:
        h3 = CP.PropsSI("H", "P", Pcd, "Q", 0, fl)
    h4 = h3
    x4 = CP.PropsSI("Q", "P", Pe, "H", h4, fl)
    return dict(Te=Te, Tc=Tc, eta_c=eta_c, superheat=superheat, subcool=subcool, Pe=Pe, Pcd=Pcd, h1=h1, h2=h2, T2=T2, h3=h3, h4=h4, x4=x4, cop=(h1 - h4) / (h2 - h1))


def reference(tables):
    rng = np.random.default_rng(20261210)
    out = {}
    for key, c in FLUIDS.items():
        fl = c["coolprop"]
        t = tables[key]
        Tsat_max = CP.PropsSI("T", "P", c["P_max"], "Q", 0, fl)
        sat = []
        for T in rng.uniform(c["T_low"], Tsat_max, 40):
            r = sat_props(fl, T)
            sat.append([T, r["P"], r["hf"], r["hg"], r["sf"], r["sg"], 1 / r["df"], 1 / r["dg"]])
        vap = []
        lnPs = t["lnP"]
        while len(vap) < 60:
            P = math.exp(rng.uniform(lnPs[0], lnPs[-1]))
            Tsat = CP.PropsSI("T", "P", P, "Q", 1, fl)
            dT = c["dT_max"] * rng.uniform(0, 1) ** W_POWER + 0.05
            if dT > c["dT_max"]:
                continue
            h, s, d = vapour(fl, P, Tsat + dT)
            vap.append([P, Tsat + dT, h, s, 1 / d])
        out[key] = dict(sat=sat, vapour=vap)
    out["rankine"] = [
        rankine("Water", 8e6, 10e3, 773.15, 1, 1),
        rankine("Water", 8e6, 10e3, None, 1, 1),
        rankine("Water", 15e6, 7.5e3, 873.15, 0.85, 0.8),
        rankine("Water", 3e6, 50e3, 623.15, 0.9, 0.9),
        rankine("Water", 1e6, 20e3, None, 0.8, 0.75),
    ]
    out["refrigeration"] = [
        refrigeration("R134a", 263.15, 313.15, 1, 0, 0),
        refrigeration("R134a", 253.15, 308.15, 0.8, 0, 0),
        refrigeration("R134a", 268.15, 323.15, 0.75, 5, 3),
        refrigeration("R134a", 233.15, 303.15, 0.85, 0, 0),
    ]
    lines = [
        "// Generated by tools/fluid-tables/generate.py from CoolProp "
        + CoolProp.__version__
        + ". Do not edit by hand.",
        *ATTRIBUTION,
        "// CoolProp values off the table knots, and whole cycles computed with CoolProp directly.",
        "// Sat rows: [T, P, hf, hg, sf, sg, vf, vg]; vapour rows: [P, T, h, s, v]. SI throughout.",
        "",
        "export const FLUID_REFERENCE = " + json.dumps(out, indent=None, default=float) + " as const;",
        "",
    ]
    return "\n".join(lines)


def main():
    os.makedirs(OUT, exist_ok=True)
    tables = {key: table(key, c) for key, c in FLUIDS.items()}
    with open(os.path.join(OUT, "fluid-tables.ts"), "w") as f:
        f.write(emit_tables(tables))
    with open(os.path.join(OUT, "fluid-reference.ts"), "w") as f:
        f.write(reference(tables))
    print("wrote", OUT)


if __name__ == "__main__":
    main()
