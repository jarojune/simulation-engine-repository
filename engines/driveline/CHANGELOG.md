# @simengr/driveline

## 0.1.1

### Patch Changes

- No change to the code or to any number. This version is published through npm trusted publishing,
  with no npm token, which npm needs to see once for each package before it will keep the setting.

## 0.1.0

First release. Shafts with inertia joined by torsion springs with dampers, rigid gears and a
friction clutch. The physics review of this version is approved (JRJune, 2026-12-21).

- Five built-in scenes, chosen by the `scene` param: a two- and a three-inertia torsional rig, a
  gear pair, a clutch between two shafts, and an engine, clutch, gearbox and wheel. The drive
  torque, the load torque and the clutch's engagement are live inputs.
- Energy and angular momentum ledgers, both closed to rounding. A step in which the clutch's slip
  reaches zero is split there, so the clutch never makes negative heat.
- Ten claims, against the analytic solutions and against Project Chrono's shaft elements, and 27
  golden traces.
- On contract v2, with five presets, `save` and `restore`.

Needs kernel 0.4.0. Its model card, `MODEL.md`, ships with it.
