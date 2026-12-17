import json
import math
import unittest

from simengr.numbers import decode_number, encode_number, same_double

from .seeds import derive_seed


class NumbersTest(unittest.TestCase):
    def test_special_values_travel_as_strings(self) -> None:
        for x, wire in [(-0.0, "-0"), (math.inf, "Infinity"), (-math.inf, "-Infinity")]:
            self.assertEqual(encode_number(x), wire)
            self.assertTrue(same_double(decode_number(wire), x))
        self.assertEqual(encode_number(math.nan), "NaN")
        self.assertTrue(math.isnan(decode_number("NaN")))
        self.assertEqual(encode_number(0.0), 0.0)
        self.assertTrue(same_double(decode_number(0), 0.0))

    def test_other_numbers_read_back_exactly(self) -> None:
        # JavaScript prints a double in the shortest form that reads back to it; so does repr.
        for x in [0.1, 1 / 3, 5e-324, 1.7976931348623157e308, -2.5e-8, 373.15, 2**53 + 2]:
            self.assertTrue(same_double(decode_number(json.loads(json.dumps(x))), x))

    def test_refuses_what_is_not_a_wire_number(self) -> None:
        for v in ["nan", "0", None, True, [1], math.inf]:
            with self.assertRaises(ValueError):
                decode_number(v)

    def test_same_double_is_bit_for_bit(self) -> None:
        self.assertFalse(same_double(0.0, -0.0))
        self.assertTrue(same_double(math.nan, -math.nan))
        self.assertFalse(same_double(math.nan, 1.0))
        self.assertFalse(same_double(1.0, math.nextafter(1.0, 2.0)))

    def test_seeds_derive_as_in_the_verify_package(self) -> None:
        # Values from deriveSeed in @simengr/verify/seeds.
        self.assertEqual(derive_seed(12345, "python: heat-grid", 3), 3182238353)
        self.assertEqual(derive_seed(0, "a b\u2014c", 7), 3124418639)


if __name__ == "__main__":
    unittest.main()
