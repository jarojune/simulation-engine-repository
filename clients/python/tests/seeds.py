"""
Seeds in the Python tests, as ``testSeed`` from ``@simengr/verify/seeds`` gives them (P3-D7):
``n`` itself, or with ``SIMENGR_SEEDS=random`` and ``SIMENGR_SEED_BASE`` a seed derived from
the base, the test's name and ``n``, by the same hash, so one base repeats a run.
"""

from __future__ import annotations

import os
import re


def _imul(a: int, b: int) -> int:
    return (a * b) & 0xFFFFFFFF


def derive_seed(base: int, name: str, n: int) -> int:
    """FNV-1a over base, name and n, NUL-separated, then MurmurHash3's finaliser."""
    h = 0x811C9DC5
    data = f"{base}\0{name}\0{n}".encode("utf-16-le")  # JavaScript's charCodeAt: UTF-16 units
    for i in range(0, len(data), 2):
        h ^= data[i] | data[i + 1] << 8
        h = _imul(h, 0x01000193)
    h ^= h >> 16
    h = _imul(h, 0x85EBCA6B)
    h ^= h >> 13
    h = _imul(h, 0xC2B2AE35)
    h ^= h >> 16
    return h


def test_seed(n: int, name: str) -> int:
    mode = os.environ.get("SIMENGR_SEEDS", "")
    base = os.environ.get("SIMENGR_SEED_BASE", "")
    if mode in ("", "fixed"):
        if base:
            raise RuntimeError("SIMENGR_SEED_BASE is set, but SIMENGR_SEEDS is not \"random\"")
        return n
    if mode != "random":
        raise RuntimeError(f'SIMENGR_SEEDS is "{mode}": use "random", or leave it unset')
    if not re.fullmatch(r"0|[1-9][0-9]{0,9}", base) or int(base) > 0xFFFFFFFF:
        raise RuntimeError("SIMENGR_SEEDS is \"random\": set SIMENGR_SEED_BASE to 0..4294967295")
    return derive_seed(int(base), name, n)
