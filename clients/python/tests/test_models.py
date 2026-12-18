"""
Structured models through the protocol (ADR 0027): ``simengr serve`` from source, also serving
the protocol's tanks fixture with ``--engine``, an engine that takes a model and has
per-element results.
"""

import unittest
from pathlib import Path
from typing import Any

from simengr import Client, ProtocolError, replay_record
from simengr.client import default_command

ROOT = Path(__file__).resolve().parents[3]
TANKS = ROOT / "packages" / "protocol" / "src" / "fixtures" / "tanks.ts"
CUSTOM: dict[str, Any] = {"tanks": [{"id": "x", "level": 4.0}, {"id": "y", "level": 8.0}]}


class ModelTest(unittest.TestCase):
    client: Client

    @classmethod
    def setUpClass(cls) -> None:
        cls.client = Client(default_command() + ["--engine", str(TANKS)])

    @classmethod
    def tearDownClass(cls) -> None:
        code = cls.client.close()
        if code != 0:
            raise AssertionError(f"simengr serve exited with code {code}")

    def test_open_with_a_model_and_read_its_results(self) -> None:
        sim = self.client
        opened = sim.open("tanks", model=CUSTOM)
        self.assertEqual(opened["model"], CUSTOM)
        self.assertEqual(sim.results(opened["run"])["levels"], [4.0, 8.0])
        three = sim.open("tanks", example="three")
        self.assertEqual(sim.results(three["run"])["levels"], [1.0, 2.0, 3.0])
        sim.close_run(opened["run"])
        sim.close_run(three["run"])

    def test_a_model_that_breaks_the_schema_is_refused(self) -> None:
        with self.assertRaises(ProtocolError) as caught:
            self.client.open("tanks", model={"tanks": []})
        self.assertEqual(caught.exception.code, "bad-request")
        self.assertIn("/tanks: fewer than 1 items", caught.exception.message)

    def test_a_record_with_a_model_replays_from_here_bit_for_bit(self) -> None:
        sim = self.client
        run = sim.open("tanks", model=CUSTOM, seed=5)["run"]
        sim.record_start(run, every=4)
        sim.step(run, 6)
        sim.set_inputs(run, {"inflow": 0.25})
        sim.step(run, 7)
        record = sim.record_stop(run)
        assert record is not None
        self.assertEqual(record["model"], CUSTOM)
        result = replay_record(sim, record)
        self.assertTrue(result.matched, result.difference)
        saved = sim.save(run)
        self.assertEqual(saved["model"], CUSTOM)
        other = sim.open("tanks")["run"]
        sim.restore(other, saved)
        self.assertEqual(sim.results(other), sim.results(run))
        sim.close_run(run)
        sim.close_run(other)


if __name__ == "__main__":
    unittest.main()
