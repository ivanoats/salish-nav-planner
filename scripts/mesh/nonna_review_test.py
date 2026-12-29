"""Run with: python3 scripts/mesh/nonna_review_test.py"""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

import numpy as np
import rasterio
from rasterio.transform import from_origin

spec = importlib.util.spec_from_file_location("nonna_review", Path(__file__).with_name("nonna-review.py"))
nonna = importlib.util.module_from_spec(spec)
spec.loader.exec_module(nonna)

WEST, NORTH = -123.1, 49.1
NODATA = -9999.0
FINE, COARSE = 0.0001, 0.001


def line(*points, id="a", kind="edge"):
    names = {"from": "x", "to": "y"} if kind == "edge" else {"name": id}
    return {"properties": {"kind": kind, "id": id, **names},
            "geometry": {"type": "LineString", "coordinates": points}}


# Along the middle of row 500 of a fine tile, from column 100 to column 900.
ACROSS = [(WEST + 0.01005, NORTH - 0.05005), (WEST + 0.09005, NORTH - 0.05005)]


class NonnaReview(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)

    def tile(self, grid, name="fine.tif", cell=FINE, west=WEST, crs="EPSG:4326", nodata=NODATA, count=1):
        with rasterio.open(self.dir / name, "w", driver="GTiff", dtype="float32", count=count, crs=crs,
                           width=grid.shape[1], height=grid.shape[0], nodata=nodata,
                           transform=from_origin(west, NORTH, cell, cell)) as out:
            for band in range(count):
                out.write(grid.astype("float32"), band + 1)

    def review(self, *lines, positive="down", **options):
        return nonna.review({"features": list(lines)}, self.dir, positive, **options)

    def deep(self, size=1000, depth=50.0):
        return np.full((size, size), depth, float)

    def test_shoal_between_deep_vertices(self):
        grid = self.deep()
        grid[500, 400] = 1.5
        grid[500, 600] = -0.5
        self.tile(grid)
        [found] = self.review(line(*ACROSS))["features"]
        self.assertEqual(found["leastDepth"], -0.5)
        self.assertAlmostEqual(found["lon"], WEST + 0.06005, delta=FINE / 2)
        self.assertAlmostEqual(found["lat"], NORTH - 0.05005, delta=FINE / 2)
        self.assertEqual(found["noDataMetres"], 0)
        # A cell is 7.3 m wide here, and 0.08 degrees of longitude is 5829 m.
        self.assertAlmostEqual(found["sampledMetres"], 5829, delta=3)
        self.assertAlmostEqual(found["shallowMetres"], 14.6, delta=4)
        self.assertAlmostEqual(found["dryingMetres"], 7.3, delta=4)

    def test_diagonal_line_finds_single_cell(self):
        grid = self.deep()
        grid[437, 437] = 1
        self.tile(grid)
        report = self.review(line((WEST + 0.01, NORTH - 0.01), (WEST + 0.09, NORTH - 0.09)))
        self.assertEqual(report["features"][0]["leastDepth"], 1)

    def test_nodata_is_unknown(self):
        for nodata in (NODATA, 1e6, float("nan")):
            for positive in ("down", "up"):
                with self.subTest(nodata=nodata, positive=positive):
                    grid = self.deep(depth=50 if positive == "down" else -50)
                    grid[:, 500:] = nodata
                    self.tile(grid, nodata=nodata)
                    report = self.review(line(*ACROSS), positive=positive)
                    [found] = report["features"]
                    self.assertAlmostEqual(found["noDataMetres"], found["sampledMetres"] / 2, delta=8)
                    self.assertEqual((found["leastDepth"], found["shallowMetres"]), (50, 0))
                    self.assertEqual(report["counts"]["noShallowButGaps"], 1)
                    self.assertEqual(report["counts"]["noShallowFullData"], 0)

    def test_only_nodata(self):
        self.tile(self.deep(depth=NODATA))
        report = self.review(line(*ACROSS))
        [found] = report["features"]
        self.assertIsNone(found["leastDepth"])
        self.assertEqual(found["noDataMetres"], found["sampledMetres"])
        self.assertEqual(report["counts"]["noShallowButGaps"], 1)

    def test_part_outside_tiles_is_unknown(self):
        self.tile(self.deep())
        end = (WEST - 0.06995, NORTH - 0.05005)  # As far outside as inside.
        [found] = self.review(line((WEST + 0.06995, NORTH - 0.05005), (WEST, NORTH - 0.05005), end))["features"]
        self.assertAlmostEqual(found["noDataMetres"], found["sampledMetres"] / 2, delta=8)

    def test_positive_up_and_down_agree(self):
        grid = self.deep()
        grid[500, 400:420] = 1
        grid[500, 600] = -2
        grid[500, 700] = NODATA
        self.tile(grid)
        down = self.review(line(*ACROSS))
        self.tile(np.where(grid == NODATA, NODATA, -grid))
        up = self.review(line(*ACROSS), positive="up")
        self.assertEqual((down.pop("positive"), up.pop("positive")), ("down", "up"))
        self.assertEqual(down, up)
        self.assertEqual(down["features"][0]["leastDepth"], -2)

    def test_finer_tile_wins_and_coarser_fills_gaps(self):
        fine = self.deep(depth=30)
        fine[:, 700:] = NODATA
        coarse = self.deep(100, depth=1)  # Overruled wherever the fine tile has data.
        coarse[:, 70:] = 20
        coarse[:, 80] = 0.5
        self.tile(fine, "z-fine.tif")
        self.tile(coarse, "a-coarse.tif", COARSE)
        [found] = self.review(line(*ACROSS))["features"]
        self.assertEqual((found["leastDepth"], found["cellMetres"]), (0.5, 111.2))
        self.assertAlmostEqual(found["shallowMetres"], 73, delta=8)
        self.assertEqual(found["noDataMetres"], 0)

        fine[500, 300] = 0.2
        self.tile(fine, "z-fine.tif")
        [found] = self.review(line(*ACROSS))["features"]
        self.assertEqual((found["leastDepth"], found["cellMetres"]), (0.2, 11.1))

    def test_equal_tiles_keep_the_shallower(self):
        self.tile(self.deep(depth=1), "a.tif")
        self.tile(self.deep(depth=9), "b.tif")
        self.assertEqual(self.review(line(*ACROSS))["features"][0]["leastDepth"], 1)

    def test_line_outside_tiles_is_only_counted(self):
        self.tile(self.deep())
        # The second line's bounding box overlaps the tile, but the line does not.
        report = self.review(line((-125, 48), (-125, 48.1)),
                             line((WEST - 0.05, NORTH - 0.02), (WEST + 0.02, NORTH + 0.05), id="b"))
        self.assertEqual(report["features"], [])
        self.assertEqual(report["counts"]["outsideTiles"], 2)
        self.assertEqual(sum(report["counts"].values()), 2)

    def test_edges_over_one_shoal_merge(self):
        grid = self.deep()
        grid[495:506, 400:405] = 1
        grid[500, 402] = 0.5
        grid[500, 800] = 2  # About 2.9 km further east.
        self.tile(grid)
        a, b = ACROSS
        north = [(a[0], a[1] + 0.0003), (b[0], b[1] + 0.0003)]
        report = self.review(line(a, b, id="b"), line(b, a, id="a"), line(*north, id="c", kind="corridor"))
        self.assertEqual([(s["leastDepth"], s["features"]) for s in report["shoals"]],
                         [(0.5, ["a", "b", "c"]), (2, ["a", "b"])])

    def test_report_ignores_feature_order(self):
        rng = np.random.default_rng(1)
        self.tile(rng.uniform(-1, 9, (1000, 1000)))
        lines = [line(*(rng.uniform(0, 0.1, (5, 2)) * (1, -1) + (WEST, NORTH)).tolist(), id=str(i)) for i in range(5)]
        self.assertEqual(json.dumps(self.review(*lines)), json.dumps(self.review(*lines[::-1])))

    def test_refuses_bad_input(self):
        with self.assertRaisesRegex(ValueError, "No .tif"):
            self.review(line(*ACROSS))
        for message, options in [("EPSG:4326", {"crs": "EPSG:4269"}), ("single-band", {"count": 2}),
                                 ("No nodata", {"nodata": None})]:
            with self.subTest(message):
                self.tile(self.deep(10), **options)
                with self.assertRaisesRegex(ValueError, message):
                    self.review(line(*ACROSS))
        self.tile(self.deep(depth=-9999), nodata=-32768)
        with self.assertRaisesRegex(ValueError, "Implausible"):
            self.review(line(*ACROSS))


if __name__ == "__main__":
    unittest.main()
