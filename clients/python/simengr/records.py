"""Run records (format ``simengr-run/1``; docs/phase-4-plan.md, P4-D2) read and replayed in Python.

``replay_record`` replays a record through the protocol, request by request: it opens a run
with the record's engine, seed and params (or restores its saved start), makes every change the
record logs at the step where it took effect, and at every checkpoint asks the server for the
observables and compares them with the record's, as doubles, bit for bit. It does not use the
server's own ``replay`` operation: the comparison is this program's.

``read_record`` takes a record's JSON, a gallery link holding one (``…#run=…``), or the encoded
record alone.
"""

from __future__ import annotations

import base64
import json
import re
import zlib
from dataclasses import dataclass
from typing import Any, Mapping, Optional
from urllib.parse import parse_qs

from .client import Client
from .numbers import decode_number, same_double

FORMAT = "simengr-run/1"

#: The key in a gallery link's fragment: ``#run=<encoded record>``.
LINK_KEY = "run"


def link_payload(text: str) -> Optional[str]:
    """The encoded record in a link or fragment (``…#run=…``), or None if it holds none."""
    hash_at = text.find("#")
    if hash_at < 0:
        return None
    values = parse_qs(text[hash_at + 1 :], keep_blank_values=False).get(LINK_KEY)
    return values[0] if values else None


def decode_payload(payload: str) -> str:
    """
    A run record's JSON from what follows ``#run=``: raw DEFLATE (RFC 1951), in base64url
    without padding (RFC 4648, section 5), as the gallery writes it
    (apps/gallery/src/demo/run-link.ts).
    """
    if not re.fullmatch(r"[A-Za-z0-9_-]*", payload):
        raise ValueError("The link does not hold a run record")
    raw = base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4))
    return zlib.decompress(raw, -15).decode("utf-8")


def read_record(text: str) -> dict[str, Any]:
    """
    A run record from its JSON, a link holding one, or the encoded record alone. Raises
    ``ValueError`` with the problems found.
    """
    trimmed = text.strip()
    if not trimmed.startswith("{"):
        payload = link_payload(trimmed) or trimmed
        try:
            trimmed = decode_payload(payload)
        except (ValueError, zlib.error, UnicodeDecodeError) as e:
            raise ValueError("This is not a run record, a link to one, or its JSON") from e
    record = json.loads(trimmed)
    problems = check_record(record)
    if problems:
        raise ValueError("Not a valid run record: " + "; ".join(problems))
    return record


def _is_count(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and v >= 0


def check_record(record: Any) -> list[str]:
    """
    Problems that stop a replay, each as one sentence; empty if there are none. Fewer rules
    than the runtime's ``checkRunRecord``: the server checks the rest when it is given the
    record's values.
    """
    if not isinstance(record, dict):
        return ["a run record is a JSON object"]
    out = []
    if record.get("format") != FORMAT:
        out.append(f'format is {record.get("format")!r}, not "{FORMAT}"')
    for key in ("engine", "version"):
        if not isinstance(record.get(key), str) or not record.get(key):
            out.append(f"{key} is not a non-empty string")
    if not _is_count(record.get("seed")):
        out.append("seed is not a whole number")
    if not isinstance(record.get("params"), dict):
        out.append("params is not an object")
    if not _is_count(record.get("every")) or record.get("every", 0) < 1:
        out.append("every is not a positive integer")
    if not _is_count(record.get("steps")):
        out.append("steps is not a whole number")
    for key in ("events", "checkpoints"):
        items = record.get(key)
        if not isinstance(items, list) or not all(
            isinstance(x, dict) and _is_count(x.get("step")) for x in items
        ):
            out.append(f"{key} is not a list of objects, each at a step")
    if out:
        return out
    steps = [e["step"] for e in record["events"]]
    if steps != sorted(steps):
        out.append("events are not in order of step")
    marks = [c["step"] for c in record["checkpoints"]]
    if any(b <= a for a, b in zip(marks, marks[1:])):
        out.append("checkpoints are not in order of step")
    if any(s > record["steps"] for s in steps + marks):
        out.append("an event or checkpoint comes after the run's last step")
    return out


@dataclass(frozen=True)
class Difference:
    """The first observable that differs. ``key`` is None when a checkpoint is missing."""

    step: int
    key: Optional[str]
    recorded: Any
    replayed: Any

    def __str__(self) -> str:
        if self.key is None:
            return f"step {self.step}: no checkpoint on one side"
        return (
            f"step {self.step}, observable {self.key}: "
            f"recorded {self.recorded!r}, replayed {self.replayed!r}"
        )


@dataclass(frozen=True)
class ReplayResult:
    engine: str
    version: str
    steps: int
    #: Checkpoints compared, up to and including the first difference.
    compared: int
    #: The first difference, or None if every checkpoint matched bit for bit.
    difference: Optional[Difference]

    @property
    def matched(self) -> bool:
        return self.difference is None


def compare_obs(
    step: int, recorded: Mapping[str, Any], replayed: Mapping[str, Any]
) -> Optional[Difference]:
    """The first observable that is not the same double in both, in the record's key order."""
    keys = list(recorded) + [k for k in replayed if k not in recorded]
    for key in keys:
        if key not in recorded or key not in replayed:
            return Difference(step, key, recorded.get(key), replayed.get(key))
        a, b = decode_number(recorded[key]), decode_number(replayed[key])
        if not same_double(a, b):
            return Difference(step, key, recorded[key], replayed[key])
    return None


def replay_record(client: Client, record: Mapping[str, Any]) -> ReplayResult:
    """
    Replay ``record`` through ``client``'s server and compare every checkpoint, bit for bit.
    Stops at the first difference. Raises ``ValueError`` for a malformed record, and
    ``ProtocolError`` if the server refuses it (an unknown engine, another version).
    """
    problems = check_record(record)
    if problems:
        raise ValueError("Not a valid run record: " + "; ".join(problems))
    engine, version = record["engine"], record["version"]

    opened = client.open(
        engine, params=record["params"], seed=record["seed"], model=record.get("model")
    )
    run = opened["run"]
    try:
        if opened["version"] != version:
            raise ValueError(
                f"The run record is of {engine} {version}; the server has {opened['version']}"
            )
        start = record.get("start")
        if start is not None:
            client.restore(
                run,
                {
                    "engine": engine,
                    "version": version,
                    "seed": record["seed"],
                    "params": record["params"],
                    "inputs": start["inputs"],
                    "rng": start["rng"],
                    "state": start["state"],
                    **({"model": record["model"]} if "model" in record else {}),
                },
            )

        events: dict[int, list[Mapping[str, Any]]] = {}
        for e in record["events"]:
            events.setdefault(e["step"], []).append(e)
        checkpoints = {c["step"]: c["obs"] for c in record["checkpoints"]}
        # Where a checkpoint is due in any run that recorded with this `every`.
        due = set(range(0, record["steps"] + 1, record["every"])) | {record["steps"]}
        stops = sorted(set(events) | set(checkpoints) | due)

        at = 0
        compared = 0
        for step in stops:
            if step > at:
                client.step(run, step - at)
                at = step
            for e in events.get(step, ()):
                _apply(client, run, e)
            if step not in checkpoints and step not in due:
                continue
            compared += 1
            if step not in checkpoints or step not in due:
                missing = Difference(step, None, None, None)
                return ReplayResult(engine, version, record["steps"], compared, missing)
            obs = client.observe(run)["obs"]
            difference = compare_obs(step, checkpoints[step], obs)
            if difference:
                return ReplayResult(engine, version, record["steps"], compared, difference)
        return ReplayResult(engine, version, record["steps"], compared, None)
    finally:
        client.close_run(run)


def _apply(client: Client, run: str, event: Mapping[str, Any]) -> None:
    kind = event.get("type")
    if kind == "params":
        client.set_params(run, event["params"])
    elif kind == "inputs":
        client.set_inputs(run, event["inputs"])
    elif kind == "action":
        client.action(run, event["name"], event.get("args", []))
    elif kind == "reset":
        client.reset(run, event["seed"])
    else:
        raise ValueError(f"Unknown event type {kind!r} at step {event.get('step')}")


__all__ = [
    "Difference",
    "FORMAT",
    "ReplayResult",
    "check_record",
    "decode_payload",
    "link_payload",
    "read_record",
    "replay_record",
]
