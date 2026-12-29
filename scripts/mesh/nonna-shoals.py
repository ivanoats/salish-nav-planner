"""List the CHS NONNA-100 cells that are too shallow, for the mesh build.

Writes shoals.json beside the grids, in a directory Git ignores. The build
uses it to route around shoals. NONNA is not for navigation.
"""
import argparse
import importlib.util
import json
from pathlib import Path

import numpy as np
import rasterio

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("nonna_review", HERE / "nonna-review.py")
review = importlib.util.module_from_spec(spec)
spec.loader.exec_module(review)

OUT = HERE.parents[1] / "data/nonna-canada-bc/shoals.json"
STEP = 0.001  # Degrees. NONNA-100 cells south of 68 N, centred on multiples.


def shoals(directory, positive, min_depth=review.MIN_DEPTH):
    """Return sorted (x, y) of shallow cells, counted in steps from 0,0."""
    if positive not in ("down", "up"):
        raise ValueError("Expected positive down or up")
    found = set()
    for tile in review.read_tiles(directory):
        x0, y0 = (tile.west + STEP / 2) / STEP, (tile.north - STEP / 2) / STEP
        if abs(tile.dx - STEP) > 1e-9 or abs(tile.dy - STEP) > 1e-9 or abs(x0 - round(x0)) + abs(y0 - round(y0)) > 0.02:
            raise ValueError(f"Expected NONNA-100 cells centred on multiples of {STEP}: {tile.path}")
        with rasterio.open(tile.path) as src:
            depth = src.read(1, masked=True).astype(float).filled(np.nan)
        if positive == "up":
            depth = -depth
        # NaN compares false: no data is unknown, not shallow.
        row, col = np.nonzero(depth < min_depth)
        found.update(zip((round(x0) + col).tolist(), (round(y0) - row).tolist()))
    return sorted(found)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tile_dir", type=Path, metavar="TILE_DIR")
    parser.add_argument("--positive", choices=("down", "up"), required=True,
                        help="direction of positive values in the tiles, as for nonna-review.py")
    parser.add_argument("--min-depth", type=float, default=review.MIN_DEPTH, help="metres at chart datum")
    args = parser.parse_args()
    cells = shoals(args.tile_dir, args.positive, args.min_depth)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"minDepthMetres": args.min_depth, "step": STEP, "cells": cells}) + "\n")
    print(len(cells), "shallow cells written to", OUT)
