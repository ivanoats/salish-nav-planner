#!/usr/bin/env python3
"""Build public/data/traffic-lanes.json from NOAA ENC cells.

The planner uses the file when it is asked to cross shipping lanes at right
angles. It holds three things for every traffic separation scheme charted here:

  areas      the lanes and separation zones, each with its direction of flow
  rails      lines RAIL_OFFSET_M outside the lanes and precautionary areas
  crossings  straight lines square to the flow, from one rail to another

Rails and crossings are cut wherever the best-scale cell charts land, a danger
or less than MIN_DEPTH_M. See docs/adr/0013-cross-lanes-at-right-angles.md.

Needs gdal-bin, shapely 2 and pyproj, plus unzipped cells from
https://www.charts.noaa.gov/ENCs/<CELL>.zip in one directory:

    python3 scripts/mesh/traffic-lanes.py path/to/cells
"""

import json
import math
import subprocess
import sys
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from pyproj import Transformer
from shapely import make_valid, transform, voronoi_polygons
from shapely.affinity import rotate
from shapely.geometry import LineString, MultiPoint, Point, Polygon, shape
from shapely.ops import linemerge, unary_union
from shapely.strtree import STRtree

# The general charts carry every scheme whole, or split only at a cell edge.
SCHEME_CELLS = ("US3WA1DF", "US3WA1DG", "US3WA1ED", "US3WA1EE", "US3WA1EF")
OUT = Path(__file__).parents[2] / "public/data/traffic-lanes.json"

NM = 1852
RAIL_OFFSET_M = 0.1 * NM
CROSSING_SPACING_M = 0.25 * NM
MAX_CROSSING_M = 9 * NM
MIN_DEPTH_M = 5
DANGER_CLEARANCE_M = 150
MIN_RAIL_M = 0.1 * NM
# Less than this only grazes the corner of a lane.
MIN_IN_LANE_M = 0.1 * NM
# The planner counts a heading within 10 degrees of square as a right angle.
SQUARE_WITHIN_DEGREES = 9.5
# Loose rail ends reach out this far for a traced line to join.
FEELER_M = NM

DANGERS = ("UWTROC", "OBSTRN", "WRECKS")
SHALLOW = ("LNDARE", "UNSARE", "DEPARE", "DRGARE")
LAYERS = {"TSSLPT", "TSEZNE", "PRCARE", "M_COVR", *DANGERS, *SHALLOW}

TO_UTM = Transformer.from_crs(4326, 32610, always_xy=True)
TO_WGS = Transformer.from_crs(32610, 4326, always_xy=True)


def metres(geometry):
    projected = transform(geometry, TO_UTM.transform, interleaved=False)
    return projected if projected.is_valid else make_valid(projected)


def read_cell(path):
    raw = subprocess.run(
        ["ogrinfo", "-ro", "-json", "-features", "-oo", "UPDATES=APPLY", str(path)],
        check=True, capture_output=True).stdout
    scale, found = None, defaultdict(list)
    for layer in json.loads(raw)["layers"]:
        name = layer["name"]
        if name == "DSID":
            scale = layer["features"][0]["properties"]["DSPM_CSCL"]
        if name in LAYERS:
            found[name] = [(item["properties"], metres(shape(item["geometry"])))
                           for item in layer.get("features", []) if item["geometry"]]
    return path.stem, scale, found


def is_unsafe(layer, properties):
    if layer in ("LNDARE", "UNSARE"):
        return True
    depth = properties.get("VALSOU" if layer in DANGERS else "DRVAL1")
    return depth is None or float(depth) < MIN_DEPTH_M


def unsafe_parts(layers, fresh):
    """One cell's shallow or dangerous areas, within the water it is best for."""
    for layer in (*DANGERS, *SHALLOW):
        for properties, geometry in layers[layer]:
            if not geometry.intersects(fresh) or not is_unsafe(layer, properties):
                continue
            if layer in DANGERS:
                geometry = geometry.buffer(DANGER_CLEARANCE_M)
            yield geometry.intersection(fresh)


def unsafe_water(cells, near):
    """Shallow or dangerous water near the rails, each from the best-scale cell."""
    unsafe, covered = [], None
    for _, _, layers in sorted(cells, key=lambda cell: cell[1]):
        coverage = unary_union([g for p, g in layers["M_COVR"] if p.get("CATCOV") == 1])
        fresh = coverage.intersection(near)
        if covered is not None:
            fresh = fresh.difference(covered)
        if fresh.is_empty:
            continue
        unsafe += unsafe_parts(layers, fresh)
        covered = fresh if covered is None else covered.union(fresh)
    # Water no cell covers has no depths to rely on.
    return unary_union([*unsafe, near.difference(covered)])


def polygons(geometry):
    return [part for part in getattr(geometry, "geoms", [geometry]) if part.geom_type == "Polygon"]


def lines(geometry):
    merged = linemerge(geometry) if geometry.geom_type == "MultiLineString" else geometry
    return [part for part in getattr(merged, "geoms", [merged]) if part.geom_type == "LineString"]


def lanes_by_flow(cells):
    """Lane polygons joined across cell edges, keyed by direction of flow."""
    by_flow = defaultdict(list)
    for name, _, layers in cells:
        if name in SCHEME_CELLS:
            for properties, geometry in layers["TSSLPT"]:
                by_flow[float(properties["ORIENT"])].append(geometry.buffer(1))
    return [(flow, part) for flow, parts in sorted(by_flow.items())
            for part in polygons(unary_union(parts).buffer(-1))]


def split_zones(zones, lanes):
    """Give each part of a separation zone the direction of its nearest lane."""
    owners, points = {}, []
    for index, (_, lane) in enumerate(lanes):
        ring = lane.exterior
        for at in range(0, int(ring.length), 200):
            point = ring.interpolate(at)
            owners[(point.x, point.y)] = index
            points.append(point)
    # Cells carry no reference to their point, so look the owner up again.
    tree = STRtree(points)
    nearest = defaultdict(list)
    for cell in voronoi_polygons(MultiPoint(points)).geoms:
        if cell.intersects(zones):
            inside = points[tree.query(cell, predicate="contains")[0]]
            nearest[owners[(inside.x, inside.y)]].append(cell)
    return [(lanes[index][0], part) for index, group in sorted(nearest.items())
            for part in polygons(unary_union(group).intersection(zones)) if part.area > 1000]


def angle_apart(a, b):
    """Between two directions of flow, ignoring which way along they run."""
    apart = abs(a - b) % 180
    return min(apart, 180 - apart)


def true_to_grid(flow, at):
    """A true bearing as a grid bearing. The two differ by up to 2 degrees here."""
    lon, lat = TO_WGS.transform(at.x, at.y)
    ahead = TO_UTM.transform(lon + 1e-3 * math.sin(math.radians(flow)) / math.cos(math.radians(lat)),
                             lat + 1e-3 * math.cos(math.radians(flow)))
    return math.degrees(math.atan2(ahead[0] - at.x, ahead[1] - at.y))


def mean_flow(flows):
    """Average direction, ignoring which way along each one runs."""
    east = sum(math.sin(math.radians(2 * flow)) for flow in flows)
    north = sum(math.cos(math.radians(2 * flow)) for flow in flows)
    return math.degrees(math.atan2(east, north)) / 2 % 180


def across(flow, middle, outside):
    """The line through a point, square to the flow, from edge to edge."""
    course = math.radians(true_to_grid(flow, middle) + 90)
    dx, dy = MAX_CROSSING_M * math.sin(course), MAX_CROSSING_M * math.cos(course)
    ray = LineString([(middle.x - dx, middle.y - dy), (middle.x + dx, middle.y + dy)])
    return next((part for part in lines(ray.intersection(outside)) if part.distance(middle) < 1), None)


def points_along(lane, grid):
    """The middle of the lane at each step of its length."""
    centre = lane.centroid
    # Turn the lane to lie along x, then step along it.
    level = rotate(lane, grid - 90, origin=centre)
    west, south, east, north = level.bounds
    count = int((east - west) // CROSSING_SPACING_M)
    for step in range(count + 1):
        x = (west + east) / 2 + (step - count / 2) * CROSSING_SPACING_M
        in_lane = LineString([(x, south - 1), (x, north + 1)]).intersection(level)
        if not in_lane.is_empty:
            yield rotate(in_lane.centroid, 90 - grid, origin=centre)


def crossings(lanes, areas, outside, unsafe):
    """Lines square to the traffic, right across the scheme each lane belongs to.

    Opposite lanes can differ by several degrees, so each line is square to
    their average.
    """
    tree = STRtree([geometry for _, geometry in areas])

    def flows_met(line, least=MIN_IN_LANE_M):
        return [areas[i][0] for i in tree.query(line, predicate="intersects")
                if line.intersection(areas[i][1]).length > least]

    def is_square(line):
        course = line_bearing(line)
        return all(abs(angle_apart(course, other) - 90) <= SQUARE_WITHIN_DEGREES
                   for other in flows_met(line, 1))

    def crossing_at(flow, middle):
        line = across(flow, middle, outside)
        return line and across(mean_flow(flows_met(line) or [flow]), middle, outside)

    for flow, lane in lanes:
        for middle in points_along(lane, true_to_grid(flow, lane.centroid)):
            line = crossing_at(flow, middle)
            if (line and flows_met(line) and line.length <= MAX_CROSSING_M
                    and not line.intersects(unsafe) and is_square(line)):
                yield line


def line_bearing(line):
    (west, south), (east, north) = (TO_WGS.transform(*end) for end in (line.coords[0], line.coords[-1]))
    return math.degrees(math.atan2((east - west) * math.cos(math.radians((south + north) / 2)), north - south))


def rays(x, y):
    """Lines of feeler length from a point, every 45 degrees."""
    for turn in range(0, 360, 45):
        yield LineString([(x, y), (x + FEELER_M * math.sin(math.radians(turn)),
                                   y + FEELER_M * math.cos(math.radians(turn)))])


def feelers(rails, areas, unsafe):
    """Short lines from each loose rail end, to meet a traced line close by.

    They keep to water as deep as the rails and stay out of the lanes.
    """
    blocked = unary_union([unsafe, *(geometry for _, geometry in areas)]).buffer(-0.5)
    loose = [end for rail in rails if not rail.is_ring for end in (rail.coords[0], rail.coords[-1])]
    for x, y in loose:
        for ray in rays(x, y):
            for part in lines(ray.difference(blocked)):
                if part.distance(Point(x, y)) < 1 and part.length > 50:
                    yield LineString([(x, y), part.coords[-1]])


def without_repeats(found):
    """The two lanes of a scheme each propose crossings. Keep one of a close pair."""
    kept = []
    for line in found:
        middle = line.centroid
        if all(middle.distance(other.centroid) > CROSSING_SPACING_M / 2 for other in kept):
            kept.append(line)
    return kept


def rounded(coordinates):
    return [[round(lon, 5), round(lat, 5)]
            for lon, lat in (TO_WGS.transform(x, y) for x, y, *_ in coordinates)]


def trim_rounded_feelers(result):
    """Keep the final five-decimal rail tips outside the exported lane rings."""
    lanes = unary_union([Polygon(area["ring"]) for area in result["areas"]])
    for rail in result["rails"]:
        line = LineString(rail)
        if not line.intersects(lanes):
            continue
        if len(rail) != 2 or not lanes.contains(Point(rail[-1])):
            raise ValueError(f"Unexpected rail crossing at {rail[0]}")
        # Step back along the existing feeler, checking again after rounding.
        for step in range(1, 11):
            point = line.interpolate(-step * 1e-5)
            end = [round(point.x, 5), round(point.y, 5)]
            if not LineString([rail[0], end]).intersects(lanes):
                rail[-1] = end
                break
        else:
            raise ValueError(f"Recheck the lane near {rail[-1]}")


def main():
    root = Path(sys.argv[1])
    paths = sorted(root.rglob("US[345]*.000"))
    with ProcessPoolExecutor(4) as pool:
        cells = list(pool.map(read_cell, paths, chunksize=4))
    missing = set(SCHEME_CELLS) - {name for name, _, _ in cells}
    if missing:
        raise SystemExit(f"Missing cells: {', '.join(sorted(missing))}")

    lanes = lanes_by_flow(cells)
    scheme = [layers for name, _, layers in cells if name in SCHEME_CELLS]
    joined = lambda layer: unary_union(
        [g.buffer(1) for layers in scheme for _, g in layers[layer]]).buffer(-1)
    zones = joined("TSEZNE").difference(unary_union([lane for _, lane in lanes]))
    areas = [*lanes, *split_zones(zones, lanes)]
    everything = unary_union([*(g for _, g in areas), joined("PRCARE")])
    outside = unary_union(polygons(everything.buffer(RAIL_OFFSET_M)))
    unsafe = unsafe_water(cells, outside.buffer(FEELER_M + RAIL_OFFSET_M))

    rails = [part.simplify(15) for ring in polygons(outside) for edge in (ring.exterior, *ring.interiors)
             for part in lines(LineString(edge.coords).difference(unsafe)) if part.length > MIN_RAIL_M]
    rails += list(feelers(rails, areas, unsafe))
    square = without_repeats(crossings(lanes, areas, outside, unsafe))

    result = {
        "source": "NOAA ENC " + ", ".join(SCHEME_CELLS) + ". Not for navigation.",
        "areas": [{"flow": flow, "ring": rounded(part.simplify(10).exterior.coords)} for flow, part in areas],
        "rails": [rounded(rail.coords) for rail in rails],
        "crossings": [rounded(line.coords) for line in square],
    }
    trim_rounded_feelers(result)
    OUT.write_text(json.dumps(result, separators=(",", ":")) + "\n")
    print(len(cells), "cells,", len(areas), "areas,", len(rails), "rails,", len(square), "crossings,",
          OUT.stat().st_size, "bytes")
    whole = sum(edge.length for ring in polygons(outside) for edge in (ring.exterior, *ring.interiors))
    print(f"{sum(r.length for r in rails) / NM:.0f} nm of rails and feelers beside {whole / NM:.0f} nm of edges")


if __name__ == "__main__":
    main()
