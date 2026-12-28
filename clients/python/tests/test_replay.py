"""
The client against a real ``simengr serve`` (the CLI from source in this repository, or
``SIMENGR_SERVE``). Every preset of every engine is recorded through the protocol, with an
input, a param and an action changed mid-run and then a reset, and replayed in Python: every
checkpoint must match bit for bit. Both run in Node; records from the browser are checked by the CI job.
"""

import copy
import math
import unittest
from pathlib import Path
from typing import Any

from simengr import Client, ProtocolError, replay_record
from simengr.client import default_command
from simengr.numbers import decode_number, encode_number

from .seeds import test_seed

# Beam is private until its first release, so the CLI serves it only when told to.
BEAM = Path(__file__).resolve().parents[3] / "engines" / "beam" / "src" / "beam.ts"

EVERY = 25


def midpoint(spec: dict[str, Any]) -> float:
    mid = (decode_number(spec["min"]) + decode_number(spec["max"])) / 2
    return float(round(mid)) if spec.get("integer") else mid


class ReplayTest(unittest.TestCase):
    client: Client
    engines: list[dict[str, Any]]

    @classmethod
    def setUpClass(cls) -> None:
        cls.client = Client(default_command() + ["--engine", str(BEAM)])
        cls.engines = cls.client.list()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.assert_exit(cls.client.close())

    @staticmethod
    def assert_exit(code: int) -> None:
        if code != 0:
            raise AssertionError(f"simengr serve exited with code {code}")

    def record_preset(self, engine: dict[str, Any], preset: str, seed: int) -> dict[str, Any]:
        """A preset, recorded from the start, with changes mid-run and a reset."""
        sim = self.client
        run = sim.open(engine["id"], preset=preset, seed=seed)["run"]
        sim.record_start(run, every=EVERY)
        sim.step(run, 60)
        inputs = engine["manifest"].get("inputs") or []
        if inputs:
            sim.set_inputs(run, {inputs[0]["key"]: midpoint(inputs[0])})
        sim.step(run, 37)
        if engine["actions"]:
            sim.action(run, engine["actions"][0])
        param = next((p for p in engine["params"].values() if "options" not in p), None)
        if param:
            sim.set_params(run, {param["key"]: midpoint(param)})
        sim.step(run, 53)
        sim.reset(run, seed + 1)
        sim.step(run, 30)
        record = sim.record_stop(run)
        sim.close_run(run)
        assert record is not None
        return record

    def test_every_preset_of_every_engine_replays_bit_for_bit(self) -> None:
        self.assertEqual(len(self.engines), 10)  # phase 3's six, phase 5's three, and Beam
        for engine in self.engines:
            for i, preset in enumerate(engine["manifest"]["presets"]):
                seed = test_seed(i + 1, f"python replay: {engine['id']}")
                with self.subTest(engine=engine["id"], preset=preset["id"], seed=seed):
                    record = self.record_preset(engine, preset["id"], seed)
                    self.assertEqual(record["steps"], 180)
                    result = replay_record(self.client, record)
                    self.assertIsNone(result.difference)
                    self.assertEqual(result.compared, len(record["checkpoints"]))
                    # Every 25 steps from 0 to 175, and the last step, 180.
                    self.assertEqual(result.compared, 180 // EVERY + 2)

    def test_a_record_that_starts_from_a_saved_state(self) -> None:
        sim = self.client
        seed = test_seed(11, "python replay: saved start")
        run = sim.open("quanta-exchange", preset="two-solids", seed=seed)["run"]
        sim.step(run, 40)
        sim.record_start(run, every=10)
        sim.step(run, 35)
        record = sim.record_stop(run)
        assert record is not None
        self.assertIn("start", record)
        self.assertTrue(replay_record(sim, record).matched)

    def test_reports_the_first_difference(self) -> None:
        sim = self.client
        seed = test_seed(12, "python replay: difference")
        run = sim.open("heat-grid", preset="slab", seed=seed)["run"]
        sim.record_start(run, every=10)
        sim.step(run, 40)
        record = sim.record_stop(run)
        assert record is not None
        changed = copy.deepcopy(record)
        obs = changed["checkpoints"][2]["obs"]
        key = next(iter(obs))
        obs[key] = encode_number(math.nextafter(decode_number(obs[key]), math.inf))
        result = replay_record(sim, changed)
        self.assertFalse(result.matched)
        assert result.difference is not None
        self.assertEqual((result.difference.step, result.difference.key), (20, key))
        self.assertEqual(result.compared, 3)
        self.assertEqual(result.difference.replayed, record["checkpoints"][2]["obs"][key])
        # The server's own replay agrees.
        theirs = sim.replay(changed)
        self.assertEqual(theirs["difference"]["step"], 20)
        self.assertEqual(theirs["difference"]["key"], key)

    def test_a_record_of_another_version_is_refused(self) -> None:
        sim = self.client
        run = sim.open("heat-grid", seed=1)["run"]
        sim.record_start(run, every=5)
        sim.step(run, 5)
        record = sim.record_stop(run)
        assert record is not None
        with self.assertRaises(ValueError):
            replay_record(sim, {**record, "version": "0.0.0-other"})
        with self.assertRaises(ProtocolError) as refused:
            replay_record(sim, {**record, "engine": "warp-drive"})
        self.assertEqual(refused.exception.code, "unknown-engine")

    def test_errors_and_special_numbers_on_the_wire(self) -> None:
        sim = self.client
        self.assertEqual(sim.send_line("{not json")["error"]["code"], "parse-error")
        self.assertEqual(sim.hello()["protocol"], 1)
        with self.assertRaises(ProtocolError) as refused:
            sim.request("hello", protocol=2)
        self.assertEqual(refused.exception.code, "protocol-version")
        run = sim.open("heat-grid", preset="slab", seed=1)["run"]
        # A NaN time is written as "NaN" and refused by the server, not by json.dumps.
        with self.assertRaises(ProtocolError) as refused:
            sim.advance(run, math.nan)
        self.assertEqual(refused.exception.code, "bad-request")
        frame = sim.step(run, 3, snapshot=True)
        self.assertEqual(frame["steps"], 3)
        self.assertIn("snapshot", frame)


if __name__ == "__main__":
    unittest.main()
