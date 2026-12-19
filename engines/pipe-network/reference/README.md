# Pipe Network's reference solutions

`epanet.json` holds the solutions OWA-EPANET 2.2 computes for 45 cases (P4-D11, P5-D9, P5-D10):
every example network of the manifest, two of them again with changed inputs, modified versions
of EPANET's Net1, Net2 and Net3, and 34 cases under Darcy–Weisbach and Chezy–Manning (issue 86,
point 12; [below](#the-other-two-laws)). The claims `pipe-network/epanet` and
`pipe-network/epanet-fill` in [`../src/claims.test.ts`](../src/claims.test.ts) compare the
engine with them in CI, which needs no EPANET and no C compiler.

- **Recorded by** [`tools/references/pipe-network-epanet.ts`](../../../tools/references/pipe-network-epanet.ts),
  with the C driver [`pipe-network-epanet.c`](../../../tools/references/pipe-network-epanet.c)
  and the .inp converter [`pipe-network-inp.ts`](../../../tools/references/pipe-network-inp.ts).
  The file names the SHA-256 of the three scripts and of
  [`friction-cases.ts`](../src/friction-cases.ts) (line endings as LF), and a test checks them, so a
  changed script needs a new recording.
- **EPANET version:** OWA-EPANET at commit `4d8d82d` (tag v2.2), fetched into
  `.cache/epanet/`. The checked-in file was recorded on 2026-12-19 on Windows 11 x64 with
  Microsoft C/C++ 19.44.35229 (Visual Studio 2022 Build Tools).
- **What EPANET is asked for:** the toolkit's `ENopenH`, `ENinitH` and `ENrunH` on a single
  period, with `ACCURACY` 10⁻⁸ (the toolkit's floor), `HEADERROR` 10⁻⁹ m, no limit on the flow
  change (`FLOWCHANGE` 0) and 500 trials. Each case runs twice: to convergence, and stopped one
  iteration short, so the file carries EPANET's last correction of every head and flow. The
  driver also reads EPANET's internal sparse structure (`types.h`): the coefficients of the head
  system and the entries of its factor, which `epanet-fill` compares.
- **Why no limit on the flow change:** a pipe with no flow under a power law, like the balanced
  bridge's cross pipe, lies on EPANET's line of slope `RQTOL`. Rounding of 10⁻¹⁴ m in its end
  heads moves its flow by about 10⁻⁸ m³/s at every iteration, so no flow-change limit below that
  is ever met, and EPANET reports the network unbalanced.

## Build with `_USE_MATH_DEFINES`

EPANET's `types.h` defines `PI` as 3.141592654 unless the C library defines `M_PI`. Microsoft's
compiler defines `M_PI` only under `_USE_MATH_DEFINES`, so a plain Windows build uses the
rounded π, and its Darcy–Weisbach and Chezy–Manning resistances move by 2.6×10⁻¹⁰ relative
against a Linux build. The script defines `_USE_MATH_DEFINES` on every compiler, so the
recording does not depend on the platform. Before the fix, every Darcy–Weisbach and
Chezy–Manning head differed from the engine's by that relative amount; after it, by 10⁻¹³ m.

## The benchmark networks are modified

Net1, Net2 and Net3 come from EPANET's `example-networks/` at the same commit; the converter
reduces them to stage 1 and writes them to [`../networks/`](../networks), each with the list of
what it changed. **They are not the published networks, and their heads and flows are not the
published ones.** They are regression cases for the solver on real layouts. The rules:

- **Tanks** become reservoirs at their elevation plus initial level.
- **Pumps:** a closed one is removed. A running one is removed and its delivery node becomes a
  reservoir at the suction head plus the pump's design head (Net1's pump 9: 320.04 m; Net3's
  pump 335: 109.118 m). Net3's pump 10 and pipe 330 start closed and are removed.
- **Patterns, controls, quality, reactions and energy** are dropped: demands are base demands.
- **Units:** US customary to SI by EPANET's own factors (0.3048 m a foot, 0.028317 m³ a cubic
  foot), so the conversion adds no difference of its own.
- Reservoirs left joined to no pipe are removed. Valves, emitters and multiple demands per
  junction are refused; none of the three networks has them.

So these are EPANET's networks in shape and data, not in behaviour over a day: they check the
solver on real layouts with up to 91 junctions and 116 pipes, not the reduction.

Every change, network by network, as the converter writes it:

**Net1, modified:**

- Tank 2 is a reservoir at its elevation plus its initial level, 295.656 m.
- Demands are the base demands: patterns are dropped.
- Dropped: controls, quality, reactions, energy.
- Units: GPM and US customary to SI, by EPANET's factors (0.3048 m a foot, 0.028317 m³ a cubic
  foot).
- Pump 9 is removed; its delivery node 10 is a reservoir at the suction head plus the pump's
  design head, 320.04 m.
- Reservoir 9 is joined to no pipe: removed.

**Net2, modified:**

- Tank 26 is a reservoir at its elevation plus its initial level, 88.9102 m.
- Demands are the base demands: patterns are dropped.
- Dropped: quality, sources, reactions, energy.
- Units: GPM and US customary to SI, by EPANET's factors (0.3048 m a foot, 0.028317 m³ a cubic
  foot).

**Net3, modified:**

- Tank 1 is a reservoir at its elevation plus its initial level, 44.196 m.
- Tank 2 is a reservoir at its elevation plus its initial level, 42.672 m.
- Tank 3 is a reservoir at its elevation plus its initial level, 48.1584 m.
- Demands are the base demands: patterns are dropped.
- Dropped: controls, reactions, energy.
- Units: GPM and US customary to SI, by EPANET's factors (0.3048 m a foot, 0.028317 m³ a cubic
  foot).
- Pipe 330 starts closed: removed.
- Pump 10 starts closed: removed.
- Pump 335 is removed; its delivery node 61 is a reservoir at the suction head (from River,
  through pipe 60) plus the pump's design head, 109.118 m.
- Reservoir Lake is joined to no pipe: removed.

## The other two laws

[`friction-cases.ts`](../src/friction-cases.ts) defines these 34 cases:

- **Stars** (`reynolds-star`, with hot and cold water, and `manning-star`): pipes that each run
  from one reservoir to a junction of their own, so every flow is known and every head is one
  pipe's loss. Under Darcy–Weisbach they cover 26 Reynolds numbers from 100 to 10⁷, close
  together at 2000 and 4000, at ε/D from 10⁻⁴ to 0.05; under Chezy–Manning n from 0.009 to 0.02,
  D from 0.1 to 1 m and speeds from 1 mm/s to 5 m/s.
- **Random networks:** twelve under Darcy–Weisbach with little demand, so that laminar,
  transitional and turbulent pipes meet in one network, and six under Chezy–Manning.
- **The loop and the modified Net1 to Net3 under each law.** Each pipe's C is mapped onto the
  other law's range (C 150 to 40 onto ε 0.01 to 5 mm, or n 0.009 to 0.02). These are not
  equivalent pipes, only the same layouts.
- **Little demand:** the loop at 10 %, 2 % and 0.5 % and Net2 at 5 %, under Darcy–Weisbach.

The cases with little demand have their reservoirs at or near 0 m. EPANET solves for the heads
themselves, and where heads near 80 m differ by microns to millimetres its rounding shows: on one
such network it never met its own accuracy of 10⁻⁸ in 500 trials, and on Net2 at 5 % demand its
flows were 4 × 10⁻¹³ m³/s from the engine's, against 5 × 10⁻¹⁷ m³/s once its heads were measured
from the first reservoir. Only differences of head matter, so moving them all changes no flow.
EPANET's warning 6, negative pressure, is accepted: it changes nothing in a demand-driven solve.

## Recording again

On a machine with a C compiler (`$CC`, `cc`, `gcc` or `clang`; on Windows, Visual Studio's C++
tools are found through vswhere) and git:

```bash
pnpm reference:pipe-network          # writes networks/ and reference/epanet.json
pnpm reference:pipe-network --check  # records again and compares, writes nothing
```

CI does not run it; the cloud sessions this repository is built in cannot fetch or compile
EPANET.
