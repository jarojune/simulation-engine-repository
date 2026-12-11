# ADR 0012: Snapshot layouts are declared as data, and one decoder reads them all

- **Status:** accepted by the owner on 2026-12-11 (P2-D7)
- **Date:** 2026-12-11
- **Implements:** [phase 2 plan](../phase-2-plan.md), step 1

## Context

A v1 snapshot is a `Float32Array` of render data, transferred from the worker to the main
thread. Each thermo-explore engine has a hand-written decoder for it
(`decodeHeatGridSnapshot`, `decodeNetworkSnapshot`, `decodeParticleSnapshot`). A host in
another language, or the conformance suite, cannot read a buffer without that code.

The three formats share one shape: a fixed header, then blocks whose lengths are fixed
(Thermal Network: four blocks of 3) or follow from header fields (Heat Grid: `T` and `codes`,
each `nx·ny`; Particle Lab: `n` records of 4 and `hits` records of 3).

## Decision

- A `SnapshotLayout` declares the element type (`float32`), the header fields in order, and the
  arrays after them. An array's `count` is a fixed number or the product of named header
  fields. Its optional `fields` name the elements of one record, which sets the stride.
- Header and array keys share one namespace, so a host can flatten a decoded snapshot.
  (Particle Lab's count field will need a name of its own, such as `hitCount`, when it moves
  in phase 3.)
- `decodeSnapshot(layout, buffer)` in the kernel reads any declared layout. It returns the
  header values and the arrays as views, not copies, and throws `SnapshotLayoutError` unless
  the buffer is exactly as long as its layout and header say. `checkSnapshotLayout` and
  `snapshotLength` are exported for the conformance suite and for hosts.
- `decodeHeatGridSnapshot` and `decodeNetworkSnapshot` stay, as thin wrappers, because
  thermo-explore's views use them.

## Consequences

- Checked against the real engines: for every Heat Grid scene at 16, 32, 64 and 96 cells, and
  every Thermal Network layout, the generic decoder gives the same values as the engine's own
  decoder (28 snapshots, thermo-explore `d6d551c`).
- The conformance suite can check every snapshot against its layout (step 2).
- Snapshots stay render data. Restorable state is a different thing and comes with run
  records in phase 4 (P2-D11).
