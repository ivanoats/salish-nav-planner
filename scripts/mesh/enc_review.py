"""Pinned NOAA ENC inputs for the GPX benchmark reviews."""

import hashlib
import json
import subprocess

from pyproj import Transformer
from shapely import make_valid, transform
from shapely.geometry import shape

MIN_DEPTH = 2.1336
MIN_HEIGHT = 53 * 0.3048
UTM = Transformer.from_crs(4326, 32610, always_xy=True)
HAZARDS = "LNDARE SLCONS UWTROC OBSTRN WRECKS PONTON MORFAC PILPNT PYLONS PIPOHD RESARE".split()


def metres(geometry):
    return transform(geometry, UTM.transform, interleaved=False)


def read_cell(root, cell, digest, required_layers):
    files = sorted((root / cell).glob(cell + ".[0-9][0-9][0-9]"))
    if hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest() != digest:
        raise ValueError(f"Missing or changed {cell}. Review the chart before updating.")
    raw = subprocess.check_output([
        "ogrinfo", "-ro", "-json", "-features", "-oo", "UPDATES=APPLY",
        "-oo", "SPLIT_MULTIPOINT=ON", str(files[0]),
    ])
    layers = {layer["name"]: layer["features"] for layer in json.loads(raw)["layers"]}
    for required in required_layers:
        if not layers.get(required):
            raise ValueError(f"Missing {cell} {required}")
    return layers


def features(root, cells, required_layers, extra=()):
    for cell, digest in cells.items():
        layers = read_cell(root, cell, digest, required_layers)
        for layer in [*HAZARDS, *extra, "M_COVR", "DEPARE", "DRGARE", "BRIDGE", "CBLOHD", "SOUNDG"]:
            for item in layers.get(layer, []):
                geom = shape(item["geometry"])
                yield cell, layer, item["properties"], geom if geom.is_valid else make_valid(geom)
