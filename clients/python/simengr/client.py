"""A client for the simengr protocol, version 1 (docs/protocol.md).

``Client`` starts ``simengr serve`` as a child process and speaks newline-delimited JSON to it
over stdio: one request per line, one reply per line, matched by ``id``. It uses only the
standard library.

    with Client() as sim:
        run = sim.open("heat-grid", preset="slab", seed=1)
        frame = sim.step(run["run"], 500)
        print(frame["obs"]["Tmean"])

Replies come back as the server wrote them: -0, NaN and the infinities as the strings "-0",
"NaN", "Infinity" and "-Infinity". ``simengr.numbers.decode_values`` turns them into floats.
Requests may hold floats of any value; ``Client`` writes the special ones as those strings.
"""

from __future__ import annotations

import base64
import json
import os
import shlex
import shutil
import struct
import subprocess
from pathlib import Path
from typing import Any, Mapping, Optional, Sequence

from .numbers import encode_number

#: The protocol version this client speaks.
PROTOCOL_VERSION = 1


class ProtocolError(Exception):
    """The server refused a request. ``code`` is one of the protocol's error codes."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(f"{code}: {message}")
        self.code = code
        self.message = message


class ServerExited(Exception):
    """The server closed its output, so it will answer no more requests."""


def _repository_root() -> Optional[Path]:
    """This repository's root, if this file is in a checkout of it with its packages installed."""
    for parent in Path(__file__).resolve().parents:
        cli = parent / "packages" / "protocol" / "src" / "cli.ts"
        tsx = parent / "node_modules" / "tsx" / "dist" / "cli.mjs"
        if cli.is_file() and tsx.is_file():
            return parent
    return None


def default_command() -> list[str]:
    """
    The command that starts the server. In order:

    1. ``SIMENGR_SERVE``, a command line (split as a POSIX shell would), such as
       ``npx simengr serve``.
    2. In a checkout of this repository with its packages installed, the CLI from source,
       through tsx, as ``pnpm simengr serve`` runs it (without pnpm, which may write to stdout).
    3. ``simengr serve``, from the PATH.
    """
    env = os.environ.get("SIMENGR_SERVE")
    if env:
        return shlex.split(env)
    root = _repository_root()
    node = shutil.which("node")
    if root is not None and node is not None:
        tsx = root / "node_modules" / "tsx" / "dist" / "cli.mjs"
        cli = root / "packages" / "protocol" / "src" / "cli.ts"
        return [node, str(tsx), str(cli), "serve"]
    return ["simengr", "serve"]


def _wire(value: Any) -> Any:
    """A request's value with -0, NaN and the infinities written as the protocol's strings."""
    if isinstance(value, float):
        return encode_number(value)
    if isinstance(value, Mapping):
        return {k: _wire(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_wire(v) for v in value]
    return value


class Client:
    """
    A ``simengr serve`` process and the requests to it. Use it as a context manager, or call
    ``close``. Requests are sent one at a time and wait for their reply.
    """

    def __init__(
        self,
        command: Optional[Sequence[str]] = None,
        *,
        cwd: Optional[str] = None,
        stderr: Any = None,
    ) -> None:
        self.command = list(command) if command is not None else default_command()
        self._process = subprocess.Popen(
            self.command,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=stderr,
            cwd=cwd,
            # Bytes, not text: the protocol is UTF-8 with "\n" ending every line, whatever the
            # platform's default encoding and line ending.
        )
        self._next_id = 1

    # Plumbing

    def request(self, op: str, **fields: Any) -> Any:
        """Send one request and return its ``result``; raise ``ProtocolError`` if refused."""
        reply = self.send({"op": op, **fields})
        if not reply.get("ok"):
            error = reply.get("error") or {}
            raise ProtocolError(str(error.get("code")), str(error.get("message")))
        return reply.get("result")

    def send(self, request: Mapping[str, Any]) -> dict[str, Any]:
        """Send a request object (an ``id`` is added if it has none) and return the whole reply."""
        body = dict(request)
        if "id" not in body:
            body["id"] = self._next_id
            self._next_id += 1
        return self.send_line(json.dumps(_wire(body), allow_nan=False, separators=(",", ":")))

    def send_line(self, line: str) -> dict[str, Any]:
        """Send one line as it is, and return the reply. For tests of malformed requests."""
        stdin, stdout = self._process.stdin, self._process.stdout
        assert stdin is not None and stdout is not None
        try:
            stdin.write((line + "\n").encode("utf-8"))
            stdin.flush()
        except BrokenPipeError as e:
            raise ServerExited(self._exit_note()) from e
        reply = stdout.readline()
        if not reply:
            raise ServerExited(self._exit_note())
        return json.loads(reply.decode("utf-8"))

    def _exit_note(self) -> str:
        code = self._process.poll()
        how = "is closing" if code is None else f"exited with code {code}"
        return f"The server ({' '.join(self.command)}) {how}"

    def close(self) -> int:
        """End stdin, so the server exits, and return its exit code."""
        if self._process.stdin and not self._process.stdin.closed:
            try:
                self._process.stdin.close()
            except BrokenPipeError:
                pass
        try:
            code = self._process.wait(timeout=30)
        except subprocess.TimeoutExpired:
            self._process.kill()
            code = self._process.wait()
        if self._process.stdout:
            self._process.stdout.close()
        return code

    def __enter__(self) -> "Client":
        return self

    def __exit__(self, *_exc: Any) -> None:
        self.close()

    # The operations (docs/protocol.md, "Operations")

    def hello(self) -> dict[str, Any]:
        return self.request("hello", protocol=PROTOCOL_VERSION)

    def list(self, engine: Optional[str] = None) -> list[dict[str, Any]]:
        fields = {} if engine is None else {"engine": engine}
        return self.request("list", **fields)["engines"]

    def open(
        self,
        engine: str,
        *,
        preset: Optional[str] = None,
        params: Optional[Mapping[str, float]] = None,
        seed: Optional[int] = None,
        model: Any = None,
        example: Optional[str] = None,
    ) -> dict[str, Any]:
        """
        Open a run. ``model`` is a structured model for an engine that takes one (ADR 0027), as
        plain JSON data; ``example`` names one of the engine's example models instead. With
        neither, the preset's example model, or the engine's first.
        """
        fields: dict[str, Any] = {"engine": engine}
        if preset is not None:
            fields["preset"] = preset
        if params is not None:
            fields["params"] = dict(params)
        if seed is not None:
            fields["seed"] = seed
        if model is not None:
            fields["model"] = model
        if example is not None:
            fields["example"] = example
        return self.request("open", **fields)

    def set_params(self, run: str, params: Mapping[str, float]) -> dict[str, Any]:
        return self.request("setParams", run=run, params=dict(params))

    def set_inputs(self, run: str, inputs: Mapping[str, float]) -> dict[str, Any]:
        return self.request("setInputs", run=run, inputs=dict(inputs))

    def action(self, run: str, name: str, args: Sequence[float] = ()) -> None:
        self.request("action", run=run, name=name, args=list(args))

    def reset(self, run: str, seed: Optional[int] = None) -> dict[str, Any]:
        fields = {} if seed is None else {"seed": seed}
        return self.request("reset", run=run, **fields)

    def step(self, run: str, n: int, *, snapshot: bool = False) -> dict[str, Any]:
        return self.request("step", run=run, n=n, snapshot=snapshot)

    def advance(self, run: str, time: float, *, snapshot: bool = False) -> dict[str, Any]:
        return self.request("advance", run=run, time=time, snapshot=snapshot)

    def observe(self, run: str) -> dict[str, Any]:
        return self.request("observe", run=run)

    def snapshot(self, run: str) -> dict[str, Any]:
        return self.request("snapshot", run=run)

    def results(self, run: str) -> dict[str, list[float]]:
        """The run's per-element results (ADR 0027): a list of numbers per element kind."""
        return self.request("results", run=run)["results"]

    def save(self, run: str) -> dict[str, Any]:
        return self.request("save", run=run)["saved"]

    def restore(self, run: str, saved: Mapping[str, Any]) -> None:
        self.request("restore", run=run, saved=dict(saved))

    def record_start(self, run: str, every: Optional[int] = None) -> None:
        fields = {} if every is None else {"every": every}
        self.request("record", run=run, mode="start", **fields)

    def record_take(self, run: str) -> dict[str, Any]:
        return self.request("record", run=run, mode="take")["record"]

    def record_stop(self, run: str) -> Optional[dict[str, Any]]:
        return self.request("record", run=run, mode="stop")["record"]

    def replay(self, record: Mapping[str, Any], *, include_record: bool = False) -> dict[str, Any]:
        """The server's own replay of a record (``replay.replay_record`` replays it from here)."""
        return self.request("replay", record=dict(record), includeRecord=include_record)

    def close_run(self, run: str) -> None:
        self.request("close", run=run)


def snapshot_floats(snapshot: Mapping[str, Any]) -> list[float]:
    """A snapshot's data as floats: ``length`` float32 values, little-endian, in base64."""
    data = base64.b64decode(snapshot["data"])
    n = int(snapshot["length"])
    return list(struct.unpack(f"<{n}f", data))


__all__ = [
    "Client",
    "PROTOCOL_VERSION",
    "ProtocolError",
    "ServerExited",
    "default_command",
    "snapshot_floats",
]
