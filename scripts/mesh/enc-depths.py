"""List how deep NOAA charts show US water to be, for the mesh build.

Reads every NOAA ENC cell in a directory and writes us-depths.json: for each
grid cell, the least and the most depth of the charted band it lies in. A cell
that is missing is land or has no charted depth. It also lists the cells that
hold a pier, dock or other structure, or lie in an area closed to entry. The
build copies the depths onto the lines, so the planner can compare them with a
boat's draft. It is not for navigation.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import importlib.util
import json
import math
from pathlib import Path

import numpy as np
from rasterio.features import rasterize
from rasterio.transform import from_origin
from shapely.geometry import shape

HERE = Path(__file__).resolve().parent


def load(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), HERE / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


enc, open_water = load("enc-shoals"), load("open-water-depths")

OUT = HERE / "us-depths.json"
# Water at least this deep is one band: 15 ft of draft and 2 ft under the keel.
DEEP_FEET = 17
UNKNOWN = 0
METRES_PER_FOOT = 0.3048
# Boats go under bridges and cables, and obstructions are listed as dangers.
STRUCTURES = [layer for layer in open_water.STRUCTURES if layer not in ("BRIDGE", "CBLOHD", "PIPOHD", "OBSTRN")]


def feet(metres):
    """The charted feet behind an ENC depth, which NOAA rounds down to 0.1 m."""
    whole = math.ceil(round(metres / METRES_PER_FOOT, 6))
    if math.floor(whole * METRES_PER_FOOT * 10 + 1e-6) == round(metres * 10):
        return whole
    return round(metres / METRES_PER_FOOT, 1)


def band_of(layer, values):
    """(least, most) feet for a depth area. `most` is None where the chart gives none."""
    least, most = values.get("DRVAL1"), values.get("DRVAL2")
    if least is None and most is None:
        return None
    # Ground that dries counts as no depth, and so does an area without a least depth.
    low = max(0, feet(least) if least is not None else 0)
    # A dredged area names the depth that is maintained. It can be deeper.
    high = feet(most) if most is not None and layer == "DEPARE" else None
    return low, None if high is None else max(0, high)


class Bands:
    """Numbers each different band, so one byte holds it."""

    def __init__(self):
        self.codes = {}

    def code(self, band):
        if band[0] >= DEEP_FEET:
            band = DEEP_FEET, None
        code = self.codes.setdefault(band, len(self.codes) + 1)
        if code > 255:
            raise ValueError("over 255 different depth bands, which do not fit in the grid's bytes")
        return code


def paint(grid, bands, layers, west, north):
    """Draw the depths of one chart over the coarser ones already in the grid."""
    shapes = []
    # A dredged channel is drawn over the depth area it was cut through.
    for layer in ("DEPARE", "DRGARE"):
        for area in layers.get(layer, []):
            band = band_of(layer, area["properties"]) if area["geometry"]["type"].endswith("Polygon") else None
            if band is not None:
                shapes.append((area["geometry"], bands.code(band)))
    draw(grid, shapes, layers, west, north, enc.STEP / enc.SPLIT)


def closures(layers):
    """Yield the geometry of each structure and each area closed to entry."""
    for layer in STRUCTURES:
        yield from (item["geometry"] for item in layers.get(layer, []) if item["geometry"])
    yield from (area["geometry"] for area in layers.get("RESARE", []) if open_water.is_closed_area(area))


def draw(grid, shapes, layers, west, north, fine, **options):
    """Clear what one chart covers in a grid of `fine` degrees, then draw its shapes there."""
    covered = [c for c in layers.get("M_COVR", []) if c["properties"].get("CATCOV") == 1]
    if not covered:
        return
    boxes = np.array([shape(c["geometry"]).bounds for c in covered])
    left, top = max(0, int((boxes[:, 0].min() - west) / fine)), max(0, int((north - boxes[:, 3].max()) / fine))
    right, bottom = int((boxes[:, 2].max() - west) / fine) + 1, int((north - boxes[:, 1].min()) / fine) + 1
    if right <= left or bottom <= top or left >= grid.shape[1] or top >= grid.shape[0]:
        return
    window = np.ascontiguousarray(grid[top:bottom, left:right])
    transform = from_origin(west + left * fine, north - top * fine, fine, fine)
    rasterize([(c["geometry"], UNKNOWN) for c in covered], out=window, transform=transform)
    if shapes:
        rasterize(shapes, out=window, transform=transform, **options)
    grid[top:bottom, left:right] = window


def dangers(layers):
    """Yield (lon, lat, feet) of each rock, wreck or obstruction a keel could reach."""
    for layer in ("UWTROC", "WRECKS", "OBSTRN"):
        for item in layers.get(layer, []):
            values = item["properties"]
            # One without a charted depth counts as having none.
            if item["geometry"] and enc.is_danger(layer, values, DEEP_FEET * METRES_PER_FOOT):
                depth = max(0, feet(values["VALSOU"])) if values.get("VALSOU") is not None else 0
                geometry = shape(item["geometry"])
                for part in getattr(geometry, "geoms", [geometry]):
                    yield (*part.representative_point().coords[0], depth)


def depths(charts, bounds=(enc.WEST, enc.SOUTH, enc.EAST, enc.NORTH)):
    """Return the bands, the depths, the dangers and the closed cells.

    The depths are {y: [[first x, last x, band index], ...]}, the dangers
    [(x, y, feet), ...] and the closed cells {y: [[first x, last x, 0], ...]}.

    A cell takes the middle depth of its samples, so one that is half in deep
    water does not count as shallow.
    """
    west, south, east, north = (round(v / enc.STEP) for v in bounds)
    cols, rows = east - west + 1, north - south + 1
    split = enc.SPLIT
    grid = np.zeros((rows * split, cols * split), "uint8")
    shut = np.zeros((rows, cols), "uint8")
    bands = Bands()
    hazards = {}
    for _, layers in sorted(charts, key=lambda chart: -chart[0]):
        paint(grid, bands, layers, (west - 0.5) * enc.STEP, (north + 0.5) * enc.STEP)
        draw(shut, [(geometry, 1) for geometry in closures(layers)], layers,
             (west - 0.5) * enc.STEP, (north + 0.5) * enc.STEP, enc.STEP, all_touched=True)
        for lon, lat, depth in dangers(layers):
            at = round(lon / enc.STEP), round(lat / enc.STEP)
            if west <= at[0] <= east and south <= at[1] <= north:
                hazards[at] = min(depth, hazards.get(at, depth))
    table = sorted(bands.codes, key=lambda band: (band[0], math.inf if band[1] is None else band[1]))
    # Unknown water comes last, so that it sorts past the rest.
    rank = np.full(256, 255, "uint8")
    for index, band in enumerate(table):
        rank[bands.codes[band]] = index
    out, closed = {}, {}
    for row in range(rows):
        samples = np.sort(np.concatenate([
            rank[grid[row * split + i]].reshape(cols, split) for i in range(split)], axis=1), axis=1)
        known = (samples != 255).sum(axis=1)
        middle = np.where(known > 0, samples[np.arange(cols), np.minimum(known // 2, split * split - 1)], 255)
        add_runs(out, north - row, west, np.where(middle < len(table), middle.astype(int), -1))
        add_runs(closed, north - row, west, shut[row].astype(int) - 1)
    return table, out, sorted((x, y, depth) for (x, y), depth in hazards.items()), closed


def add_runs(rows, y, west, values):
    """Add the runs of equal values in one row, leaving out negative ones."""
    edges = np.flatnonzero(np.diff(values)) + 1
    starts, ends = np.concatenate([[0], edges]), np.concatenate([edges, [len(values)]])
    runs = [[int(west + a), int(west + b - 1), int(values[a])] for a, b in zip(starts, ends) if values[a] >= 0]
    if runs:
        rows[y] = runs


def packed(rows):
    """Follow each run with the next as [gap, length, value], which halves the file."""
    result = {}
    for y, runs in rows.items():
        at, flat = runs[0][0], [runs[0][0]]
        for first, last, value in runs:
            flat += [first - at, last - first + 1, value]
            at = last + 1
        result[y] = flat
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("enc_dir", type=Path, metavar="ENC_DIR", help="directory of unpacked NOAA ENC cells")
    args = parser.parse_args()
    paths = sorted(args.enc_dir.rglob("*.000"))
    with ThreadPoolExecutor() as pool:
        table, by_row, hazards, closed = depths(pool.map(enc.read_cell, paths))
    OUT.write_text(json.dumps({"deepFeet": DEEP_FEET, "step": enc.STEP, "charts": len(paths),
                               "bands": table, "dangers": hazards, "rows": packed(by_row), "closed": packed(closed)}, separators=(",", ":")) + "\n")
    print(len(table), "bands and", len(hazards), "dangers from", len(paths), "charts written to", OUT)
