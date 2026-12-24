"""Rebuild the offline #53 depth fixture from extracted NOAA S-57 cells.

Run from the repository root with the ENC_ROOT directory as the argument.
Requires ogr2ogr and Shapely 2. No planner code or mesh data is read.
"""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

from shapely import make_valid, normalize, set_precision, union_all
from shapely.geometry import box, mapping, shape

# SHA-256 of each .000 followed by its numbered updates in order.
CELLS = {
    "US5SEARI": "2117d4c0f9aca52ca7fbdc819ee0bb1093ee950bfa935f270dd05eabe5602bc1",
    "US5SEARJ": "9f04029503659feefa1c678546ad77079814683e37b82b41d38e5d226b9f90d1",
    "US5SEASI": "f3738fa342176934ebc61c716fb87f894c0df47db90a79d5ef29aa319e91c8d3",
    "US5WA1IQ": "587775e4f7980926d96fc1a2b472f39966a3f3b45ba1c10a64d26d46eb6b4e8e",
    "US5WA1JQ": "82eb21cc0559cdddd52e9b5627780d9d4588f60c9d8210e2cb05925744b95aff",
    "US5WA1JR": "6bd0338fd6a54de76f5195eaa1fa17e577b6c5fb795fd452b88a627c3ca5afaf",
    "US5WA1KR": "25441987fac337760d8de616d9cc32e638e8d15f6eca375c96be3d53ed495f9f",
    "US4WA1JJ": "a0c6832da2dabe600854818d74f6dffee0683a0472af2a50b0bc43163ac9685c",
}
CONTROL_IDS = {
    "02260384B17ABCA6", "0226371E44D8BCA6", "0226B95E1B62A2D0", "0226E5EC9D01A2D0",
}
PADILLA = box(-122.565, 48.512, -122.533, 48.566)
REVIEW = union_all([
    box(-122.597, 48.51, -122.552, 48.55),
    box(-122.59, 48.55, -122.55, 48.70),
    box(-122.56, 48.68, -122.505, 48.753),
])
MIN_METRES = 2.1336  # 5 ft draft plus 2 ft under-keel margin
OUTPUT = Path("src/application/__tests__/fixtures/anacortes-bellingham-depths.geojson")


def read_layer(base, name):
    raw = subprocess.check_output([
        "ogr2ogr", "-f", "GeoJSON", "/vsistdout/", str(base), name,
        "-oo", "UPDATES=APPLY", "-lco", "COORDINATE_PRECISION=8",
    ])
    for item in json.loads(raw)["features"]:
        geom = shape(item["geometry"])
        if geom.area:
            yield item["properties"], make_valid(geom) if not geom.is_valid else geom


def feature(properties, geom):
    geom = normalize(set_precision(geom, 1e-7))
    if geom.is_empty or not geom.is_valid:
        raise ValueError(f"Invalid fixture geometry for {properties}")
    return {"type": "Feature", "properties": properties, "geometry": mapping(geom)}


def build(root):
    controls, deep, excluded, harbour_coverage = [], [], [], []
    for cell, digest in CELLS.items():
        files = sorted((root / cell).glob(cell + ".[0-9][0-9][0-9]"))
        if hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest() != digest:
            raise ValueError(f"{cell} missing or changed. Review the new chart before updating.")
        base = files[0]
        coverage = list(read_layer(base, "M_COVR"))
        area = union_all([g for p, g in coverage if p["CATCOV"] == 1]).difference(
            union_all([g for p, g in coverage if p["CATCOV"] == 2])
        )
        # The smaller-scale cell supplies only gap controls for the old route.
        if cell.startswith("US5"):
            harbour_coverage.append(area)
        else:
            area = area.difference(union_all(harbour_coverage))
        layers = subprocess.check_output(["ogrinfo", "-ro", "-so", str(base)], text=True)
        for name in ["DEPARE", "DRGARE"]:
            if name == "DRGARE" and name not in layers:
                continue
            for p, geom in read_layer(base, name):
                if p["LNAM"] in CONTROL_IDS:
                    props = {k: p[k] for k in ["LNAM", "DRVAL1", "DRVAL2"]}
                    controls.append(feature({"cell": cell, **props}, geom.intersection(area).intersection(PADILLA)))
                if cell.startswith("US5") and geom.intersects(REVIEW):
                    low = p.get("DRVAL1")
                    bucket = deep if low is not None and low >= MIN_METRES else excluded
                    bucket.append(geom.intersection(area).intersection(REVIEW))

    if {f["properties"]["LNAM"] for f in controls} != CONTROL_IDS:
        raise ValueError("Missing original shallow or drying areas")
    mask = union_all(deep).difference(union_all(excluded))
    return [*controls, feature({"minMetres": MIN_METRES}, mask)]


if __name__ == "__main__":
    rows = [json.dumps(f, separators=(",", ":")) for f in build(Path(sys.argv[1]))]
    OUTPUT.write_text('{"type":"FeatureCollection","name":"depths","features":[\n'
                      + ",\n".join(rows) + "\n]}\n", encoding="utf-8")
