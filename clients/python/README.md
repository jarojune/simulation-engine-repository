# The Python client

A client for the [simengr protocol](../../docs/protocol.md), and `replay.py`, which replays run
records through `simengr serve` and compares every checkpoint bit for bit. Python 3.9 or later
(tested with 3.11 to 3.13), standard library only. It is the first program outside TypeScript to use the engines (phase 4,
step 7, P4-D7); it is not published to PyPI in phase 4.

## Replay a run record

```console
$ python3 clients/python/replay.py run.json
MATCHED  run.json: heat-grid 0.1.2, 600 steps, 13 checkpoints bit for bit
1 records: 1 matched, 0 differed, 0 differed on lenient engines (reported only), 0 errors
```

A record is a run record's JSON (the gallery demo's "Download run record"), a file holding a
gallery link (`…#run=…`), or the link itself. A folder replays every `.json`, `.link` and
`.txt` file in it. The exit code is 0 if every record matched, 1 if one differed and 2 if one
could not be read or replayed. `--lenient <engine,…>` reports those engines' differences
without failing on them, and `--json` prints one JSON line per record.

The replay is this program's own: it opens a run with the record's engine, seed and params (or
restores its saved start), makes each change the record logs at the step where it took effect,
and at every checkpoint asks the server for the observables and compares them, as doubles,
with the record's (−0 differs from 0; NaN matches NaN). It does not call the server's `replay`.

## Drive an engine

```python
import sys
sys.path.insert(0, "clients/python")  # or copy the simengr folder next to your program

from simengr import Client, decode_values

with Client() as sim:
    run = sim.open("heat-grid", preset="slab", seed=1)["run"]
    sim.set_inputs(run, {"Thot": 400.0})
    frame = sim.step(run, 500)
    print(decode_values(frame["obs"])["Tmean"])
```

`Client` has a method for each operation (`hello`, `list`, `open`, `set_params`,
`set_inputs`, `action`, `reset`, `step`, `advance`, `observe`, `snapshot`, `results`, `save`,
`restore`, `record_start`, `record_take`, `record_stop`, `replay`, `close_run`) and
`request(op, **fields)` for any other. For an engine that takes a structured model (ADR 0027),
`open` takes `model=` (plain JSON data, such as a dict) or `example=` (an example model's id),
and `results(run)` gives its per-element results; `replay.py` passes a record's model through. A refused request raises `ProtocolError`, with the protocol's error `code`.
Replies come as the server wrote them, with −0, NaN and the infinities as strings;
`decode_number` and `decode_values` turn them into floats, and requests may hold any float.

## The server

`Client()` starts, in order: the command in `SIMENGR_SERVE` (such as `npx simengr serve`); in a
checkout of this repository with its packages installed (`pnpm install`), the CLI from source
through tsx; or `simengr serve` from the PATH. `Client([...])` and `replay.py --server "…"`
name another command.

## Tests

`pnpm test:python` runs the tests (`python3 -m unittest`) against `simengr serve` from source:
the number encoding and link decoding, and every preset of every engine recorded through the
protocol with an input, a param and an action changed mid-run and a reset, then replayed in
Python bit for bit. Seeds follow `testSeed` (`SIMENGR_SEEDS=random` with `SIMENGR_SEED_BASE`).

In CI, the browser tests record a run of every preset of every engine in a Chromium Web Worker,
and each engine's live demo link, through the built gallery
(`apps/gallery/e2e/python-records.spec.ts`, with `SIMENGR_RECORDS_DIR`), and `replay.py`
replays them all. Until the kernel's exact maths (phase 4, step 1) lands, Chromium and Node may
differ in the last bit of `Math.exp` and its kin, so CI passes `--lenient` for the engines
where they do; step 1 removes it.
