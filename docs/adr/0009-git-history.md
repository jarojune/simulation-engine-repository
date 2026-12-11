# ADR 0009: Moved files keep their git history

- **Status:** accepted
- **Date:** 2026-12-10 (decided); recorded 2026-12-11
- **Plan item:** P1-D9

## Context

Many tolerances, seeds and reference values in the tests are explained only by the commit
that introduced them. Copying the files would have left `git blame` pointing at a single
"import" commit.

## Decision

- Run `git filter-repo` on a fresh clone of thermo-explore. It keeps only the moved paths
  (`--path`), renames them into `packages/<name>/src/` (`--path-rename`), and appends an
  `Imported-From: jarojune/thermo-explore@<sha>` trailer to every rewritten commit.
- Merge the result into this repository with `--allow-unrelated-histories`. The pull request
  that carries it is merged with a merge commit, never squashed or rebased.

## Consequences

- Checked at the gate (2026-12-11): all 18 imported commits carry an `Imported-From` trailer.
  For each of the 70 moved source files, and for the fluid-table generator,
  `git log --follow` reaches the commit whose trailer names the file's first commit in
  thermo-explore.
- The old history also stays in thermo-explore, where the files were deleted in step 6.
- Any later import (phases 2 and 3 move engines) should use the same procedure, and must
  not be squash-merged.
