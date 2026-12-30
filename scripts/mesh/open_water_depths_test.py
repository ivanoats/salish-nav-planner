"""Run with: python3 scripts/mesh/open_water_depths_test.py"""
import importlib.util
from pathlib import Path
import tempfile
import unittest

import numpy as np
import rasterio
from rasterio.transform import from_origin

spec = importlib.util.spec_from_file_location("open_water_depths", Path(__file__).with_name("open-water-depths.py"))
water = importlib.util.module_from_spec(spec)
spec.loader.exec_module(water)

BOUNDS = (-123.01, 48.0, -123.0, 48.01)


def box(west, south, east, north, **properties):
    ring = [[west, south], [east, south], [east, north], [west, north], [west, south]]
    return {"properties": properties, "geometry": {"type": "Polygon", "coordinates": [ring]}}


def point(lon, lat, **properties):
    return {"properties": properties, "geometry": {"type": "Point", "coordinates": [lon, lat]}}


class OpenWaterDepths(unittest.TestCase):
    def state(self, **layers):
        deep = box(-123.02, 47.99, -122.99, 48.02, DRVAL1=18.2)
        chart = {"M_COVR": [box(-123.02, 47.99, -122.99, 48.02, CATCOV=1)], "DEPARE": [deep]}
        for name, features in layers.items():
            chart[name] = chart.get(name, []) + features
        west, north, state = water.us_cells([(12000, chart)], bounds=BOUNDS)
        return lambda lon, lat: state[north - round(lat / water.STEP), round(lon / water.STEP) - west]

    def test_deep_water_is_open_and_shallow_water_is_closed(self):
        at = self.state(DEPARE=[box(-123.0055, 48.0, -123.0, 48.01, DRVAL1=5.4)])
        self.assertEqual(at(-123.009, 48.005), water.OPEN)
        self.assertEqual(at(-123.003, 48.005), water.CLOSED)

    def test_rocks_and_structures_close_deep_water(self):
        at = self.state(UWTROC=[point(-123.008, 48.005, WATLEV="4")], MORFAC=[point(-123.004, 48.005)],
                        OBSTRN=[point(-123.002, 48.005, VALSOU=30.0)])
        self.assertEqual(at(-123.008, 48.005), water.CLOSED)
        self.assertEqual(at(-123.004, 48.005), water.CLOSED)
        self.assertEqual(at(-123.002, 48.005), water.OPEN)

    def test_closes_only_areas_to_stay_out_of(self):
        def closed(**properties):
            return water.is_closed_area({"properties": properties})
        self.assertTrue(closed(RESTRN=["7"]))
        self.assertTrue(closed(RESTRN=["14"]))
        self.assertTrue(closed(RESTRN=["8"], INFORM="33 CFR 334.1200"))
        self.assertFalse(closed(RESTRN=["8"], INFORM="33 CFR 165.1301"))
        self.assertFalse(closed(RESTRN=["1", "4", "24"], INFORM="33 CFR 334.1210"))

    def test_lists_runs_of_cells(self):
        self.assertEqual(water.runs(10, 5, np.array([[1, 1, 0, 1], [0, 0, 0, 0]], bool)), {5: [[10, 11], [13, 13]]})

    def test_leaves_out_canadian_cells_without_data(self):
        with tempfile.TemporaryDirectory() as directory:
            grid = np.array([[-30, -30, -9999, -5, -20]], "float32")
            with rasterio.open(Path(directory) / "a.tif", "w", driver="GTiff", dtype="float32", count=1,
                               crs="EPSG:4326", width=5, height=1, nodata=-9999,
                               transform=from_origin(-123.1005, 49.1005, 0.001, 0.001)) as out:
                out.write(grid, 1)
            self.assertEqual(water.canadian_runs(Path(directory), "up"),
                             {49100: [[-123100, -123099], [-123096, -123096]]})


if __name__ == "__main__":
    unittest.main()
