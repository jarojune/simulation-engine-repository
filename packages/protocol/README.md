# @simengr/protocol

The `simengr` command: run any `@simengr` engine from another program, in any language, over
newline-delimited JSON on stdio; replay run records; and run batch sweeps in parallel. It
serves the six published engines, and any other engine package you name. Node only.

> Unreleased: this package is built in phase 4, step 5, and is published at the phase's
> release step.

```console
$ npx simengr list
heat-grid        0.1.2  Heat Grid
…
$ npx simengr replay run.json
Matched: heat-grid 0.1.2, 9 checkpoints over 800 steps, bit for bit.
$ npx simengr sweep ising.json --jobs 8 --csv --out ising.csv
```

**Serve**, for a program in another language: start `simengr serve` and write one JSON request
per line; each reply is one line, with the request's `id`.

```python
import json, subprocess

p = subprocess.Popen(["npx", "simengr", "serve"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)

def call(**req):
    p.stdin.write(json.dumps(req) + "\n"); p.stdin.flush()
    reply = json.loads(p.stdout.readline())
    if not reply["ok"]: raise RuntimeError(reply["error"]["message"])
    return reply["result"]

run = call(id=1, op="open", engine="heat-grid", preset="slab", seed=1)["run"]
call(id=2, op="setInputs", run=run, inputs={"Thot": 400})
frame = call(id=3, op="step", run=run, n=500)
print(frame["obs"]["Tmean"])
```

The operations are `hello`, `list`, `open`, `setParams`, `setInputs`, `action`, `reset`,
`step`, `advance`, `observe`, `snapshot`, `save`, `restore`, `record`, `replay` and `close`.
The specification, with every request and reply, is
[docs/protocol.md](https://github.com/jarojune/simulation-engine-repository/blob/main/docs/protocol.md).

**Sweep**: `simengr sweep <spec.json>` takes the runtime's sweep spec with the engine's id, and
splits the rows between worker threads (`--jobs`, default one per core, at most 8). The table is
the same, bit for bit, however many workers run it.

**Other engines**: install the package and add `--engine <package>`, or `--engine ./file.js`.

**From Node**, `ProtocolServer` takes a request line and returns the reply line, for a
transport of your own:

```ts
import { ProtocolServer, builtInEngines } from '@simengr/protocol';

const server = new ProtocolServer(builtInEngines);
server.handleLine('{"id":1,"op":"open","engine":"monte-carlo"}');
```

Every run through the protocol gives the same numbers, bit for bit, as `@simengr/runtime`'s
driver with the same calls.

Part of the [Simulation Engine Repository](https://github.com/jarojune/simulation-engine-repository).

Licence: MIT.
