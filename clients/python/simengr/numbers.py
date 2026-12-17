"""Numbers on the wire and in run records (docs/protocol.md, "Numbers").

JSON has no -0, NaN or infinities, so the server and run records write those numbers as the
strings "-0", "NaN", "Infinity" and "-Infinity". Every other number is a JSON number in the
shortest form that reads back to the same double, which Python's ``json`` reads exactly.
"""

from __future__ import annotations

import math
import struct
from typing import Any, Mapping, Union

#: A number as the protocol and run records write it.
WireNumber = Union[int, float, str]

_SPECIAL = {
    "-0": -0.0,
    "NaN": math.nan,
    "Infinity": math.inf,
    "-Infinity": -math.inf,
}


def decode_number(value: Any) -> float:
    """A double from a wire number. Raises ``ValueError`` on anything else."""
    if isinstance(value, bool):
        raise ValueError(f"Not a wire number: {value!r}")
    if isinstance(value, (int, float)):
        x = float(value)
        if math.isfinite(x):
            return x
    elif isinstance(value, str) and value in _SPECIAL:
        return _SPECIAL[value]
    raise ValueError(f"Not a wire number: {value!r}")


def encode_number(x: float) -> WireNumber:
    """A double as the wire writes it: the four special values as strings."""
    if math.isnan(x):
        return "NaN"
    if x == math.inf:
        return "Infinity"
    if x == -math.inf:
        return "-Infinity"
    if x == 0 and math.copysign(1.0, x) < 0:
        return "-0"
    return x


def decode_values(values: Mapping[str, Any]) -> dict[str, float]:
    """Values by key, each decoded with ``decode_number``."""
    return {k: decode_number(v) for k, v in values.items()}


def encode_values(values: Mapping[str, float]) -> dict[str, WireNumber]:
    """Values by key, each encoded with ``encode_number``."""
    return {k: encode_number(v) for k, v in values.items()}


def same_double(a: float, b: float) -> bool:
    """Whether two doubles are the same, bit for bit: -0 differs from 0, and NaN matches NaN."""
    if math.isnan(a) or math.isnan(b):
        return math.isnan(a) and math.isnan(b)
    return struct.pack("<d", a) == struct.pack("<d", b)
