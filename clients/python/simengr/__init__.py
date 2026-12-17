"""
A Python client for the simengr protocol (docs/protocol.md), standard library only.

``Client`` drives ``simengr serve``; ``read_record`` and ``replay_record`` read a run record
(its JSON, or a gallery link holding one) and replay it through the protocol, comparing every
checkpoint bit for bit (docs/phase-4-plan.md, step 7).
"""

from .client import PROTOCOL_VERSION, Client, ProtocolError, ServerExited, default_command, snapshot_floats
from .numbers import decode_number, decode_values, encode_number, encode_values, same_double
from .records import Difference, ReplayResult, check_record, read_record, replay_record

__all__ = [
    "Client",
    "Difference",
    "PROTOCOL_VERSION",
    "ProtocolError",
    "ReplayResult",
    "ServerExited",
    "check_record",
    "decode_number",
    "decode_values",
    "default_command",
    "encode_number",
    "encode_values",
    "read_record",
    "replay_record",
    "same_double",
    "snapshot_floats",
]
