# @simengr/beam

## 0.1.0

First release. One straight, uniform beam in bending: a cantilever, simply supported or fixed at
both ends. The physics review of this version is approved with notes (JRJune, 2026-12-29).

- The motion under a point load and a uniform load, both live inputs, and the static deflection the
  beam would settle to under them.
- The six lowest natural frequencies and their mode shapes, through `results`.
- Cubic finite elements and average-acceleration Newmark, with an energy ledger closed to rounding.
- Nineteen claims, against the exact solutions, ROSS and Project Chrono, and golden traces.
- On contract v2, with presets, `save` and `restore`.

Known limitation: the velocity is inaccurate just after a sudden load. It reports no moments, shear
forces or support reactions.

Needs kernel 0.4.0. Its model card, `MODEL.md`, ships with it.
