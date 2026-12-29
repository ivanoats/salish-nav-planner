"""Run with: python3 scripts/mesh/nonna_shoals_test.py"""
import importlib.util
from pathlib import Path
import tempfile
import unittest

import numpy as np
import rasterio
from rasterio.transform import from_origin

spec = importlib.util.spec_from_file_location("nonna_shoals", Path(__file__).with_name("nonna-shoals.py"))
nonna = importlib.util.module_from_spec(spec)
spec.loader.exec_module(nonna)

NODATA = -9999.0


class NonnaShoals(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)

    def tile(self, grid, cell=0.001, west=-123.1005, north=49.1005):
        grid = np.array(grid, "float32")
        with rasterio.open(self.dir / "a.tif", "w", driver="GTiff", dtype="float32", count=1, crs="EPSG:4326",
                           width=grid.shape[1], height=grid.shape[0], nodata=NODATA,
                           transform=from_origin(west, north, cell, cell)) as out:
            out.write(grid, 1)

    def test_lists_shallow_and_drying_cells_but_not_unknown_ones(self):
        self.tile([[-10, -1, NODATA], [-2.2, 1.5, -10]])
        self.assertEqual(nonna.shoals(self.dir, "up"), [(-123099, 49099), (-123099, 49100)])

    def test_reads_depths_that_are_positive_down(self):
        self.tile([[10, 1, NODATA]])
        self.assertEqual(nonna.shoals(self.dir, "down"), [(-123099, 49100)])

    def test_rejects_another_cell_size_or_alignment(self):
        self.tile([[10]], cell=0.0001)
        with self.assertRaises(ValueError):
            nonna.shoals(self.dir, "down")
        self.tile([[10]], west=-123.1)
        with self.assertRaises(ValueError):
            nonna.shoals(self.dir, "down")


if __name__ == "__main__":
    unittest.main()
