"""Recheck both Shilshole / Illahee GPX exports against pinned NOAA S-57 cells."""
from math import isfinite
from pathlib import Path
import sys
from xml.etree import ElementTree

from shapely import LineString, union_all

from enc_review import MIN_DEPTH, MIN_HEIGHT, features, metres

# SHA-256 of each base cell and its numbered updates in order.
CELLS = {
    "US5SEAFI": "9d0e52f2ca03265e78682fa2c152d00588efc224498a74f766b43659d2a306ba",
    "US5SEAGI": "959fb07c844b7dd260b23c49e1ad54ac84e35a865012eba2e6a45ebfd5a95b3f",
    "US5SEAGJ": "63247815ceb1d7911d9587fc0dd063e962d0b179772e967a4e5c5350afbf779c",
    "US5SEAGK": "978b2ba3358d9a1010f92a57cf274cb7c5394e8af702ece8ab037df0bb29b1a7",
    "US5SEAHI": "87f8f83bf72eda2fe5edd2839f49c92f25d2e26adc0c8555471018a757c8a876",
    "US5SEAHJ": "c6683755d0c4bb3a57178bfaf0cc1a408f869fd445e7405e17a76ca7e0a80ede"
}
EXTRA = ("TSSLPT", "MIPARE", "BCNLAT", "BOYLAT", "CTNARE", "FAIRWY", "MARCUL", "FSHFAC")
# Two of the four cable features omit VERCLR. Retain them explicitly.
# Coast Pilot 10, chapter 8, gives a 96 ft minimum on both sides of the bridge.
CABLES = {
    "02262C1EF361E2FD": None, "0226240CFF23E2FD": 32.0,
    "022662E9B527E2FD": None, "0226D179235AE2FD": 29.2,
}
# Shilshole fairway and shoaling caution. See docs/gpx-route-verification.md.
NOTICES = {"FAIRWY": "0226323E6CB61923", "CTNARE": "0226F0F29A6A1923"}


def read_route(path):
    routes = ElementTree.parse(path).findall("{*}rte")
    if len(routes) != 1:
        raise ValueError("Expected one GPX route")
    return [(float(p.attrib["lon"]), float(p.attrib["lat"])) for p in routes[0].findall("{*}rtept")]


def check(points, rows):
    line = LineString(points)
    track = metres(line)
    covered, deep, shoals, lanes, bridges = [], [], [], [], []
    cables, notices = {}, {}
    bounds = []
    for cell, layer, props, geom in rows:
        if layer == "SOUNDG":
            if not geom.has_z or not isfinite(geom.z):
                raise ValueError("Missing sounding depth")
            if geom.z < MIN_DEPTH:
                shoals.append(geom)
            continue
        if not line.intersects(geom):
            continue
        if layer == "M_COVR" and props["CATCOV"] == 1:
            covered.append(geom)
        elif layer in ("DEPARE", "DRGARE"):
            if geom.area:
                bounds.append(props["DRVAL1"])
                deep.append(geom)
        elif layer == "RESARE" and "Regulated navigation area" in props.get("INFORM", ""):
            continue
        elif layer in NOTICES:
            if props["LNAM"] != NOTICES[layer]:
                raise ValueError(f"Unexpected {layer} in {cell}")
            notices[layer] = props["LNAM"]
        elif layer == "TSSLPT":
            lanes.append(props["ORIENT"])
        elif layer == "CBLOHD":
            cables[props["LNAM"]] = props.get("VERCLR")
        elif layer == "BRIDGE":
            bridges.append((props["LNAM"], props["VERCLR"]))
            # Keep the full crossing well inside the middle 91.4 m.
            if not metres(geom.centroid).buffer(10).covers(metres(line.intersection(geom))):
                raise ValueError("Off-centre bridge crossing")
        else:
            raise ValueError(f"Review {cell} {layer} {props.get('LNAM')}")
    if not union_all(covered).covers(line) or not union_all(deep).covers(line):
        raise ValueError("Gap in chart or depth coverage")
    if min(bounds) < MIN_DEPTH:
        raise ValueError("Insufficient charted depth")
    if bridges != [("02265792304DE2FD", 22.8)] or cables != CABLES or 22.8 < MIN_HEIGHT:
        raise ValueError(f"Recheck overhead clearances: {bridges}, {cables}")
    if sorted(lanes) != [10, 190] or notices != NOTICES:
        raise ValueError("Recheck traffic lanes and Shilshole entrance")
    distance = track.distance(metres(union_all(shoals)))
    if not isfinite(distance) or distance < 50:
        raise ValueError("Recheck nearby shallow soundings")
    print(f"{track.length / 1852:.3f} NM, minimum area bound {min(bounds)} m, "
          f"nearest shallow sounding {distance:.1f} m")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit("Usage: agate-review.py ENC_ROOT outbound.gpx return.gpx")
    outbound, inbound = map(read_route, sys.argv[2:])
    if (not outbound or outbound != inbound[::-1] or
            outbound[0] != (-122.41116, 47.67754) or outbound[-1] != (-122.5918, 47.6006)):
        raise ValueError("Check endpoints and reverse geometry")
    charts = list(features(Path(sys.argv[1]), CELLS, ("M_COVR", "DEPARE", "SOUNDG"), EXTRA))
    for route in (outbound, inbound):
        check(route, charts)
