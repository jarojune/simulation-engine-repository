# Phase 1 result (step 8)

The same measurements as the [step 0 baseline](../phase1-extract-baseline/README.md), taken
from thermo-explore at `bc2d862` (the head of [jarojune/thermo-explore#1](https://github.com/jarojune/thermo-explore/pull/1), merged as `d6d551c`)
with `@simengr/*` 0.1.0 installed from npm. Recorded 2026-12-11 with
`pnpm baseline <thermo-explore checkout> docs/spikes/phase1-result`.

| File                         | Contents                                                                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| [`tests.txt`](tests.txt)     | The 711 tests that thermo-explore runs itself. The other 605 are in the packages' shipped reports (see [results](../phase1.md)). |
| [`tags.txt`](tags.txt)       | Tests per tag, from the merged report. Identical to the baseline.                                                                |
| [`page-js.txt`](page-js.txt) | JS per built page.                                                                                                               |
| [`chunks.txt`](chunks.txt)   | Every built JS chunk, hash stripped, raw and gzipped bytes.                                                                      |
