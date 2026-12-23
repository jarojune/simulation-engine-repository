# Architecture decision records

Each record states one decision, why it was made and what follows from it. Records are
never edited to change a decision: a later record supersedes them.

| ADR                                             | Decision                                                                                        | Status                                               |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| [0001](0001-npm-scope-and-registry.md)          | Publish public packages on npm under `@simengr`                                                 | accepted; amended 2026-12-15                         |
| [0002](0002-equation-format-in-kernel.md)       | The equation format lives in the kernel                                                         | accepted                                             |
| [0003](0003-ship-built-javascript.md)           | Ship built JavaScript with an `exports` map                                                     | accepted                                             |
| [0004](0004-pure-move.md)                       | Phase 1 is a pure move                                                                          | accepted                                             |
| [0005](0005-test-tags-and-verified-panels.md)   | Test tags travel with the tests; packages ship their test reports                               | accepted                                             |
| [0006](0006-versioning.md)                      | Independent versions with Changesets; the kernel is a peer dependency                           | accepted; amended by 0010                            |
| [0007](0007-toolchain-parity.md)                | Same toolchain as thermo-explore                                                                | accepted                                             |
| [0008](0008-facade-in-thermo-explore.md)        | `@thermo/core` stays as a facade over the packages                                              | accepted                                             |
| [0009](0009-git-history.md)                     | Moved files keep their git history                                                              | accepted                                             |
| [0010](0010-kernel-peer-range.md)               | Equations and verify accept any 0.x kernel from 0.1.0                                           | accepted                                             |
| [0011](0011-engine-contract-v2.md)              | Engine contract v2 extends v1 with a manifest of plain data                                     | accepted; amended by 0027, 0028, 0029 and 0031       |
| [0012](0012-snapshot-layouts.md)                | Snapshot layouts are declared as data, and one decoder reads them all                           | accepted                                             |
| [0013](0013-conformance-suite.md)               | The conformance suite is a Node-only entry point of @simengr/verify                             | accepted                                             |
| [0014](0014-gallery.md)                         | The gallery is a static site built from manifests, on Cloudflare Pages                          | accepted; amended 2026-12-15                         |
| [0015](0015-kernel-1-0-criteria.md)             | The kernel reaches 1.0 when the contract has carried every kind of engine it must support       | accepted                                             |
| [0016](0016-one-package-per-engine.md)          | One npm package per engine, versioned on its own                                                | accepted                                             |
| [0017](0017-claims-and-golden-traces.md)        | Claims are tagged tests with a shipped record; golden traces change only in a minor release     | accepted; amended 2026-12-15                         |
| [0018](0018-shared-bibliography.md)             | One shared bibliography, in thermo-explore's format                                             | accepted                                             |
| [0019](0019-physics-review.md)                  | A physics reviewer signs off each engine version in its model card                              | accepted; amended 2026-12-15, 2026-12-16, 2026-12-17 |
| [0020](0020-engines-may-use-equations.md)       | Engines may use `@simengr/equations` as a peer dependency                                       | accepted                                             |
| [0021](0021-runtime-package.md)                 | `@simengr/runtime` runs engines by object, with the Estimator for error bars                    | accepted                                             |
| [0022](0022-random-seeds-and-failure-rates.md)  | Tests can run at random seeds, and each statistical claim states its failure rate               | accepted                                             |
| [0023](0023-nightly-random-seed-runs.md)        | A nightly workflow runs every engine's tests at random seeds                                    | accepted                                             |
| [0024](0024-tolerances-tuned-to-a-seed.md)      | A test tuned to its seed may change, with the evidence and a physics review                     | accepted                                             |
| [0025](0025-scope-beyond-physics.md)            | Engines may model mechanistic systems beyond physics, one domain at a time                      | accepted                                             |
| [0026](0026-protocol-package.md)                | `@simengr/protocol` is a Node-only package, the `simengr` CLI, and nothing depends on it        | accepted                                             |
| [0027](0027-model-input-and-results.md)         | An engine may take a structured model, checked against a schema, and return per-element results | accepted 2026-12-18; amends 0011                     |
| [0028](0028-solver-ledger-class.md)             | A ledger may close to an iterative solver's tolerance                                           | accepted 2026-12-18; amends 0011                     |
| [0029](0029-steps-of-varying-length.md)         | A step always covers its dt; an engine may offer a shorter one that lands on an event           | accepted 2026-12-22; amends 0011                     |
| [0030](0030-coupling-engines-in-the-runtime.md) | Coupled engines meet at a shared interval, and a coupling carries its own evidence              | accepted 2026-12-22                                  |
| [0031](0031-steady-engines.md)                  | A manifest may say that time means nothing to its engine                                        | accepted 2026-12-22; amends 0011                     |
