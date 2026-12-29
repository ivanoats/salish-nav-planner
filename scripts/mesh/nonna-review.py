"""Screen every mesh line against CHS NONNA depth grids (numpy, rasterio).

NONNA is not for navigation and has gaps. A line with no finding here is
unreviewed, not safe. This tests the drawn centreline only, with no tide.
"""
import argparse
from collections import Counter
import json
from math import isfinite
from pathlib import Path

import numpy as np
import rasterio
from rasterio.enums import MaskFlags
from rasterio.windows import Window

MESH = Path(__file__).resolve().parents[2] / "public/data/salish-mesh.json"
MIN_DEPTH = 2.1336  # 5 ft draft + 2 ft margin at chart datum, as in ADR 0006.
KINDS = ("corridor", "spur", "edge")
DEGREE = np.pi / 180 * 6371008.8  # Metres per degree of latitude, mean sphere.
CLUSTER = 200  # Metres.
# No water near the mesh is this deep. Beyond it, suspect an undeclared
# nodata value such as -9999.
LIMIT = 5000
ROWS = 25  # Printed per table. --json has everything.


def width(lat):
    """Metres per degree of longitude."""
    return DEGREE * np.cos(np.radians(lat))


class Tile:
    def __init__(self, path):
        self.path = path
        with rasterio.open(path) as src:
            if src.crs != rasterio.CRS.from_epsg(4326) or src.count != 1:
                raise ValueError(f"Expected single-band EPSG:4326: {path} has {src.count} band(s), {src.crs}")
            if MaskFlags.all_valid in src.mask_flag_enums[0]:
                raise ValueError(f"No nodata value declared: {path}")
            if src.scales != (1,) or src.offsets != (0,):
                raise ValueError(f"Scaled values are not supported: {path}")
            t = src.transform
            if t.b or t.d or t.a <= 0 or t.e >= 0:
                raise ValueError(f"Expected a north-up grid: {path}")
            self.dx, self.dy = t.a, -t.e
            self.west, self.north = t.c, t.f
            self.rows, self.cols = src.shape
        self.east = self.west + self.cols * self.dx
        self.south = self.north - self.rows * self.dy
        # Rounded so that tiles of one product compare as equal.
        self.cell = round(self.dy, 9)
        self.finest = min(self.dy * DEGREE, self.dx * width(max(abs(self.south), abs(self.north))))

    def sample(self, lon, lat, sign):
        """Return which points are inside, and their depths (NaN is no data)."""
        col = np.floor((lon - self.west) / self.dx).astype(int)
        row = np.floor((self.north - lat) / self.dy).astype(int)
        inside = (col >= 0) & (col < self.cols) & (row >= 0) & (row < self.rows)
        if not inside.any():
            return inside, np.empty(0)
        col, row = col[inside], row[inside]
        left, top = col.min(), row.min()
        window = Window(left, top, col.max() - left + 1, row.max() - top + 1)
        with rasterio.open(self.path) as src:
            grid = src.read(1, window=window, masked=True).astype(float).filled(np.nan)
        depth = sign * grid[row - top, col - left]
        if (np.abs(depth) > LIMIT).any():
            raise ValueError(f"Implausible depth, check the nodata value: {self.path}")
        return inside, depth


def read_tiles(directory):
    paths = sorted(p for p in Path(directory).iterdir() if p.suffix.lower() in (".tif", ".tiff"))
    if not paths:
        raise ValueError(f"No .tif files in {directory}")
    return sorted(map(Tile, paths), key=lambda tile: tile.cell)


def read_lines(mesh):
    lines = []
    for feature in mesh["features"]:
        if feature["geometry"]["type"] == "Point":
            continue
        if feature["geometry"]["type"] != "LineString" or feature["properties"]["kind"] not in KINDS:
            raise ValueError(f"Unexpected feature: {feature['properties']}")
        lines.append((feature["properties"], np.array(feature["geometry"]["coordinates"], float)[:, :2]))
    if not lines or len({props["id"] for props, _ in lines}) != len(lines):
        raise ValueError("Expected lines with unique ids")
    return lines


def ranges(starts, counts):
    """Concatenate arange(start, start + count) for each pair."""
    return np.repeat(starts - np.cumsum(counts) + counts, counts) + np.arange(counts.sum())


class Samples:
    """Depths along the distinct segments that come near a tile."""

    def __init__(self, segments, tiles, sign):
        a, b = segments[:, :2], segments[:, 2:]
        low, high = np.minimum(a, b), np.maximum(a, b)
        near = [np.flatnonzero((low[:, 0] <= t.east) & (high[:, 0] >= t.west)
                               & (low[:, 1] <= t.north) & (high[:, 1] >= t.south)) for t in tiles]
        self.length = np.hypot((b - a)[:, 0] * width((a + b)[:, 1] / 2), (b - a)[:, 1] * DEGREE)

        # Both ends plus steps of at most half the finest cell. Ends weigh half.
        spacing = min(t.finest for t in tiles) / 2
        used = np.unique(np.concatenate(near))
        steps = np.maximum(1, np.ceil(self.length[used] / spacing).astype(int))
        counts = np.zeros(len(segments), int)
        counts[used] = steps + 1
        starts = np.cumsum(counts) - counts
        self.segment = np.repeat(np.arange(len(segments)), counts)
        step = np.arange(len(self.segment)) - starts[self.segment]
        last = counts[self.segment] - 1
        self.metres = self.length[self.segment] / last * np.where((step == 0) | (step == last), 0.5, 1)
        point = a[self.segment] + (b - a)[self.segment] * (step / last)[:, None]
        self.lon, self.lat = point.T

        self.depth = np.full(len(step), np.nan)
        self.cell = np.full(len(step), np.nan)
        self.inside = np.zeros(len(step), bool)
        for tile, index in zip(tiles, near):
            index = ranges(starts[index], counts[index])
            inside, depth = tile.sample(self.lon[index], self.lat[index], sign)
            index = index[inside]
            self.inside[index] = True
            # Finest tiles come first. Equal tiles that disagree: keep the shallower.
            better = ~np.isnan(depth) & (np.isnan(self.depth[index])
                                         | (self.cell[index] == tile.cell) & (depth < self.depth[index]))
            self.depth[index[better]] = depth[better]
            self.cell[index[better]] = tile.cell

    def total(self, where):
        """Metres in each segment."""
        return np.bincount(self.segment[where], self.metres[where], len(self.length))

    def least(self):
        """Index of the shallowest sample in each segment, -1 without data."""
        known = np.flatnonzero(~np.isnan(self.depth))
        order = known[np.lexsort((self.lon[known], self.lat[known], self.depth[known], self.segment[known]))]
        segment, first = np.unique(self.segment[order], return_index=True)
        least = np.full(len(self.length), -1)
        least[segment] = order[first]
        return least

    def describe(self, i):
        return {"leastDepth": round(float(self.depth[i]), 3) + 0.0,
                "lon": round(float(self.lon[i]), 6), "lat": round(float(self.lat[i]), 6),
                "cellMetres": round(float(self.cell[i] * DEGREE), 1)}


def cluster(samples, shallow, users):
    """Group samples within CLUSTER metres of the shallowest one left, worst first.

    A shoal wider than that gives several locations."""
    index = np.flatnonzero(shallow)
    if not len(index):
        return []
    index = index[np.lexsort((samples.lon[index], samples.lat[index], samples.depth[index]))]
    lon, lat, segment = samples.lon[index], samples.lat[index], samples.segment[index]
    # Bins at least CLUSTER wide everywhere, so neighbouring bins suffice.
    x = np.floor(lon * width(np.abs(lat).max()) / CLUSTER).astype(int)
    y = np.floor(lat * DEGREE / CLUSTER).astype(int)
    order = np.lexsort((x, y))
    edges = np.flatnonzero(np.diff(x[order]) | np.diff(y[order])) + 1
    bins = {(x[group[0]], y[group[0]]): group for group in np.split(order, edges)}
    taken = np.zeros(len(index), bool)
    shoals = []
    for i in range(len(index)):
        if taken[i]:
            continue
        near = np.concatenate([bins[key] for dx in (-1, 0, 1) for dy in (-1, 0, 1)
                               if (key := (x[i] + dx, y[i] + dy)) in bins])
        near = near[~taken[near]]
        distance = np.hypot((lon[near] - lon[i]) * width(lat[i]), (lat[near] - lat[i]) * DEGREE)
        near = near[distance <= CLUSTER]
        taken[near] = True
        crossing = {feature for s in np.unique(segment[near]) for feature in users[s]}
        shoals.append({**samples.describe(index[i]), "features": sorted(crossing)})
    return shoals


def review(mesh, directory, positive, min_depth=MIN_DEPTH):
    if positive not in ("down", "up") or not isfinite(min_depth):
        raise ValueError("Expected positive down or up, and a finite depth")
    tiles = read_tiles(directory)
    lines = read_lines(mesh)
    # Edges share water, so sample each distinct segment once, in either direction.
    pairs = np.concatenate([np.hstack((c[:-1], c[1:])) for _, c in lines])
    swap = (pairs[:, 0] > pairs[:, 2]) | (pairs[:, 0] == pairs[:, 2]) & (pairs[:, 1] > pairs[:, 3])
    pairs[swap] = pairs[swap][:, [2, 3, 0, 1]]
    segments, inverse = np.unique(pairs, axis=0, return_inverse=True)
    parts = np.split(inverse, np.cumsum([len(c) - 1 for _, c in lines])[:-1])
    users = [[] for _ in segments]
    for (props, _), part in zip(lines, parts):
        for s in np.unique(part):
            users[s].append(props["id"])

    samples = Samples(segments, tiles, 1 if positive == "down" else -1)
    shallow = samples.depth < min_depth  # False for NaN, which is counted as unknown.
    known = samples.total(~np.isnan(samples.depth))
    unknown = np.where(np.bincount(samples.segment, minlength=len(segments)) > 0,
                       samples.total(np.isnan(samples.depth)), samples.length)
    shoal, drying = samples.total(shallow), samples.total(samples.depth < 0)
    covered = np.bincount(samples.segment[samples.inside], minlength=len(segments)) > 0
    least = samples.least()

    counts = Counter(shallow=0, noShallowButGaps=0, noShallowFullData=0, outsideTiles=0)
    features = []
    for (props, _), part in zip(lines, parts):
        if not covered[part].any():
            counts["outsideTiles"] += 1
            continue
        found = least[part][least[part] >= 0]
        best = min(found, key=lambda i: (samples.depth[i], samples.lat[i], samples.lon[i]), default=None)
        metres = {"sampledMetres": known[part].sum() + unknown[part].sum(), "noDataMetres": unknown[part].sum(),
                  "shallowMetres": shoal[part].sum(), "dryingMetres": drying[part].sum()}
        is_shallow = best is not None and samples.depth[best] < min_depth
        clear = "noShallowButGaps" if metres["noDataMetres"] > 0 else "noShallowFullData"
        counts["shallow" if is_shallow else clear] += 1
        nothing = dict.fromkeys(("leastDepth", "lon", "lat", "cellMetres"))
        features.append({key: props[key] for key in ("id", "kind", "name", "from", "to") if key in props}
                        | {key: round(float(value), 1) for key, value in metres.items()}
                        | (nothing if best is None else samples.describe(best)))
    return {
        "caution": "NONNA must not be used for navigation. No data is unknown, not deep.",
        "positive": positive, "minDepthMetres": min_depth,
        "tiles": sorted(tile.path.name for tile in tiles),
        "distinctMetres": {"withData": round(float(known.sum()), 1), "drying": round(float(drying.sum()), 1)},
        "counts": dict(counts),
        "features": sorted(features, key=lambda f: f["id"]),
        "shoals": cluster(samples, shallow, users),
    }


def show(report):
    print(report["caution"])
    print(len(report["tiles"]), "tiles, positive", report["positive"], "threshold (m)", report["minDepthMetres"])
    counts = report["counts"]
    print("Lines crossing shallow water:", counts["shallow"])
    print("No shallow cell found, but data gaps (OPEN):", counts["noShallowButGaps"])
    print("No shallow cell found, data throughout:", counts["noShallowFullData"])
    print("Entirely outside the tiles (not checked):", counts["outsideTiles"])
    metres = report["distinctMetres"]
    if not metres["withData"]:
        print("WARNING: no depth data under any line")
    elif metres["drying"] > metres["withData"] / 2:
        print("WARNING: over half the water dries. Check --positive", report["positive"])

    worst = sorted((f for f in report["features"] if f["shallowMetres"] or
                    f["leastDepth"] is not None and f["leastDepth"] < report["minDepthMetres"]),
                   key=lambda f: (f["leastDepth"], f["id"]))
    print(f"\nLines, worst first\n{'least m':>8} {'shallow':>8} {'drying':>8} {'no data':>8} {'sampled':>9} {'cell':>6}  at")
    for f in worst[:ROWS]:
        print(f"{f['leastDepth']:8.2f} {f['shallowMetres']:8.0f} {f['dryingMetres']:8.0f} {f['noDataMetres']:8.0f}"
              f" {f['sampledMetres']:9.0f} {f['cellMetres']:6.0f}  {f['lat']:.5f},{f['lon']:.5f}"
              f"  {f['kind']} {f['id']} ({f.get('name') or f['from'] + ' to ' + f['to']})")
    if len(worst) > ROWS:
        print("...", len(worst) - ROWS, "more, see --json")

    print(f"\n{len(report['shoals'])} shallow locations, worst first\n{'least m':>8} {'cell':>6}  at")
    for s in report["shoals"][:ROWS]:
        ids = s["features"]
        more = f" and {len(ids) - 3} more" if len(ids) > 3 else ""
        print(f"{s['leastDepth']:8.2f} {s['cellMetres']:6.0f}  {s['lat']:.5f},{s['lon']:.5f}  {', '.join(ids[:3])}{more}")
    if len(report["shoals"]) > ROWS:
        print("...", len(report["shoals"]) - ROWS, "more, see --json")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tile_dir", type=Path, metavar="TILE_DIR")
    parser.add_argument("--positive", choices=("down", "up"), required=True,
                        help="direction of positive values in the tiles; confirm against a charted depth first")
    parser.add_argument("--min-depth", type=float, default=MIN_DEPTH, help="metres at chart datum")
    parser.add_argument("--json", type=Path, help="write the full report here")
    args = parser.parse_args()
    report = review(json.loads(MESH.read_text()), args.tile_dir, args.positive, args.min_depth)
    if args.json:
        args.json.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n")
    show(report)
