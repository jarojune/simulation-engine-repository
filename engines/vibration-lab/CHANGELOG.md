# @simengr/vibration-lab

## 0.1.1

### Patch Changes

- No change to the code or to any number. This version is published through npm trusted publishing,
  with no npm token, which npm needs to see once for each package before it will keep the setting.

## 0.1.0

First release. One mass on a linear spring with a viscous damper, driven by a sinusoidal force and
by a live force a host sets between steps. The physics review of this version is approved (JRJune,
2026-12-18).

- Free decay in all three damping regimes, resonance, and the work that drives it, by the implicit
  midpoint rule. The energy ledger closes to rounding.
- Eight claims, against the analytic solutions and against Project Chrono, and 21 golden traces.
- On contract v2, with four presets, `save` and `restore`. The drive's `sin` comes from the
  kernel's exact maths, so a run gives the same bits in every JavaScript engine.

Needs kernel 0.4.0. Its model card, `MODEL.md`, ships with it.
