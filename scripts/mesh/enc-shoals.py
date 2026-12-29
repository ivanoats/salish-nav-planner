"""List the US water that NOAA charts show as too shallow, for the mesh build.

Reads every NOAA ENC cell in a directory and writes us-shoals.json. The largest
scale chart wins where charts overlap. The build uses the list to route around
shoals. It is not for navigation.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import subprocess

import numpy as np
from rasterio.features import rasterize
from rasterio.transform import from_origin
from shapely.geometry import shape

OUT = Path(__file__).resolve().parents[2] / "scripts/mesh/us-shoals.json"
STEP = 0.0002  # Degrees. Fine enough to leave a marked channel open beside its banks.
SPLIT = 2      # Samples along each side of a cell.
REACH = 2      # Cells marked each way around a danger, so lines pass about 40 m clear.
MIN_DEPTH = 1.8  # Metres. The 6 ft contour, the nearest one NOAA draws to 7 ft.
WEST, SOUTH, EAST, NORTH = -124.85, 47.0, -122.0, 49.05
UNKNOWN, DEEP, SHALLOW = 0, 1, 2


def read_cell(path):
    """Return (scale, layers) of one ENC cell with its updates applied."""
    raw = subprocess.check_output([
        "ogrinfo", "-ro", "-json", "-features", "-oo", "UPDATES=APPLY", str(path),
    ], stderr=subprocess.DEVNULL)
    layers = {layer["name"]: layer.get("features", []) for layer in json.loads(raw)["layers"]}
    return layers["DSID"][0]["properties"]["DSPM_CSCL"], layers


def is_danger(layer, values, min_depth):
    """Whether a keel could touch this rock, wreck or obstruction.

    One without a charted depth counts, unless the chart says it is a wreck
    that is not dangerous, or an obstruction other than foul ground.
    """
    depth = values.get("VALSOU")
    if depth is not None:
        return depth < min_depth
    if layer == "WRECKS":
        return values.get("CATWRK") != 1
    return layer != "OBSTRN" or values.get("CATOBS") not in (7, 8, 9, 10)


def dangers(layers, min_depth):
    """Yield (lon, lat) of each danger on one chart."""
    for layer in ("UWTROC", "WRECKS", "OBSTRN"):
        for item in layers.get(layer, []):
            if item["geometry"] and is_danger(layer, item["properties"], min_depth):
                geometry = shape(item["geometry"])
                for part in getattr(geometry, "geoms", [geometry]):
                    yield part.representative_point().coords[0]


def paint(grid, layers, west, north, min_depth):
    """Draw one chart over the coarser ones already in the grid.

    `west` and `north` are the grid's corner. An area without a depth stays
    unknown.
    """
    covered = [c for c in layers.get("M_COVR", []) if c["properties"].get("CATCOV") == 1]
    if not covered:
        return
    boxes = np.array([shape(c["geometry"]).bounds for c in covered])
    fine = STEP / SPLIT
    left, top = max(0, int((boxes[:, 0].min() - west) / fine)), max(0, int((north - boxes[:, 3].max()) / fine))
    right, bottom = int((boxes[:, 2].max() - west) / fine) + 1, int((north - boxes[:, 1].min()) / fine) + 1
    if right <= left or bottom <= top or left >= grid.shape[1] or top >= grid.shape[0]:
        return
    window = np.ascontiguousarray(grid[top:bottom, left:right])
    transform = from_origin(west + left * fine, north - top * fine, fine, fine)

    def burn(items, value):
        shapes = [(item["geometry"], value) for item in items if item["geometry"]]
        if shapes:
            rasterize(shapes, out=window, transform=transform)

    burn(covered, UNKNOWN)
    # A dredged channel is drawn over the depth area it was cut through.
    for layer in ("DEPARE", "DRGARE"):
        areas = [a for a in layers.get(layer, []) if a["geometry"]["type"].endswith("Polygon")
                 and a["properties"].get("DRVAL1") is not None]
        burn([a for a in areas if a["properties"]["DRVAL1"] >= min_depth], DEEP)
        burn([a for a in areas if a["properties"]["DRVAL1"] < min_depth], SHALLOW)
    grid[top:bottom, left:right] = window


def shoals(charts, min_depth=MIN_DEPTH, bounds=(WEST, SOUTH, EAST, NORTH)):
    """Return sorted (x, y) of cells whose water is mostly shallow, or that hold a danger."""
    west, south, east, north = (round(v / STEP) for v in bounds)
    cols, rows = east - west + 1, north - south + 1
    grid = np.zeros((rows * SPLIT, cols * SPLIT), "uint8")
    found = set()
    for _, layers in sorted(charts, key=lambda chart: -chart[0]):
        paint(grid, layers, (west - 0.5) * STEP, (north + 0.5) * STEP, min_depth)
        near = range(-REACH, REACH + 1)
        found.update((round(lon / STEP) + dx, round(lat / STEP) + dy)
                     for lon, lat in dangers(layers, min_depth) for dx in near for dy in near)
    blocks = grid.reshape(rows, SPLIT, cols, SPLIT)
    shallow = (blocks == SHALLOW).sum(axis=(1, 3))
    deep = (blocks == DEEP).sum(axis=(1, 3))
    row, col = np.nonzero(shallow > deep)
    found = {(x, y) for x, y in found if west <= x <= east and south <= y <= north}
    found.update(zip((west + col).tolist(), (north - row).tolist()))
    return sorted(found)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("enc_dir", type=Path, metavar="ENC_DIR", help="directory of unpacked NOAA ENC cells")
    args = parser.parse_args()
    paths = sorted(args.enc_dir.rglob("*.000"))
    with ThreadPoolExecutor() as pool:
        cells = shoals(pool.map(read_cell, paths))
    # One row of x per y, as [first, last] runs, keeps the file small.
    by_row = {}
    for x, y in cells:
        runs = by_row.setdefault(y, [])
        if runs and runs[-1][1] == x - 1:
            runs[-1][1] = x
        else:
            runs.append([x, x])
    OUT.write_text(json.dumps({"minDepthMetres": MIN_DEPTH, "step": STEP, "charts": len(paths),
                               "rows": by_row}, separators=(",", ":")) + "\n")
    print(len(cells), "shallow cells from", len(paths), "charts written to", OUT)
