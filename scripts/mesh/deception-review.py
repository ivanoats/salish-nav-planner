"""Check the two serialized Deception Pass benchmark routes against NOAA S-57 cells."""
from math import isfinite
from pathlib import Path
import sys
from xml.etree import ElementTree

from shapely import LineString, Point, union_all

from enc_review import MIN_DEPTH, MIN_HEIGHT, features, metres

CELLS = {
    "US5SEAMG": "7d859eb457f2f04858d9116616a87982622067219bd8872993312f5cc1f32160",
    "US5SEANF": "51cb6372f3455d387df0db9309ac6fd19a51cc81cd1ddc548a14b4990da5dfde",
    "US5SEANG": "3f7e0fdeba1eab35e2cfc3d6c8ac6aaff8ded20a66d92b6ee865fe652679839f",
    "US5SEAOF": "8ba6d073e44bb2e8661186c3a4ae0ffedf7c7ce7bc9528f618e12dcad1a71748",
    "US5SEAOG": "3c2b280fcddd0d0d8b33fe837ea78879c0ce90f74d9396ef304d50f5bb05f7aa",
    "US5SEAQH": "ae41857b1d80cd9a1d833aba0ab1eb402a1b200414e62904eaef6a840796ef32",
    "US5SEAQI": "6ef984df550169bf071d5ce4e09548c539d5cc141295d3d5943666f9fb532426",
    "US5WA1EO": "ac51c0e0eda204d0d665fc5227c6c2b29bc365dd0190842ac9608bdae105c741",
    "US5WA1FO": "28ff37105f96eeb03d95d6522c24734c9c9f07b9ae1260c14bb7197e625193fd",
}
# Admiralty Inlet naval area and the regulated navigation area off Whidbey.
REVIEWED_AREAS = {
    "022626B49AEAA2D0", "0226964081BBA2D0", "0226152D24F21923",
    "02264E27ACAF1923", "022608E2DF8B1923",
}
SPANS = [("BRIDGE", 31.6), ("CBLOHD", 45.7), ("CBLOHD", 45.7), ("CBLOHD", 67), ("CBLOHD", 67)]


# Separate chart plot for the mileage and timing comparison. Never used for routing.
REFERENCE = [
    (-122.624, 48.402), (-122.6227, 48.4035), (-122.6227, 48.4047),
    (-122.628, 48.4061), (-122.64455, 48.4062), (-122.6515, 48.4062),
    (-122.66, 48.408), (-122.669, 48.412), (-122.681, 48.41),
    (-122.726, 48.359), (-122.75, 48.338), (-122.762, 48.309),
    (-122.767, 48.288), (-122.776, 48.241), (-122.783, 48.224),
    (-122.776, 48.208), (-122.719, 48.173), (-122.751, 48.148),
    (-122.742, 48.11), (-122.762, 48.103), (-122.771, 48.10645),
]


def read_route(path):
    routes = ElementTree.parse(path).findall("{*}rte")
    if len(routes) != 1:
        raise ValueError("Expected one route")
    return [(float(p.attrib["lon"]), float(p.attrib["lat"])) for p in routes[0].findall("{*}rtept")]


def check(root, line):
    covered, deep, shoals, spans, lanes = [], [], [], [], []
    areas = set()
    for cell, layer, props, geom in features(
        root, CELLS, ("M_COVR", "DEPARE", "SOUNDG"), ("MIPARE", "TSSLPT", "BOYLAT", "BCNLAT")
    ):
        if layer == "SOUNDG":
            if not geom.has_z or not isfinite(geom.z):
                raise ValueError("Missing sounding depth")
            if geom.z < MIN_DEPTH:
                shoals.append(geom)
        elif not line.intersects(geom):
            continue
        elif layer == "M_COVR" and props["CATCOV"] == 1:
            covered.append(geom)
        elif layer in ("DEPARE", "DRGARE") and geom.area and props.get("DRVAL1", -1) >= MIN_DEPTH:
            deep.append(geom)
        elif layer in ("BRIDGE", "CBLOHD") and props.get("VERCLR", 0) >= MIN_HEIGHT:
            spans.append((layer, props["VERCLR"]))
        elif layer == "RESARE":
            areas.add(props["LNAM"])
        elif layer == "TSSLPT":
            lanes.append(props["ORIENT"])
        else:
            raise ValueError(f"Check {cell} {layer} {props['LNAM']}")

    if not union_all(covered).covers(line) or not union_all(deep).covers(line):
        raise ValueError("Chart or depth coverage gap")
    if areas != REVIEWED_AREAS or set(lanes) != {131, 311} or sorted(spans) != SPANS:
        raise ValueError(f"Check crossings {areas} {lanes} {spans}")
    projected = metres(line)
    clearance = projected.distance(metres(union_all(shoals)))
    if not isfinite(clearance) or clearance <= 0:
        raise ValueError("Missing shoals or shallow sounding on line")
    station = metres(Point(-122.64311981201172, 48.40618896484375))
    if station.distance(projected) > 1:
        raise ValueError("Check station offset")
    print("NM", projected.length / 1852, "NM to PUG1701", projected.project(station) / 1852)
    print("Nearest shallow sounding (m)", clearance, "crossings", spans)


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit("Usage: deception-review.py ENC_ROOT outbound.gpx return.gpx")
    points = read_route(sys.argv[2])
    if len(points) != 23 or points[0] != (-122.624, 48.402) or points[-1] != (-122.771, 48.10645):
        raise ValueError("Check endpoints or point count")
    if points != read_route(sys.argv[3])[::-1]:
        raise ValueError("Return geometry differs")
    check(Path(sys.argv[1]), LineString(points))
    print("Reference plot")
    check(Path(sys.argv[1]), LineString(REFERENCE))
