# Kernel 0.4.0 release checks (phase 4, step 8)

What was checked on the release candidate before anything was published. Measured on 2026-12-28 on
a Linux cloud VM with Node 22, from `main` at `0a6c3ff` with this step's changes.

## What the release holds

| Package                                                                                        | On npm | Release | Why                                                                                     |
| ---------------------------------------------------------------------------------------------- | ------ | ------- | --------------------------------------------------------------------------------------- |
| `@simengr/kernel`                                                                              | 0.3.0  | 0.4.0   | Exact maths, `save` and `restore`, structured models, solver ledgers, `steady`, solvers |
| `@simengr/verify`                                                                              | 0.3.0  | 0.4.0   | Checks for each of those; a steadier allocation check                                   |
| `@simengr/equations`                                                                           | 0.1.1  | 0.2.0   | Head-loss laws; exact maths                                                             |
| `@simengr/runtime`                                                                             | 0.1.0  | 0.2.0   | Run records, saved runs, sweeps, models and results                                     |
| `heat-grid`, `thermal-network`, `particle-lab`, `piston-lab`, `quanta-exchange`, `monte-carlo` | 0.1.2  | 0.2.0   | Exact maths (P4-D9), `save` and `restore`                                               |
| `vibration-lab`, `pipe-network`, `driveline`                                                   | none   | 0.1.0   | First releases (phase 5), physics reviews approved                                      |
| `beam`                                                                                         | none   | 0.1.0   | First release (phase 6), physics review approved with notes                             |
| `@simengr/protocol`                                                                            | none   | 0.1.0   | First release: the `simengr` command, with the ten engines above                        |

`beam` was added on 2026-12-29, when its physics review was approved with notes and the owner chose
to include it. The next section's checks were then repeated and gave the same results, except two
that Beam does not touch: Pipe Network's seed sweep and the thermo-explore trial, which are from
2026-12-28.

Every package that takes the kernel as a peer dependency now asks for `>=0.4.0 <1.0.0`, and the four
engines that take the equations ask for `>=0.2.0 <1.0.0`. With an older kernel or equations a run
would use `Math` and could differ in its last bits.

## Results

| Check                                                                 | Result                                                                                     |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Every package's tests, lint, types, layering, bibliography, build     | pass                                                                                       |
| Gallery browser tests in Chromium                                     | 74 passed                                                                                  |
| Runs recorded in Chromium, replayed in Python through `simengr serve` | 56 of 56 match, bit for bit                                                                |
| Pack check: 15 tarballs installed into an empty project               | passes; the installed `simengr` serves a run and replays its record                        |
| Pipe Network at 200 random base seeds                                 | 30,000 test runs, no failure                                                               |
| thermo-explore on the tarballs (`main` at `4c044d0`), nothing pushed  | types, layering, 598 tests, content check and build pass; 94 end-to-end tests pass (below) |

**The other engines' seed sweep** is step 1's ([200 seeds](phase4-exact-maths.md#the-200-seed-sweep)):
their code has not changed since, except the version in each manifest. Pipe Network's was repeated
because its physics review asks for the full verification on the release candidate.

**The pack check found two gaps in itself**, both fixed: it started every engine without a model, so
it could not run Pipe Network, and it did not run the installed `simengr` command.

**thermo-explore, end to end.** All 94 tests pass, on a quiet machine. In a first run, with Pipe
Network's seed sweep running beside it, one of the 94 timed out: "heat and work: pushing the piston
does work on the gas and heats it" (`e2e/unit2.spec.ts`). That test takes 26.0 s of its 30 s limit
when the machine is quiet, with the release candidate and with the published packages alike (three
runs each), so it runs out of time under load. It is worth a longer limit in step 9.

Step 9 there needs only the new version ranges in `packages/core/package.json` and
`packages/runtime/package.json`. No source changed in the trial.

## Checked from npm

On 2027-01-01, after pull request 107 merged and the release run published every package.

| Check                                                                   | Result                                                                                                      |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| All 15 packages at the versions above                                   | pass                                                                                                        |
| Provenance attestation of each                                          | present, naming the merge commit `6e1bf3e`                                                                  |
| Files against tarballs packed here from that commit                     | the same, except the test reports' dates, timings and commit, and the order of keys in some `package.json`s |
| Claims in each engine's shipped `verification.json`                     | every one passed                                                                                            |
| Installed into an empty project: `simengr list`                         | ten engines                                                                                                 |
| The 56 runs recorded in Chromium, replayed through the installed server | 56 of 56 match, bit for bit                                                                                 |

`npm audit signatures` could not verify the attestations' signatures, because the cloud session
cannot reach Sigstore's key server.

## Not checked here

`pnpm check:references` needs Crossref's API (`api.crossref.org`), which the cloud session cannot
reach. This step adds no bibliography entry.
