"""List the water that charts show as deep and clear, for the open water links.

Writes two files that `add-open-water.ts` reads. NOAA's charts give
us-open-water.json, which is committed. CHS NONNA-100 grids give
open-water.json beside the grids, in a directory Git ignores. Neither is for
navigation.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import importlib.util
import json
from pathlib import Path

import numpy as np
import rasterio
from rasterio.features import rasterize
from rasterio.transform import from_origin

HERE = Path(__file__).resolve().parent


def load(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), HERE / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


enc, nonna = load("enc-shoals"), load("nonna-shoals")

US_OUT = HERE / "us-open-water.json"
CANADA_OUT = nonna.OUT.with_name("open-water.json")
STEP = nonna.STEP  # Degrees. Cells are centred on multiples, as in NONNA-100.
FINE = enc.STEP / enc.SPLIT
PER_CELL = round(STEP / FINE)
US_MIN_DEPTH = 9.1  # Metres. The 30 ft contour, which clears any yacht's keel at any tide.
# NONNA has no rocks, wrecks or marine farms, so keep further off the bottom.
CANADA_MIN_DEPTH = 20
UNKNOWN, OPEN, CLOSED = 0, 1, 2

# Things to keep clear of, whatever the water below them.
STRUCTURES = ("BRIDGE", "CBLOHD", "DAMCON", "FLODOC", "FSHFAC", "GATCON", "HULKES", "LOGPON",
              "MARCUL", "MORFAC", "OBSTRN", "OFSPLF", "PILPNT", "PIPOHD", "PONTON", "SLCONS")


def values(feature, name):
    found = feature["properties"].get(name)
    if found is None:
        return set()
    return set(found) if isinstance(found, list) else {str(found)}


def is_closed_area(area):
    """Whether a restricted area is one to stay out of.

    Entry is prohibited (7), or the area is to be avoided (14). Restricted entry
    (8) counts only in military areas, security zones and wildlife refuges,
    because NOAA also gives it to the vessel traffic rules that cover the whole
    of Puget Sound. Other military areas only forbid anchoring and dragging.
    """
    restrictions, categories = values(area, "RESTRN"), values(area, "CATREA")
    return bool(restrictions & {"7", "14"} or ("8" in restrictions and (
        categories & {"1", "9", "23"} or "CFR 334." in (area["properties"].get("INFORM") or ""))))


def obstacles(layers, min_depth):
    """Yield the geometry of everything on one chart that a link must not cross."""
    for layer in ("UWTROC", "WRECKS"):
        for item in layers.get(layer, []):
            if enc.is_danger(layer, item["properties"], min_depth):
                yield item["geometry"]
    for layer in STRUCTURES:
        for item in layers.get(layer, []):
            depth = item["properties"].get("VALSOU")
            if layer != "OBSTRN" or depth is None or depth < min_depth:
                yield item["geometry"]
    # The depth areas already leave out land that is drawn as an area.
    for item in layers.get("LNDARE", []):
        if item["geometry"] and not item["geometry"]["type"].endswith("Polygon"):
            yield item["geometry"]
    for item in layers.get("RESARE", []):
        if is_closed_area(item):
            yield item["geometry"]


def us_cells(charts, min_depth=US_MIN_DEPTH, bounds=(enc.WEST, enc.SOUTH, enc.EAST, enc.NORTH)):
    """Return the grid's first x and last y, and the state of each cell from there."""
    west, south, east, north = (round(v / STEP) for v in bounds)
    cols, rows = east - west + 1, north - south + 1
    fine = np.zeros((rows * PER_CELL, cols * PER_CELL), "uint8")
    corner = (west - 0.5) * STEP, (north + 0.5) * STEP
    closed = []
    for _, layers in sorted(charts, key=lambda chart: -chart[0]):
        enc.paint(fine, layers, *corner, min_depth)
        closed.extend((geometry, 1) for geometry in obstacles(layers, min_depth) if geometry)
    blocks = fine.reshape(rows, PER_CELL, cols, PER_CELL)
    deep = (blocks == enc.DEEP).all(axis=(1, 3))
    known = (blocks != enc.UNKNOWN).any(axis=(1, 3))
    state = np.where(deep, OPEN, np.where(known, CLOSED, UNKNOWN)).astype("uint8")
    if closed:
        blocked = rasterize(closed, out_shape=state.shape, transform=from_origin(*corner, STEP, STEP),
                            all_touched=True)
        state[blocked == 1] = CLOSED
    return west, north, state


def runs(west, north, mask):
    """Runs of marked cells, [first x, last x], by y."""
    by_row = {}
    for row, line in enumerate(mask):
        edges = np.flatnonzero(np.diff(np.concatenate(([0], line.astype("int8"), [0]))))
        if len(edges):
            by_row[north - row] = [[west + int(a), west + int(b) - 1] for a, b in edges.reshape(-1, 2)]
    return by_row


def canadian_runs(directory, positive, min_depth=CANADA_MIN_DEPTH):
    """Runs of cells with at least this depth. A cell without data is left out."""
    by_row = {}
    for west, north, depth in nonna.depths(directory, positive):
        # NaN compares false.
        for y, found in runs(west, north, depth >= min_depth).items():
            by_row.setdefault(y, []).extend(found)
    return {y: sorted(found) for y, found in by_row.items()}


def write(path, content):
    path.write_text(json.dumps({"step": STEP, **content}, separators=(",", ":")) + "\n")
    print("written to", path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--enc", type=Path, metavar="DIR", help="directory of unpacked NOAA ENC cells")
    parser.add_argument("--nonna", type=Path, metavar="DIR", help="directory of NONNA-100 tiles")
    parser.add_argument("--positive", choices=("down", "up"), help="as for nonna-shoals.py")
    args = parser.parse_args()
    if args.nonna and not args.positive:
        parser.error("--nonna needs --positive")
    if args.enc:
        paths = sorted(args.enc.rglob("*.000"))
        with ThreadPoolExecutor() as pool:
            west, north, state = us_cells(pool.map(enc.read_cell, paths))
        write(US_OUT, {"minDepthMetres": US_MIN_DEPTH, "charts": len(paths),
                       "open": runs(west, north, state == OPEN), "closed": runs(west, north, state == CLOSED)})
    if args.nonna:
        write(CANADA_OUT, {"minDepthMetres": CANADA_MIN_DEPTH,
                           "open": canadian_runs(args.nonna, args.positive)})
