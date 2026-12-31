"""Run with: python3 scripts/mesh/enc_depths_test.py"""
import importlib.util
from pathlib import Path
import unittest

from shapely.geometry import LineString, Point, box, mapping

spec = importlib.util.spec_from_file_location("enc_depths", Path(__file__).with_name("enc-depths.py"))
enc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(enc)

STEP = enc.enc.STEP
WEST, SOUTH = round(-123 / STEP), round(48 / STEP)
BOUNDS = (-123.0, 48.0, -122.99, 48.01)


def feature(geometry, **properties):
    return {"geometry": mapping(geometry), "properties": properties}


def cells(x, y, size):
    """The square covering `size` cells from (x, y), counted from the corner."""
    west, south = (WEST + x - 0.5) * STEP, (SOUTH + y - 0.5) * STEP
    return box(west, south, west + size * STEP, south + size * STEP)


def chart(area, least, most, **layers):
    return {"M_COVR": [feature(area, CATCOV=1)], "DEPARE": [feature(area, DRVAL1=least, DRVAL2=most)], **layers}


class EncDepths(unittest.TestCase):
    def found(self, *charts):
        table, rows, dangers, _ = enc.depths(charts, bounds=BOUNDS)
        water = {(first - WEST, last - WEST, y - SOUTH): table[band]
                 for y, runs in rows.items() for first, last, band in runs}
        return water, [(x - WEST, y - SOUTH, feet) for x, y, feet in dangers]

    def test_recovers_whole_feet(self):
        self.assertEqual([enc.feet(m) for m in (0, 0.9, 1.8, 3.6, 5.4, 9.1, 18.2)], [0, 3, 6, 12, 18, 30, 60])
        self.assertEqual(enc.feet(2.0), 6.6)

    def test_gives_the_least_and_most_depth(self):
        self.assertEqual(self.found((12000, chart(cells(2, 3, 2), 1.8, 3.6)))[0], {(2, 3, 3): (6, 12), (2, 3, 4): (6, 12)})
        self.assertEqual(self.found((12000, chart(cells(2, 3, 1), -2.7, 0)))[0], {(2, 2, 3): (0, 0)})
        self.assertEqual(self.found((12000, chart(cells(2, 3, 1), 9.1, 18.2)))[0], {(2, 2, 3): (17, None)})

    def test_the_largest_scale_chart_wins(self):
        coarse, fine = (45000, chart(cells(2, 3, 1), 0, 1.8)), (12000, chart(cells(2, 3, 1), 1.8, 3.6))
        self.assertEqual(self.found(fine, coarse)[0], {(2, 2, 3): (6, 12)})

    def test_a_dredged_channel_has_no_most_depth(self):
        cut = [feature(cells(2, 3, 1), DRVAL1=3.6)]
        self.assertEqual(self.found((12000, chart(cells(2, 3, 1), 0, 1.8, DRGARE=cut)))[0], {(2, 2, 3): (12, None)})

    def test_lists_dangers_a_keel_could_reach(self):
        middle = Point((WEST + 10) * STEP, (SOUTH + 12) * STEP)
        for values, dangers in [({}, [(10, 12, 0)]), ({"VALSOU": 1.8}, [(10, 12, 6)]), ({"VALSOU": 9.1}, [])]:
            with self.subTest(values=values):
                self.assertEqual(self.found((12000, chart(cells(0, 0, 30), 18.2, 36.5, UWTROC=[feature(middle, **values)])))[1], dangers)

    def test_lists_structures_and_areas_closed_to_entry(self):
        pier = LineString([((WEST + 5) * STEP, (SOUTH + 6) * STEP), ((WEST + 7) * STEP, (SOUTH + 6) * STEP)])
        layers = {"SLCONS": [feature(pier)], "BRIDGE": [feature(cells(20, 20, 2))], "RESARE": [
            feature(cells(1, 2, 1), RESTRN=["7"]), feature(cells(9, 9, 1), RESTRN=["1"])]}
        *_, closed = enc.depths([(12000, chart(cells(0, 0, 30), 18.2, 36.5, **layers))], bounds=BOUNDS)
        self.assertEqual({y - SOUTH: [(a - WEST, b - WEST) for a, b, _ in runs] for y, runs in closed.items()},
                         {2: [(1, 1)], 6: [(5, 7)]})

    def test_refuses_more_bands_than_a_byte_holds(self):
        bands = enc.Bands()
        self.assertEqual([bands.code((0, most)) for most in range(1, 256)][-1], 255)
        self.assertEqual(bands.code((0, 1)), 1)
        with self.assertRaises(ValueError):
            bands.code((0, 256))

    def test_packs_runs_one_after_another(self):
        self.assertEqual(enc.packed({4: [[10, 12, 1], [13, 13, 0], [20, 21, 1]]}), {4: [10, 0, 3, 1, 0, 1, 0, 6, 2, 1]})


if __name__ == "__main__":
    unittest.main()
