---
'@simengr/beam': minor
---

Bending moments, shear forces and support reactions, at rest under the loads in effect.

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
