"""Review one-day Swinomish GPX files against six NOAA cells (GDAL, Shapely 2, pyproj)."""
from hashlib import file_digest
from math import isfinite
from pathlib import Path
import sys
from xml.etree import ElementTree
from zipfile import ZipFile

import numpy as np
from pyproj import Transformer
from shapely import LineString, Point, box, buffer, dwithin, points as make_points, transform, union_all

from enc_review import MIN_DEPTH, MIN_HEIGHT, features, metres

# Edition 1, update 0. Check all numbered files so that an update forces review.
CELLS = {
    "US5SEAOH": "025fcb4b67759ba83bf3d4f807ea78c34e44912c8e18c8061e8e911cc086dccd",
    "US5SEAOI": "0cc5031dc7912b5926d2dabf38ce220d5b8b800a91215ab75d9874bf718ac531",
    "US5SEAOJ": "43077e34caa9ed862d674345db6a63e26fdb7dc5a4f3037e51be17db3a061a01",
    "US5SEAPI": "b1dafc91002864272610c37d14411c42a2a14ffc8bc106b5aa8b4644b23f5921",
    "US5SEAPJ": "e39ee97e2d229239e1985fd6e40d7cad89463e6d0052901c9f7c9257644dce1a",
    "US5SEAQJ": "d19b32e19ffae8f333722cf314ffabb1a500881bdfc891af76e9beb005148697",
}
REQUIRED = ("M_COVR", "LNDARE", "DEPARE", "SOUNDG", "SLCONS")


# Seattle District eHydro condition surveys. Pin the complete archives,
# including the metadata defining depth units and horizontal/vertical datums.
SURVEYS = {
    "SW_01_SWC_20250226_CS_E_6_3_378": "8f568a614b53b8c08046aec7ba1484b40de83b9a98fcaf8170c993bd8832b7ae",
    "SW_01_SWC_20260312_CS_E_6_3_379": "121eaab70f36214977a4e9513c6e82e8065aac2618f78c3a071a5614e9868309",
}


def check_samples(track, samples):
    if not np.isfinite(samples).all():
        raise ValueError("Invalid sounding")
    # A round-ended 10 ft search distance includes points beyond both ends.
    nearby = samples[dwithin(make_points(samples[:, :2]), track, 10)]
    # Test proximity over the entire line, without interpolating depths.
    if not len(nearby) or not union_all(buffer(make_points(nearby[:, :2]), 2)).covers(track):
        raise ValueError("Survey sampling gap over the south entrance")
    minimum = nearby[:, 2].min()
    if minimum * (1200 / 3937) < MIN_DEPTH:
        raise ValueError(f"Review shallow sounding: {minimum} ft MLLW")
    return len(nearby), minimum


def check_surveys(directory, gap):
    # NAD83(2011) Washington North, US survey feet, per the XYZ metadata.
    project = Transformer.from_crs(4326, 6597, always_xy=True)
    track = transform(gap, project.transform, interleaved=False)
    for name, digest in SURVEYS.items():
        path = directory / f"CENWS_DIS_{name}.ZIP"
        with path.open("rb") as source:
            if file_digest(source, "sha256").hexdigest() != digest:
                raise ValueError(f"Survey changed: {path}")
        with ZipFile(path) as archive, archive.open(f"{name}_A.XYZ") as raw:
            samples = np.loadtxt(raw)
        # Restrict geometry allocation to a box enclosing the search area.
        left, bottom, right, top = track.bounds
        x, y, _ = samples.T
        local = samples[(x >= left - 10) & (x <= right + 10) &
                        (y >= bottom - 10) & (y <= top + 10)]
        count, minimum = check_samples(track, local)
        print(name, count, "soundings within 10 ft, minimum (ft MLLW)", minimum)


def read_route(path):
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
    return returning, points


class ChartReview:
    def __init__(self, line):
        self.line = line
        self.covered = []
        self.deep = []
        self.dredged = []
        self.uncertain = []
        self.spans = []
        self.shoals = []

    def add_depth(self, cell, layer, props, geom):
        if props.get("DRVAL1", -1) >= MIN_DEPTH:
            self.deep.append(geom)
            if layer == "DRGARE":
                self.dredged.append(geom)
            return

        # Only the documented south entrance interval may remain open.
        if (cell == "US5SEAPI" and props["LNAM"] == "022620963017BCA6"
                and box(-122.5551, 48.3614, -122.5545, 48.3618).covers(self.line.intersection(geom))):
            self.uncertain.append(geom)
            return
        raise ValueError(f"Unreviewed depth in {cell} {props['LNAM']}")

    def add_sounding(self, geom):
        if not isinstance(geom, Point) or not geom.has_z or not isfinite(geom.z):
            raise ValueError("Missing sounding depth")
        if geom.z < MIN_DEPTH:
            self.shoals.append(geom)

    def inspect(self, cell, layer, props, geom):
        if layer == "SOUNDG":
            self.add_sounding(geom)
        elif not self.line.intersects(geom):
            return
        elif layer == "M_COVR" and props["CATCOV"] == 1:
            self.covered.append(geom)
        elif layer in ("BRIDGE", "CBLOHD"):
            if props.get("VERCLR", 0) < MIN_HEIGHT:
                raise ValueError(f"Check {layer} clearance in {cell}")
            self.spans.append((layer, props["VERCLR"]))
        elif layer in ("DEPARE", "DRGARE") and geom.area:
            self.add_depth(cell, layer, props, geom)
        else:
            raise ValueError(f"Check {cell} {layer} {props['LNAM']}")

    def check_coverage(self, points):
        if sorted(self.spans) != [("BRIDGE", 22.8), ("CBLOHD", 27.7), ("CBLOHD", 27.7)]:
            raise ValueError(f"Unexpected crossings: {self.spans}")
        if not union_all(self.covered).covers(self.line):
            raise ValueError("Chart coverage gap")
        if points[18] != (-122.55462, 48.36163) or not LineString(points[:19]).within(union_all(self.dredged)):
            raise ValueError("Outside the dredged channel before its western limit")

        distance = metres(self.line).distance(metres(union_all(self.shoals)))
        if not isfinite(distance) or distance <= 0:
            raise ValueError("Shallow sounding on line or no sounding data")
        gap = self.line.difference(union_all(self.deep))
        length = metres(gap).length
        if not union_all(self.uncertain).covers(gap) or not 0 < length < 30:
            raise ValueError(f"Depth coverage changed: {gap}")
        print("Crossings", self.spans, "nearest shallow sounding (m)", round(distance, 1))
        print("NOAA only: 1.8–3.6 m depth band for", round(length, 1), "m", gap)
        return gap


def check(path, charts):
    returning, points = read_route(path)
    line = LineString(points)
    print(path, len(points), "points,", round(metres(line).length / 1852, 3), "NM")
    review = ChartReview(line)
    for feature in charts:
        review.inspect(*feature)
    return returning, points, review.check_coverage(points)


if __name__ == "__main__":
    if len(sys.argv) not in (4, 5):
        raise SystemExit("Usage: swinomish-review.py ENC_ROOT outbound.gpx return.gpx [survey_directory]")
    charts = list(features(Path(sys.argv[1]), CELLS, REQUIRED))
    outbound, inbound = [check(path, charts) for path in sys.argv[2:4]]
    if outbound[0] or not inbound[0] or outbound[1] != inbound[1]:
        raise ValueError("Expected the same geometry in opposite directions")
    if len(sys.argv) == 5:
        check_surveys(Path(sys.argv[4]), outbound[2])
    else:
        print("OPEN: USACE soundings not checked")
