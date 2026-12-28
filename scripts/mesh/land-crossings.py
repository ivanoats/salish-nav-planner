"""List mesh lines that cross land in OpenStreetMap vector tiles.

The build's own land check uses the same 80 m raster that traced the lines,
so it cannot see an error in that raster. This compares every line with the
water polygons in OpenFreeMap tiles at zoom 14. It says nothing about depth.

Needs shapely 2 and mapbox-vector-tile. Tiles are cached in CACHE_DIR.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
from math import asinh, atan, cos, degrees, pi, radians, sinh, tan
from pathlib import Path
from urllib.request import Request, urlopen

import mapbox_vector_tile
from shapely import make_valid, union_all
from shapely.geometry import LineString, box, shape

MESH = Path(__file__).resolve().parents[2] / "public/data/salish-mesh.json"
SOURCE = "https://tiles.openfreemap.org/planet"
ZOOM = 14
SIZE = 2 ** ZOOM


def fetch(url):
    with urlopen(Request(url, headers={"User-Agent": "mesh-land-check"}), timeout=30) as response:
        return response.read()


def to_tile(point):
    lon, lat = point
    return (lon + 180) / 360 * SIZE, (1 - asinh(tan(radians(lat))) / pi) / 2 * SIZE


def to_lat_lon(x, y):
    return round(degrees(atan(sinh(pi * (1 - 2 * y / SIZE)))), 5), round(x / SIZE * 360 - 180, 5)


def tiles_under(a, b):
    """Tiles a segment passes through, by clipping it to each candidate."""
    line = LineString([a, b])
    for x in range(int(min(a[0], b[0])), int(max(a[0], b[0])) + 1):
        for y in range(int(min(a[1], b[1])), int(max(a[1], b[1])) + 1):
            part = line.intersection(box(x, y, x + 1, y + 1))
            if part.length:
                yield (x, y), part


def read_water(raw):
    raw = gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw
    layer = mapbox_vector_tile.decode(raw, default_options={"y_coord_down": True}).get("water")
    if not layer:
        return None, 4096
    return union_all([make_valid(shape(f["geometry"])) for f in layer["features"]]), layer["extent"]


def review(mesh, cache, min_metres):
    lines = [f for f in mesh["features"] if f["geometry"]["type"] == "LineString"]
    segments = {}
    for feature in lines:
        points = [tuple(p) for p in feature["geometry"]["coordinates"]]
        feature["segments"] = [tuple(sorted(pair)) for pair in zip(points, points[1:])]
        segments.update(dict.fromkeys(feature["segments"]))
    parts = {s: list(tiles_under(to_tile(s[0]), to_tile(s[1]))) for s in segments}
    wanted = sorted({tile for part in parts.values() for tile, _ in part})
    template = json.loads(fetch(SOURCE))["tiles"][0]
    build = template.split("/planet/")[1].split("/")[0]
    folder = cache / build
    folder.mkdir(parents=True, exist_ok=True)

    def load(tile):
        path = folder / f"{tile[0]}-{tile[1]}.pbf"
        if not path.exists():
            path.write_bytes(fetch(template.format(z=ZOOM, x=tile[0], y=tile[1])))
        return tile, read_water(path.read_bytes())

    with ThreadPoolExecutor(12) as pool:
        water = dict(pool.map(load, wanted))

    for segment, pieces in parts.items():
        metres = 40075016.7 * cos(radians(segment[0][1])) / SIZE
        land, worst, at = 0, 0, None
        for (x, y), part in pieces:
            polygons, extent = water[x, y]
            local = LineString([((px - x) * extent, (py - y) * extent) for px, py in part.coords])
            dry = local if polygons is None else local.difference(polygons)
            length = dry.length / extent * metres
            land += length
            if length > worst:
                centre = dry.centroid
                worst, at = length, to_lat_lon(x + centre.x / extent, y + centre.y / extent)
        segments[segment] = land, at

    found = []
    for feature in lines:
        hits = [segments[s] for s in feature["segments"]]
        total = sum(land for land, _ in hits)
        if total > min_metres:
            found.append({"id": feature["properties"]["id"], "landMetres": round(total),
                          "worstAt": max(hits, key=lambda hit: hit[0])[1]})
    return {"tileBuild": build, "lines": len(lines), "minMetres": min_metres,
            "crossings": sorted(found, key=lambda f: (-f["landMetres"], f["id"]))}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path, metavar="CACHE_DIR")
    parser.add_argument("--mesh", type=Path, default=MESH)
    parser.add_argument("--min-metres", type=float, default=50)
    parser.add_argument("--json", type=Path)
    args = parser.parse_args()
    report = review(json.loads(args.mesh.read_text()), args.cache, args.min_metres)
    if args.json:
        args.json.write_text(json.dumps(report, indent=2) + "\n")
    print(f"{len(report['crossings'])} of {report['lines']} lines cross more than {args.min_metres:g} m of land")
    for item in report["crossings"]:
        print(f"{item['landMetres']:6d} m  {item['id']}  near {item['worstAt'][0]}, {item['worstAt'][1]}")
