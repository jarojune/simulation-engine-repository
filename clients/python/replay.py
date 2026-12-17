#!/usr/bin/env python3
"""
Replay run records through ``simengr serve`` and compare every checkpoint, bit for bit
(docs/phase-4-plan.md, step 7). Standard library only.

    python3 clients/python/replay.py run.json
    python3 clients/python/replay.py records/              # every .json and .link file in it
    python3 clients/python/replay.py 'https://…/heat-grid/#run=…'
    python3 clients/python/replay.py records/ --lenient particle-lab,piston-lab

A record is a run record's JSON, a file holding a gallery link (``…#run=…``), or the link
itself. Each is replayed in Python, request by request: see ``simengr/records.py``.

Exit code: 0 if every record matched, 1 if one differed (unless its engine is ``--lenient``,
whose differences are only reported), 2 if a record could not be read or replayed.

The server is ``SIMENGR_SERVE`` if set (a command line, such as ``npx simengr serve``), else
the CLI from source in this repository, else ``simengr serve``; ``--server`` overrides all.
"""

from __future__ import annotations

import argparse
import json
import shlex
import sys
from pathlib import Path
from typing import Any, Iterator

sys.path.insert(0, str(Path(__file__).resolve().parent))

from simengr import Client, ProtocolError, read_record, replay_record  # noqa: E402

SUFFIXES = (".json", ".link", ".txt")


def sources(args: list[str]) -> Iterator[tuple[str, str]]:
    """(name, text) for every record named: a file, every record file in a folder, or a link."""
    for arg in args:
        if arg == "-":
            yield "stdin", sys.stdin.read()
            continue
        path = Path(arg)
        if path.is_dir():
            for f in sorted(p for p in path.iterdir() if p.suffix in SUFFIXES):
                yield str(f), f.read_text(encoding="utf-8")
        elif path.is_file():
            yield str(path), path.read_text(encoding="utf-8")
        elif "#" in arg or arg.lstrip().startswith("{"):
            yield (arg[:60] + "…") if len(arg) > 60 else arg, arg
        else:
            raise FileNotFoundError(f"No such file or folder: {arg}")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("records", nargs="+", help="record files, folders of them, links, or -")
    parser.add_argument(
        "--lenient",
        default="",
        help="comma-separated engine ids whose differences are reported, not failed",
    )
    parser.add_argument("--server", help="the command that starts simengr serve")
    parser.add_argument("--json", action="store_true", help="print one JSON line per record")
    args = parser.parse_args(argv)
    lenient = {e for e in args.lenient.split(",") if e}
    command = shlex.split(args.server) if args.server else None

    failed = reported = broken = 0
    with Client(command) as client:
        try:
            named = list(sources(args.records))
        except (OSError, UnicodeDecodeError) as e:
            print(f"Cannot read: {e}", file=sys.stderr)
            return 2
        for name, text in named:
            out: dict[str, Any] = {"source": name}
            try:
                record = read_record(text)
                result = replay_record(client, record)
            except (ValueError, ProtocolError) as e:
                broken += 1
                out.update(status="error", error=str(e))
                print(json.dumps(out) if args.json else f"ERROR    {name}: {e}")
                continue
            out.update(
                engine=result.engine,
                version=result.version,
                steps=result.steps,
                compared=result.compared,
            )
            what = f"{name}: {result.engine} {result.version}, {result.steps} steps"
            if result.matched:
                out["status"] = "matched"
                line = f"MATCHED  {what}, {result.compared} checkpoints bit for bit"
            else:
                d = result.difference
                assert d is not None
                out["difference"] = {
                    "step": d.step,
                    "key": d.key,
                    "recorded": d.recorded,
                    "replayed": d.replayed,
                }
                if result.engine in lenient:
                    reported += 1
                    out["status"] = "differs-reported"
                    line = f"REPORTED {what}, differs at {d} (lenient)"
                else:
                    failed += 1
                    out["status"] = "differs"
                    line = f"DIFFERS  {what}, differs at {d}"
            print(json.dumps(out) if args.json else line)
    if not args.json:
        total = len(named)
        matched = total - failed - reported - broken
        print(
            f"{total} records: {matched} matched, {failed} differed, "
            f"{reported} differed on lenient engines (reported only), {broken} errors"
        )
    return 2 if broken else 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
