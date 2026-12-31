"""Compare a planner GPX batch with OpenCPN's export of the same selection."""
from math import asin, cos, hypot, isfinite, radians, sin
from pathlib import Path
import sys
from xml.etree import ElementTree as ET


def routes(path):
    root = ET.parse(path).getroot()
    result = []
    for route in root.findall("{*}rte"):
        points = []
        for point in route.findall("{*}rtept"):
            lat, lon = float(point.attrib["lat"]), float(point.attrib["lon"])
            if not (isfinite(lat) and isfinite(lon) and abs(lat) <= 90 and abs(lon) <= 180):
                raise ValueError(f"Invalid coordinate in {path}")
            points.append((radians(lat), radians(lon), point.findtext("{*}name")))
        if len(points) < 2:
            raise ValueError(f"Missing route points in {path}")
        result.append((route.findtext("{*}name"), points))
    if not result:
        raise ValueError(f"No routes in {path}")
    return result


def compare(before, after):
    original, exported = routes(before), routes(after)
    worst = 0.0
    for (name, points), (label, saved) in zip(original, exported, strict=True):
        if not name or name != label:
            raise ValueError(f"Route name or order changed: {name!r} -> {label!r}")
        for i, ((x, y, stop), (a, b, actual)) in enumerate(zip(points, saved, strict=True), 1):
            if stop and stop != actual:
                raise ValueError(f"{name} point {i}: expected {stop!r}, got {actual!r}")
            chord = hypot(sin((x - a) / 2), (cos(x) * cos(a)) ** 0.5 * sin((y - b) / 2))
            distance = 2 * 6371008.8 * asin(min(1, chord))
            if distance > 1:
                raise ValueError(f"{name} point {i}: moved {distance:.3f} m")
            worst = max(worst, distance)
    print(f"{len(original)} routes, {sum(len(p) for _, p in original)} ordered points, "
          f"maximum displacement {worst:.6f} m")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: python3 scripts/compare-gpx.py original.gpx re-export.gpx")
    compare(Path(sys.argv[1]), Path(sys.argv[2]))
