# ADR 0003: Ship built JavaScript with an `exports` map

- **Status:** accepted
- **Date:** 2026-12-11
- **Plan item:** P1-D3

## Context

thermo-explore's `@thermo/core` was TypeScript source, consumed directly by Vite and Vitest
inside one workspace. Published packages are different. Node does not strip types from
files in `node_modules`, and hosts without a TypeScript-aware bundler need plain JavaScript.

## Decision

- Each package is built with `tsc -p tsconfig.build.json` into `dist/`: ES modules, `.d.ts`
  files and source maps with the sources inlined. Each source file becomes one module.
- Packages are ESM only and declare `"sideEffects": false`. Each entry point in `exports` has
  a `types` and an `import` condition, and there is no `require` condition.
- In the workspace, `exports` points at `src/`, so tests and type checks need no build step.
  `publishConfig.exports` swaps in `dist/` when the package is packed.
- Relative imports carry a `.js` extension. Each package is type-checked with `NodeNext`
  resolution, so a missing extension is a type error.
- `tools/check-pack.ts` (`pnpm check:pack`, run in CI and before every release) packs each
  package and checks the manifest, exports, LICENSE, README and verification report. It
  then installs the tarballs into an empty project, imports every entry point from plain
  Node and type-checks a `NodeNext` consumer.

## Consequences

- The packages work in Node 22 without a bundler. On 2026-12-11, all 17 entry points of the
  published 0.1.0 packages imported cleanly into an empty npm project.
- CommonJS consumers have to use dynamic `import()`. `require()` is not supported.
- Tree-shaking still works. thermo-explore's concept pages did not grow when it switched to the
  packages ([phase 1 results](../spikes/phase1.md#js-size)).
- Source maps point into the inlined TypeScript, so a stack trace in a host leads to the
  original line.
