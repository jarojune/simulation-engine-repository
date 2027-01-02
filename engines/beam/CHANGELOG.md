# @simengr/beam

## 0.2.0

### Minor Changes

- 646697f: Bending moments, shear forces and support reactions, at rest under the loads in effect.

  - Ten new `results`: the moment and shear at both ends of every element (`staticMoments`,
    `staticShears`) and on both sides of the point load (`staticMomentsAtLoad`, `staticShearsAtLoad`),
    the force and couple of each support (`staticReactions`, `staticReactionCouples`), and the least and
    greatest moment and shear with their places (`staticMomentExtremes`,
    `staticMomentExtremePositions`, `staticShearExtremes`, `staticShearExtremePositions`). The model card
    gives their signs.
  - They are the forces at rest, not those of the motion, which can be larger.
  - Four new claims: `static-moment-shear`, `static-reactions`, `static-extremes` and
    `static-equilibrium`.
  - No number reported before has changed. The golden traces are recorded again because they hash all
    results together; their observables and snapshots are the same. Every claim was re-verified.

## 0.1.1

### Patch Changes

- No change to the code or to any number. This version is published through npm trusted publishing,
  with no npm token, which npm needs to see once for each package before it will keep the setting.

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
