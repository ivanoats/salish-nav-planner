"""Review one-day Swinomish GPX files against six NOAA cells (GDAL, Shapely 2, pyproj)."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from xml.etree import ElementTree

from pyproj import Transformer
from shapely import LineString, Point, box, make_valid, transform, union_all
from shapely.geometry import shape

# Edition 1, update 0. Check all numbered files so that an update forces review.
CELLS = {
    "US5SEAOH": "025fcb4b67759ba83bf3d4f807ea78c34e44912c8e18c8061e8e911cc086dccd",
    "US5SEAOI": "0cc5031dc7912b5926d2dabf38ce220d5b8b800a91215ab75d9874bf718ac531",
    "US5SEAOJ": "43077e34caa9ed862d674345db6a63e26fdb7dc5a4f3037e51be17db3a061a01",
    "US5SEAPI": "b1dafc91002864272610c37d14411c42a2a14ffc8bc106b5aa8b4644b23f5921",
    "US5SEAPJ": "e39ee97e2d229239e1985fd6e40d7cad89463e6d0052901c9f7c9257644dce1a",
    "US5SEAQJ": "d19b32e19ffae8f333722cf314ffabb1a500881bdfc891af76e9beb005148697",
}
MIN_DEPTH = 2.1336
MIN_HEIGHT = 53 * 0.3048
UTM = Transformer.from_crs(4326, 32610, always_xy=True)
HAZARDS = "LNDARE SLCONS UWTROC OBSTRN WRECKS PONTON MORFAC PILPNT PYLONS PIPOHD RESARE".split()


def metres(geometry):
    return transform(geometry, UTM.transform, interleaved=False)


def features(root):
    for cell, digest in CELLS.items():
        files = sorted((root / cell).glob(cell + ".[0-9][0-9][0-9]"))
        if hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest() != digest:
            raise ValueError(f"Missing or changed {cell}. Review the chart before updating.")
        raw = subprocess.check_output([
            "ogrinfo", "-ro", "-json", "-features", "-oo", "UPDATES=APPLY",
            "-oo", "SPLIT_MULTIPOINT=ON", str(files[0]),
        ])
        layers = {layer["name"]: layer["features"] for layer in json.loads(raw)["layers"]}
        for required in ["M_COVR", "LNDARE", "DEPARE", "SOUNDG", "SLCONS"]:
            if not layers.get(required):
                raise ValueError(f"Missing {cell} {required}")
        for layer in [*HAZARDS, "M_COVR", "DEPARE", "DRGARE", "BRIDGE", "CBLOHD", "SOUNDG"]:
            for item in layers.get(layer, []):
                geom = shape(item["geometry"])
                yield cell, layer, item["properties"], geom if geom.is_valid else make_valid(geom)


def check(path, charts):
    routes = ElementTree.parse(path).findall("{*}rte")
    if len(routes) != 1:
        raise ValueError("Expected one route")
    points = [(float(p.attrib["lon"]), float(p.attrib["lat"])) for p in routes[0].findall("{*}rtept")]
    if len(points) != 34:
        raise ValueError("Recheck the number of route points")
    returning = points[0] == (-122.6495, 48.277)
    if returning:
        points.reverse()
    if points[0] != (-122.4969, 48.40072) or points[-1] != (-122.6495, 48.277):
        raise ValueError("Review the endpoints")
    line = LineString(points)
    track = metres(line)
    print(path, len(points), "points,", round(track.length / 1852, 3), "NM")
    covered, deep, dredged, uncertain, spans, shoals = [], [], [], [], [], []
    for cell, layer, props, geom in charts:
        if layer == "SOUNDG":
            if not isinstance(geom, Point) or not geom.has_z:
                raise ValueError("Missing sounding depth")
            if geom.z < MIN_DEPTH:
                shoals.append(geom)
            continue
        if not line.intersects(geom):
            continue
        hit = line.intersection(geom)
        if layer == "M_COVR" and props["CATCOV"] == 1:
            covered.append(geom)
        elif layer in ("BRIDGE", "CBLOHD"):
            if props.get("VERCLR", 0) < MIN_HEIGHT:
                raise ValueError(f"Check {layer} clearance in {cell}")
            spans.append((layer, props["VERCLR"]))
        elif layer in ("DEPARE", "DRGARE") and geom.area:
            if props.get("DRVAL1", -1) >= MIN_DEPTH:
                deep.append(geom)
                if layer == "DRGARE":
                    dredged.append(geom)
            elif (cell == "US5SEAPI" and props["LNAM"] == "022620963017BCA6"
                  and box(-122.5551, 48.3614, -122.5545, 48.3618).covers(hit)):
                uncertain.append(geom)
            else:
                raise ValueError(f"Unreviewed depth in {cell} {props['LNAM']}")
        else:
            raise ValueError(f"Check {cell} {layer} {props['LNAM']}")
    if sorted(spans) != [("BRIDGE", 22.8), ("CBLOHD", 27.7), ("CBLOHD", 27.7)]:
        raise ValueError(f"Unexpected crossings: {spans}")
    if not union_all(covered).covers(line):
        raise ValueError("Chart coverage gap")
    if not LineString(points[:19]).within(union_all(dredged)) or points[18] != (-122.55462, 48.36163):
        raise ValueError("Outside the dredged channel before its western limit")
    distance = track.distance(metres(union_all(shoals)))
    if not distance > 0:
        raise ValueError("Shallow sounding on line or no sounding data")
    gap = line.difference(union_all(deep))
    if not union_all(uncertain).covers(gap) or not 0 < metres(gap).length < 30:
        raise ValueError(f"Depth coverage changed: {gap}")
    print("Crossings", spans, "nearest shallow sounding (m)", round(distance, 1))
    print("OPEN: 1.8–3.6 m depth band for", round(metres(gap).length, 1), "m", gap)
    return returning, points


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit("Usage: swinomish-review.py ENC_ROOT outbound.gpx return.gpx")
    charts = list(features(Path(sys.argv[1])))
    outbound, inbound = [check(path, charts) for path in sys.argv[2:]]
    if outbound[0] or not inbound[0] or outbound[1] != inbound[1]:
        raise ValueError("Expected the same geometry in opposite directions")
