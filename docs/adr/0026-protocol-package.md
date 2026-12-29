# ADR 0026: `@simengr/protocol` is a Node-only package, the `simengr` CLI, and nothing depends on it

- **Status:** accepted by the owner on 2026-12-17, with the phase 4 plan (section 1, "Package
  dependencies after phase 4"; P4-D4 to P4-D6). This record writes down the exception the plan
  describes. Amended on 2026-12-29 (the engines it serves).
- **Date:** 2026-12-17
- **Implements:** [phase 4 plan](../phase-4-plan.md), step 5
- **Amends:** the "no runtime dependencies" rule in [AGENTS.md](../../AGENTS.md), as
  [ADR 0013](0013-conformance-suite.md) did for verify's Node-only entry points

## Context

Every package so far runs unchanged in Node, a Web Worker and a browser: its sources import no
npm package and no Node built-in, and dependency-cruiser enforces it. Phase 4 adds a way in
for programs in other languages: a command, `simengr`, that speaks newline-delimited JSON over
stdio (P4-D4), finds engines by id (P4-D5) and runs batch sweeps in parallel (P4-D6). Reading
stdin, writing files and starting `worker_threads` workers all need Node's built-ins, and no
browser program can use any of it.

## Decision

- **A new package, `@simengr/protocol`,** holds the protocol server, the `simengr` command
  (`bin`) and the sweep workers. It may import Node built-ins (`node:fs`, `node:readline`,
  `node:worker_threads` and so on) in its sources, not only in tests. Like every package, it
  imports no third-party package at run time.
- **It depends on the kernel, the runtime and the six engines** (P4-D5), as `dependencies`, so
  that `npx simengr` works with nothing else installed. Its tests may also use verify.
- **Nothing depends on it.** No package, engine or app may import `@simengr/protocol`, so its
  Node code can never reach a browser bundle. The runtime stays free of Node: the protocol
  server is a class that takes a line and returns a line, built on the runtime's driver, run
  records and sweeps, which are all pure.
- **dependency-cruiser enforces all three**: `protocol-only-kernel-runtime-engines`,
  `protocol-only-node-built-ins` and `nothing-depends-on-protocol` in
  `.dependency-cruiser.cjs`. The ESLint purity rule (no DOM, no timers, no `Math.random`)
  applies to it as to every package.
- **The specification is [`docs/protocol.md`](../protocol.md)**, the contract for clients in
  other languages. Version 1 is newline-delimited JSON over stdio, with snapshots in base64;
  WebSocket and binary frames wait (phase 4 plan, section 6).

## Consequences

- AGENTS.md's "no runtime dependencies" rule names this exception beside ADR 0013's.
- The package starts `"private": true`, so the pack check, the README's version check and the
  gallery skip it until phase 4's release step (step 8), which publishes it with provenance,
  as version 0.1.0.
- In this repository the package's `exports` point at TypeScript sources, so the built
  `dist/cli.js` runs only once installed from npm. Here, `pnpm simengr <command>` runs it from
  source through tsx, and its tests start it the same way, as a child process.
- An engine outside the six is served with `--engine <package or file>`; engines need no
  change to be served.

## Amendment: the engines it serves (2026-12-29)

The first release, 0.1.0, depends on ten engines, not six: the owner chose to publish Vibration
Lab, Pipe Network and Driveline with it (2026-12-28), then Beam (2026-12-29). A private engine
cannot be a dependency of a published package, since npm could not install it. So an engine joins
the built-in list for its own first release. If the command is released before an engine is, the
engine leaves the list, and the repository's tests serve it with `--engine`.
