"""Verify exported La Conner crossings against the best available NOAA coverage."""
import json
from math import atan2, degrees, isfinite
from pathlib import Path
import subprocess
import sys
from xml.etree import ElementTree

from shapely import LineString, Point, box, union_all
from shapely.geometry import shape

from enc_review import MIN_DEPTH, MIN_HEIGHT, features, metres

CELLS = {
    "US4WA1IG": "306e97eb2f60b30d84dced532172a49d5fdd6f901a4a696db6bc83fb3735bf39",
    "US4WA1IH": "b9ee134b47e7dc8d740d65b204ac29c8bcd257df7b077e0494148ec3cfe45dc3",
    "US4WA1JH": "24ce0cc6bd87e01aff5d548937b5cf9d66a13ac7f118a313438d42a8db6ee2a3",
    "US4WA1JI": "e09f48f1a2f4d411938da733f367efb37c1f139c23051a0c49f4fa9f73e4e9bc",
    "US5SEAPI": "b1dafc91002864272610c37d14411c42a2a14ffc8bc106b5aa8b4644b23f5921",
    "US5SEAPJ": "e39ee97e2d229239e1985fd6e40d7cad89463e6d0052901c9f7c9257644dce1a",
    "US5SEAQH": "ae41857b1d80cd9a1d833aba0ab1eb402a1b200414e62904eaef6a840796ef32",
    "US5SEAQI": "6ef984df550169bf071d5ce4e09548c539d5cc141295d3d5943666f9fb532426",
    "US5SEAQJ": "d19b32e19ffae8f333722cf314ffabb1a500881bdfc891af76e9beb005148697",
    "US5WA1BE": "ff9e9340a4983bfed05c1399f67665aa0f503cad421790d286aea790a59fa3f3",
    "US5WA1BF": "3a7c57604cf4929ddfc730d5d1e9ed989b84ceb4aae1d90e335a72414c1652d5",
    "US5WA1FL": "eb5accccdeae63cc75f9b6c9c061a0429aa64ba6fa6ab78b5e9e75d253bbce0d",
    "US5WA1FN": "7baa2137a669b9045cf049a9328643c795760265d3b2d6b6561bf7b06c5b6e60",
    "US5WA1FO": "28ff37105f96eeb03d95d6522c24734c9c9f07b9ae1260c14bb7197e625193fd",
}
EXTRA = ("MIPARE", "BOYLAT", "BCNLAT", "TSSLPT")
SPANS = [("BRIDGE", 22.8), ("BRIDGE", 31.6)] + [
    ("CBLOHD", height) for height in (27.7, 27.7, 45.7, 45.7, 67, 67)
]


def read_route(path):
    routes = ElementTree.parse(path).findall("{*}rte")
    if len(routes) != 1:
        raise ValueError("Expected one route")
    return [(float(p.attrib["lon"]), float(p.attrib["lat"])) for p in routes[0].findall("{*}rtept")]


def coverage(rows):
    def polygons(code):
        return union_all([g for _, layer, props, g in rows
                          if layer == "M_COVR" and props["CATCOV"] == code])
    return polygons(1).difference(polygons(2))


class Screen:
    def __init__(self):
        self.spans = []
        self.deep = []
        self.shoals = []
        self.lanes = []

    def sounding(self, geom):
        if not geom.has_z or not isfinite(geom.z):
            raise ValueError("Missing sounding depth")
        if geom.z < MIN_DEPTH:
            self.shoals.append(geom)

    def depth(self, cell, props, geom, area):
        if props.get("DRVAL1", -1) >= MIN_DEPTH:
            self.deep.append(geom.intersection(area))
        elif cell != "US5SEAPI" or props["LNAM"] != "022620963017BCA6":
            raise ValueError(f"Check depth in {cell} {props['LNAM']}")

    def inspect(self, cell, layer, props, geom, segment, area):
        if layer == "SOUNDG":
            self.sounding(geom)
        elif layer == "M_COVR" or not segment.intersects(geom):
            return
        elif layer in ("DEPARE", "DRGARE") and geom.area:
            self.depth(cell, props, geom, area)
        elif layer in ("BRIDGE", "CBLOHD") and props.get("VERCLR", 0) >= MIN_HEIGHT:
            self.spans.append((layer, props["VERCLR"]))
        elif layer == "TSSLPT":
            self.lanes.append(props["ORIENT"])
        elif layer == "RESARE" and "Regulated Navigation Area" in str(props):
            return
        else:
            raise ValueError(f"Check {cell} {layer} {props['LNAM']}")


def screen_route(line, charts):
    detailed = union_all([area for cell, (area, _) in charts.items() if cell.startswith("US5")])
    screen = Screen()
    for cell, (area, rows) in charts.items():
        effective = area if cell.startswith("US5") else area.difference(detailed)
        segment = line.intersection(effective)
        if not segment.is_empty:
            for row in rows:
                screen.inspect(*row, segment, effective)
    return screen


def check_victoria_lanes(line, tile_root):
    """Measure the plotted track against Open Waters Seamap, not vessel heading."""
    # Keep GDAL's z/x/y path fixed. The caller selects only the working directory.
    data = subprocess.check_output([
        "ogr2ogr", "-f", "GeoJSON", "/vsistdout/", "12/645/1417.pbf", "seamark",
        "-t_srs", "EPSG:32610", "-where", "type='separation_lane'",
    ], cwd=tile_root)
    track = metres(line)
    crossed = set()
    for feature in json.loads(data)["features"]:
        lane = shape(feature["geometry"])
        hit = track.intersection(lane)
        if hit.is_empty:
            continue
        if not isinstance(hit, Point) or not track.crosses(lane):
            raise ValueError("Recheck lane crossings")

        def direction(curve):
            offset = curve.project(hit)
            a = curve.interpolate(max(0, offset - 5))
            b = curve.interpolate(offset + 5)
            return degrees(atan2(b.y - a.y, b.x - a.x))

        deviation = abs((direction(track) - direction(lane)) % 180 - 90)
        way = feature["properties"]["osm_id"]
        print("OSM way", way, "degrees off perpendicular", round(deviation, 2))
        if deviation > 1:
            raise ValueError("Review changed lane or route geometry")
        crossed.add(way)
    if crossed != {231513147, 231513155}:
        raise ValueError("Recheck Seamap lane coverage")


def check(line, charts, victoria):
    screen = screen_route(line, charts)
    spans, lanes = screen.spans, screen.lanes
    if sorted(spans) != SPANS or sorted(lanes) != [16, 141, 237.2, 321]:
        raise ValueError(f"Check crossings {spans} {lanes}")
    covered = union_all([area for area, _ in charts.values()])
    missing = line.difference(covered)
    if victoria:
        if not box(-123.41, 48.35, -123.184, 48.413).covers(missing) or not 10.4 < metres(missing).length / 1852 < 10.7:
            raise ValueError("Recheck Canadian coverage")
        print("OPEN Canadian waters (NM)", metres(missing).length / 1852)
    elif not missing.is_empty:
        raise ValueError("Chart coverage gap")
    gap = line.intersection(covered).difference(union_all(screen.deep))
    if not box(-122.5551, 48.3614, -122.5545, 48.3618).covers(gap) or not 28 < metres(gap).length < 30:
        raise ValueError(f"Recheck depth coverage {gap}")
    track = metres(line)
    distance = track.distance(metres(union_all(screen.shoals)))
    if not isfinite(distance) or distance <= 0:
        raise ValueError("Check shallow soundings")
    print("NOAA depth uncertainty at south entrance (m)", metres(gap).length, "nearest shallow sounding (m)", distance)
    print("GPX NM", track.length / 1852)
    for point in [Point(-122.55462, 48.36163), Point(-122.643119812, 48.406189)]:
        if track.distance(metres(point)) > 1:
            raise ValueError("Check timing point")
        print("Minutes from La Conner at 6 kt", track.project(metres(point)) / 185.2)


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4):
        raise SystemExit("Usage: strait-review.py ENC_ROOT GPX_DIRECTORY [SEAMAP_ROOT]")
    root, directory = map(Path, sys.argv[1:3])
    charts = {}
    for name, digest in CELLS.items():
        rows = list(features(root, {name: digest}, ("M_COVR", "DEPARE", "SOUNDG"), EXTRA))
        charts[name] = (coverage(rows), rows)
    for port, end in [("port_angeles", (-123.45261, 48.12696)), ("victoria", (-123.39951, 48.4124))]:
        outbound = read_route(directory / f"la_conner-{port}.gpx")
        inbound = read_route(directory / f"{port}-la_conner.gpx")
        if outbound != inbound[::-1] or outbound[0] != (-122.4969, 48.40072) or outbound[-1] != end:
            raise ValueError(f"Recheck endpoints and return trip for {port}")
        print(port)
        check(LineString(outbound), charts, port == "victoria")
        if port == "victoria" and len(sys.argv) == 4:
            check_victoria_lanes(LineString(outbound), Path(sys.argv[3]))
