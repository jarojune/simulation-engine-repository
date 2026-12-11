# Phase 1 baseline (step 0)

What "unchanged" means for phase 1, recorded before anything moved. The gate in
[the phase 1 plan](../../phase-1-plan.md#4-gate-checklist) compares against these files.

- **Source:** thermo-explore at `4d11e58` ("Add references to every concept page"), a clean
  checkout with `pnpm install --frozen-lockfile`.
- **Recorded:** 2026-12-11, Node 22.23.5, pnpm 10.28.0, Linux.
- **Commands:** in thermo-explore, `pnpm test`, `pnpm report:tests` and `pnpm build`; then in
  this repository, `pnpm baseline <thermo-explore checkout> docs/spikes/phase1-extract-baseline`
  ([`tools/phase1-baseline.ts`](../../../tools/phase1-baseline.ts)).

| File                         | Contents                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| [`tests.txt`](tests.txt)     | 1316 tests, all passed: one line per test, `file › describe › … › test`, then its status. Sorted.                               |
| [`tags.txt`](tags.txt)       | Tests per tag: 36 `@concept:` tags and 88 `@eq:` tags, from `apps/site/src/data/test-report.json`.                              |
| [`page-js.txt`](page-js.txt) | Per built page: JS loaded up front (inline scripts and their static imports) and in total (adding islands and dynamic imports). |
| [`chunks.txt`](chunks.txt)   | Every built JS chunk with its hash stripped, raw and gzipped bytes.                                                             |

## Notes

- 1316 tests: 1179 in `packages/core`, 41 in `packages/runtime` and 96 in `packages/ui`.
  Of the core tests, 605 move to this repository in phase 1 and 574 stay (engines,
  exercises, `dice` and `boundary`). All 1316 are listed so the merged inventory can be
  checked whole.
- Every concept page hydrates islands from one shared bundle (`index.js`), so every concept
  page has the same total. `RealFluidCycles.js` holds the fluid tables and loads only through
  a dynamic import. `engine-worker.js` is the Web Worker and is not counted in any page; it
  is in `chunks.txt`. A size change after step 6 will show in `chunks.txt` first.
- The step 0 plan put these files in thermo-explore. They live here instead because the
  gate is checked and written up here (step 8), and the tool that made them is here to run
  again on the merged result.
