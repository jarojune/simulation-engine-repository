# The simengr protocol, version 1

**Status: built in phase 4, step 5 (2026-12-17); structured models and `results` added in
phase 5, step 2 (2026-12-18, [ADR 0027](adr/0027-model-input-and-results.md)), within version
1; `@simengr/protocol` is unreleased until phase 4's step 8.**
This is the contract for programs in other languages (P4-D4). `simengr serve`, in
[`@simengr/protocol`](../packages/protocol/README.md), implements it; its tests drive it as a
child process. A change in meaning makes version 2; additions (a new operation, a new field in
a reply) keep version 1.

## Transport

`simengr serve` reads requests from stdin and writes replies to stdout, as UTF-8 JSON, **one
object per line** (newline-delimited JSON). It handles requests one at a time, in order, and
writes exactly one reply line per request line; blank lines are skipped. It exits with code 0
when stdin ends. Nothing else is written to stdout; problems that stop the process go to stderr.

```console
$ npx simengr serve
{"id":1,"op":"hello","protocol":1}
{"id":1,"ok":true,"result":{"protocol":1,"server":{"name":"@simengr/protocol","version":"0.1.0"},"engines":[…]}}
```

WebSocket and binary frames are not part of version 1 (phase 4 plan, section 6).

A client in Python, standard library only, is in [`clients/python`](../clients/python/README.md)
(phase 4, step 7), with `replay.py`, which replays run records through `simengr serve`.

## Requests and replies

A request is an object with an `op`, the operation, and usually an `id`: a string, a number or
null, which the reply echoes unchanged so that a client can match them. Other fields depend on
the operation.

A reply is either

```json
{ "id": 7, "ok": true, "result": { … } }
```

or

```json
{ "id": 7, "ok": false, "error": { "code": "unknown-run", "message": "No open run \"r9\"" } }
```

After a failed request the server carries on. A request refused for a bad field, or an unknown
engine, run, action or input, changes nothing.

| `code`             | When                                                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `parse-error`      | The line is not JSON. The reply's `id` is null.                                                                      |
| `bad-request`      | Not an object with an `op`, or a field is missing or of the wrong type                                               |
| `unknown-op`       | No such operation                                                                                                    |
| `unknown-engine`   | No engine with that id                                                                                               |
| `unknown-run`      | No open run with that id                                                                                             |
| `protocol-version` | `hello` asked for a protocol version this server does not speak                                                      |
| `failed`           | The engine or the driver refused: an unknown action or input, a record of another version, a restore while recording |

## Numbers

Every value is SI, as the engine's manifest declares it, or in the engine's own time unit
where the manifest names one (`timeUnit`: a Monte Carlo sweep, a hop attempt).

JSON has no −0, NaN or infinities, so the server writes those numbers as the strings `"-0"`,
`"NaN"`, `"Infinity"` and `"-Infinity"`, as a run record does. Every other number is a JSON
number in the shortest form that reads back to the same double, in JavaScript and in Python
(`json.loads`, `float(repr(x))`). A client may send the same strings wherever a request takes a
number, in `params`, `inputs`, `args` and `time`. A NaN observable means "no value" (the
manifest's `nanWhen` says when).

## Runs

`open` starts a **run**, an engine with its params, seed, state and generator, and returns its
id, such as `"r1"`. Every operation on it names the run. A server holds any number of runs at
once, each independent; `close` ends one. Runs live as long as the process.

Changes take effect before the next step, as in `@simengr/runtime`'s `EngineDriver`, which runs
behind each run. A run driven through the protocol gives the same numbers, bit for bit, as the
same calls on the driver in JavaScript.

## Operations

### `hello`

Request: `{ "op": "hello", "protocol": 1 }`. `protocol` is optional; if given and not 1, the
reply is a `protocol-version` error.

Result: `{ "protocol": 1, "server": { "name", "version" }, "engines": [{ "id", "version" }] }`.

### `list`

Request: `{ "op": "list" }`, or with `"engine": "<id>"` for one engine.

Result: `{ "engines": [ … ] }`, each with `id`, `title`, `version` (null for a contract v1
engine), `contract` (`"1"` or `"2"`), `params` (the param schema: `min`, `max`, `default`,
`integer`, `options` and so on, by key), `actions` (names), `cumulative` (observables that are
running totals) and `manifest` (the contract v2 manifest: observables, inputs, ledgers,
snapshot layout, envelope, cost, references and presets; null for v1).

### `open`

Request:

```json
{ "op": "open", "engine": "heat-grid", "preset": "slab", "params": { "nx": 48 }, "seed": 7 }
```

`preset` (optional) starts from a preset's params; `params` (optional) override them and the
defaults; values are clamped to each param's range. `seed` is a whole number from 0 to
2³² − 1, default 1.

For an engine that takes a structured model (its manifest has `modelInput`, ADR 0027),
`model` (optional) is the model as JSON, and `example` (optional) names one of the manifest's
example models instead; give one or neither. With neither, the run uses the preset's example
model, or the first example. The server checks the model against the manifest's schema; one
that fails is a `bad-request` whose message names each problem by JSON pointer. A model for an
engine that takes none is a `bad-request` too. The model is fixed for the run.

Result: `run` (the id), `engine`, `version`, `seed`, `params` (every param, as clamped),
`inputs` (null until set), `model` (the model in use, only for an engine that takes one),
`timestep` (in the time unit), `timeUnit` (`"s"` unless the engine names another), and `obs`
and `diagnostics` of the starting state.

### `setParams`, `setInputs`, `action`, `reset`

| Request                                                     | Result                                                                                                           |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `{ "op": "setParams", "run", "params": { "T": 400 } }`      | `{ "reinitialised", "params", "inputs", "timestep" }`: `reinitialised` is true if the change needed a new `init` |
| `{ "op": "setInputs", "run", "inputs": { "Thot": 400 } }`   | `{ "inputs" }`: every input in effect, clamped. From the first call on, inputs apply before every step           |
| `{ "op": "action", "run", "name": "paint", "args": [ … ] }` | `{}`. `args` is optional                                                                                         |
| `{ "op": "reset", "run", "seed": 3 }`                       | `{ "seed" }`: back to `init` with the same params, and the given seed or the run's own                           |

### `step` and `advance`

`{ "op": "step", "run", "n": 100 }` takes `n` steps. `{ "op": "advance", "run", "time": 2.5 }`
takes as many whole steps as fit in `time` (in the time unit), carrying the remainder to the
next `advance`. Either may add `"snapshot": true`.

Result, a **frame**: `steps` (taken now), `step` (taken since `open`), `obs` (observables at the
end), `measured` (interval measurements over these steps, `{}` when there are none),
`diagnostics` (each with `code`, `severity`, `message` and perhaps `key`) and, if asked,
`snapshot`, as below.

### `observe` and `snapshot`

`{ "op": "observe", "run" }` gives `{ "step", "obs", "diagnostics" }` without stepping.

`{ "op": "snapshot", "run" }` gives `{ "step", "length", "data" }`: the engine's render data,
`length` 32-bit floats, little-endian, in base64. The manifest's `snapshot` layout says what
the numbers are. A snapshot may clear buffers kept only for drawing (Particle Lab's recent wall
hits), as in the browser; it never changes the physics.

### `results`

`{ "op": "results", "run" }` gives `{ "step", "results" }`: the engine's per-element results
(ADR 0027), an array of numbers for each key the manifest's `results` declares, in SI and in
full precision. A result with `of` has one number per element of that model array, in the
model's order. An engine without results fails with `failed`.

### `save` and `restore`

`{ "op": "save", "run" }` gives `{ "saved": { "engine", "version", "seed", "params", "inputs",
"rng", "state", "model" } }`: everything needed to carry on later (P4-D3). `rng` is the
generator's state and `state` the engine's own numbers, both arrays of numbers. `model` is
there only for an engine that takes one.

`{ "op": "restore", "run", "saved": { … } }` puts a saved run into an open run of the same
engine and version; stepping on gives the same numbers, bit for bit, as the run that was saved.
The run takes on the saved run's model, checked against the schema (without one, the first
example). It fails for another engine or version, for a state whose sizes do not match the
model, and while the run is recording.

### `record`

Run records (P4-D2; format `simengr-run/1`, schema in
[`@simengr/runtime`](../packages/runtime/schema/run-record.schema.json)).

| Request                                                   | Result                                                                                      |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `{ "op": "record", "run", "mode": "start", "every": 10 }` | `{}`. Starts recording, with a checkpoint every `every` steps (default 100)                 |
| `{ "op": "record", "run", "mode": "take" }`               | `{ "record" }`: the run so far, ending with a checkpoint at the current step; it records on |
| `{ "op": "record", "run", "mode": "stop" }`               | `{ "record" }`: as `take`, then stops; null if nothing was recording                        |

A recording started on a run that has stepped or changed starts from a saved state, so it
needs an engine with `save`, as every built-in engine has.

### `replay`

`{ "op": "replay", "record": { … } }` replays a run record on the engine and version it names,
in a run of its own, and compares every checkpoint as doubles (−0 differs from 0; NaN matches
NaN). A record with a `model` (ADR 0027) replays on that model; without one, on the engine's
first example. Add `"includeRecord": true` for the replay's own record.

Result: `{ "matched", "compared", "difference" }`. `difference` is null, or the first
difference: `{ "step", "key", "recorded", "replayed" }`, with `key` null when one side has no
checkpoint at that step.

### `close`

`{ "op": "close", "run" }` gives `{}` and forgets the run.

## The other commands

`simengr` has three more commands, for use from a shell:

- `simengr list [--json]`: the engines served, one per line (id, version, title), or the
  `list` result as JSON.
- `simengr replay <record.json> [--json]`: replay a run record; exits 0 if every checkpoint
  matched, 1 at the first difference (which it prints), 2 if the record cannot be read.
- `simengr sweep <spec.json> [--jobs <n>] [--csv] [--out <file>]`: a batch sweep (P4-D6),
  with the rows split between `n` worker threads (default: one per core, at most 8). The table
  is the same, bit for bit, whatever `n`, and the same as `sweep` in `@simengr/runtime`. The
  spec is the runtime's `SweepSpec` with the engine's id; a run stops after `{ "steps": n }` or
  `{ "time": t }`, since a predicate cannot be written in JSON:

  ```json
  {
    "engine": "monte-carlo",
    "grid": { "kT": [1.5, 2.0, 2.5, 3.0, 3.5] },
    "params": { "L": 32, "start": 1 },
    "seeds": [1, 2, 3],
    "warmup": { "steps": 600 },
    "until": { "steps": 3000 },
    "observables": ["absM", "e"]
  }
  ```

  Other fields: `sampleEvery` (steps between samples, default 1), `blocks` (for the standard
  errors, default 10) and `model` (the structured model every row runs on, for an engine that
  takes one; default its first example). A file of `-` reads stdin.

## Engines

`simengr` serves the engines `@simengr/protocol` depends on (P4-D5): the six published in
phase 3, and phase 5's as each is built, `vibration-lab` and `pipe-network` so far. To serve another,
install its package where the command runs and add `--engine <package>`, or give a path to a
module, `--engine ./my-engine.js`. Every engine the module exports is served, beside the
built-in ones, and replaces one of them with the same id. The engines themselves know nothing of the protocol.
