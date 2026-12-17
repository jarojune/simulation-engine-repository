import base64
import json
import unittest
import zlib

from simengr.records import check_record, compare_obs, link_payload, read_record

RECORD = {
    "format": "simengr-run/1",
    "engine": "heat-grid",
    "version": "0.1.2",
    "contract": "2",
    "seed": 1,
    "params": {"scene": 1},
    "every": 10,
    "steps": 20,
    "events": [{"step": 5, "type": "action", "name": "equalize", "args": []}],
    "checkpoints": [
        {"step": 0, "obs": {"T": 1.5}},
        {"step": 10, "obs": {"T": "-0"}},
        {"step": 20, "obs": {"T": "NaN"}},
    ],
}


def link(record: dict) -> str:
    """As the gallery writes it: raw DEFLATE, base64url without padding."""
    deflate = zlib.compressobj(9, zlib.DEFLATED, -15)
    raw = deflate.compress(json.dumps(record).encode()) + deflate.flush()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


class RecordsTest(unittest.TestCase):
    def test_reads_json_a_link_and_the_payload_alone(self) -> None:
        payload = link(RECORD)
        for text in [
            json.dumps(RECORD),
            f"https://example.org/heat-grid/#run={payload}",
            f"#run={payload}",
            payload,
        ]:
            self.assertEqual(read_record(text), RECORD)

    def test_link_payload(self) -> None:
        self.assertEqual(link_payload("https://x/y/#run=abc"), "abc")
        self.assertEqual(link_payload("https://x/y/#other=1&run=abc"), "abc")
        self.assertIsNone(link_payload("https://x/y/"))

    def test_refuses_what_is_not_a_record(self) -> None:
        for text in ["#run=!!", "hello", json.dumps({**RECORD, "format": "other"})]:
            with self.assertRaises(ValueError):
                read_record(text)
        events = [{"step": 9, "type": "reset", "seed": 1}, {"step": 3, "type": "reset", "seed": 1}]
        self.assertIn("events are not in order of step", check_record({**RECORD, "events": events}))
        late = [{"step": 30, "obs": {}}]
        self.assertTrue(check_record({**RECORD, "checkpoints": late}))

    def test_compares_as_doubles(self) -> None:
        self.assertIsNone(compare_obs(0, {"a": 1.5, "b": "NaN"}, {"a": 1.5, "b": "NaN"}))
        d = compare_obs(4, {"a": 0}, {"a": "-0"})
        self.assertIsNotNone(d)
        assert d is not None
        self.assertEqual((d.step, d.key), (4, "a"))
        d = compare_obs(4, {"a": 1}, {"a": 1, "b": 2})
        assert d is not None
        self.assertEqual(d.key, "b")


if __name__ == "__main__":
    unittest.main()
