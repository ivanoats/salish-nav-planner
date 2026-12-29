"""Run with: python3 scripts/mesh/enc_shoals_test.py"""
import importlib.util
from pathlib import Path
import unittest

from shapely.geometry import Point, box, mapping

spec = importlib.util.spec_from_file_location("enc_shoals", Path(__file__).with_name("enc-shoals.py"))
enc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(enc)

BOUNDS = (-123.0, 48.0, -122.99, 48.01)


def feature(geometry, **properties):
    return {"geometry": mapping(geometry), "properties": properties}


def cell(x, y, size=1):
    """The square covering `size` cells from (x, y), counted from the corner."""
    west, south = -123.0 + (x - 0.5) * enc.STEP, 48.0 + (y - 0.5) * enc.STEP
    return box(west, south, west + size * enc.STEP, south + size * enc.STEP)


def chart(area, depth, **layers):
    return {"M_COVR": [feature(area, CATCOV=1)], "DEPARE": [feature(area, DRVAL1=depth)], **layers}


class EncShoals(unittest.TestCase):
    def found(self, *charts):
        return [(x + round(123 / enc.STEP), y - round(48 / enc.STEP)) for x, y in enc.shoals(charts, bounds=BOUNDS)]

    def test_lists_water_under_the_contour(self):
        self.assertEqual(self.found((12000, chart(cell(2, 3), 0))), [(2, 3)])
        self.assertEqual(self.found((12000, chart(cell(2, 3), -3.2))), [(2, 3)])
        self.assertEqual(self.found((12000, chart(cell(2, 3), 1.8))), [])

    def test_the_largest_scale_chart_wins(self):
        coarse, fine = (45000, chart(cell(2, 3, 3), 0)), (12000, chart(cell(2, 3, 2), 5.4))
        expected = [(2, 5), (3, 5), (4, 3), (4, 4), (4, 5)]
        self.assertEqual(self.found(coarse, fine), expected)
        self.assertEqual(self.found(fine, coarse), expected)

    def test_a_dredged_channel_overrides_the_flat_it_crosses(self):
        self.assertEqual(self.found((12000, chart(cell(2, 3), 0, DRGARE=[feature(cell(2, 3), DRVAL1=3.6)]))), [])

    def test_an_area_without_a_depth_is_unknown(self):
        self.assertEqual(self.found((12000, chart(cell(2, 3), None))), [])

    def test_marks_rocks_and_wrecks_in_deep_water(self):
        middle = Point(-122.996, 48.004)
        for layer, values, marked in [
            ("UWTROC", {}, True), ("UWTROC", {"VALSOU": 0.5}, True), ("UWTROC", {"VALSOU": 9}, False),
            ("WRECKS", {"CATWRK": 2}, True), ("WRECKS", {"CATWRK": 1}, False),
            ("OBSTRN", {"CATOBS": 6}, True), ("OBSTRN", {"CATOBS": 7}, False),
        ]:
            with self.subTest(layer=layer, values=values):
                deep = chart(cell(0, 0, 40), 18.2, **{layer: [feature(middle, **values)]})
                around = [(x, y) for x in range(18, 23) for y in range(18, 23)]
                self.assertEqual(self.found((12000, deep)), around if marked else [])


if __name__ == "__main__":
    unittest.main()
