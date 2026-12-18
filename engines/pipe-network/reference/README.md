# Pipe Network's reference solutions

`epanet.json` holds the solutions OWA-EPANET 2.2 computes for every example network of the
manifest, for two of them again with changed inputs, and for EPANET's Net1, Net2 and Net3
reduced to stage 1 (P4-D11, P5-D9, P5-D10). The claims `pipe-network/epanet` and
`pipe-network/epanet-fill` in [`../src/claims.test.ts`](../src/claims.test.ts) compare the
engine with them in CI, which needs no EPANET and no C compiler.

- **Recorded by** [`tools/references/pipe-network-epanet.ts`](../../../tools/references/pipe-network-epanet.ts),
  with the C driver [`pipe-network-epanet.c`](../../../tools/references/pipe-network-epanet.c)
  and the .inp converter [`pipe-network-inp.ts`](../../../tools/references/pipe-network-inp.ts).
  The file names the three scripts' SHA-256 (line endings as LF), and a test checks them, so a
  changed script needs a new recording.
- **EPANET version:** OWA-EPANET at commit `4d8d82d` (tag v2.2), fetched into
  `.cache/epanet/`. The checked-in file was recorded on 2026-12-18 on Windows 11 x64 with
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

## The networks

Net1, Net2 and Net3 come from EPANET's `example-networks/` at the same commit; the converter
reduces them to stage 1 and writes them to [`../networks/`](../networks), each with the list of
what it changed. In short:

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

## Recording again

On a machine with a C compiler (`$CC`, `cc`, `gcc` or `clang`; on Windows, Visual Studio's C++
tools are found through vswhere) and git:

```bash
pnpm reference:pipe-network          # writes networks/ and reference/epanet.json
pnpm reference:pipe-network --check  # records again and compares, writes nothing
```

CI does not run it; the cloud sessions this repository is built in cannot fetch or compile
EPANET.
