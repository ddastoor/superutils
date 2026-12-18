#!/usr/bin/env python3
# Reference for the Field Area by Walking tab's engine (geo.wasm's g_poly_*): GeographicLib's PolygonArea on WGS-84 —
# the same library (Charles Karney's), the Python original of the C that geo.wasm compiles, so geo.wasm must match it to
# the sub-millimetre. Writes tests/fixtures/fieldarea/reference.json. Needs: pip install geographiclib
import json, math, os
from geographiclib.geodesic import Geodesic

G = Geodesic.WGS84

def rect(lat0, lon0, w, h):
    """Corners of a w (east-west) x h (north-south) metre rectangle centred at (lat0, lon0), anticlockwise."""
    dlat = (h / 2) / 111320.0
    dlon = (w / 2) / (111320.0 * math.cos(math.radians(lat0)))
    return [(lat0 - dlat, lon0 - dlon), (lat0 - dlat, lon0 + dlon),
            (lat0 + dlat, lon0 + dlon), (lat0 + dlat, lon0 - dlon)]

FIELDS = {
    'square-100m-equator': rect(0.0, 0.0, 100, 100),
    'square-100m-delhi': rect(28.6139, 77.2090, 100, 100),
    'square-100m-60N': rect(60.0, 10.0, 100, 100),
    'acre-rect-64x63-delhi': rect(28.6, 77.2, 63.615, 63.615),           # ~1 acre
    'farm-400x300-punjab': rect(30.9, 75.85, 400, 300),                   # ~29.6 acres
    'triangle-pune': [(18.52, 73.85), (18.52, 73.853), (18.523, 73.8515)],
    'l-shape-field': [(12.97, 77.59), (12.97, 77.593), (12.9715, 77.593),
                      (12.9715, 77.5915), (12.973, 77.5915), (12.973, 77.59)],
    'big-estate-1km': rect(26.9, 75.8, 1000, 800),                        # ~198 acres
    'narrow-strip-500x20': rect(22.57, 88.36, 500, 20),                   # a long thin plot
}

out = {'fields': {}}
for name, pts in FIELDS.items():
    p = G.Polygon()
    for la, lo in pts:
        p.AddPoint(la, lo)
    n, perim, area = p.Compute()
    out['fields'][name] = {'points': [[la, lo] for la, lo in pts], 'n': n,
                           'area': abs(area), 'perimeter': perim}

dst = os.path.join(os.path.dirname(__file__), '..', 'tests', 'fixtures', 'fieldarea', 'reference.json')
os.makedirs(os.path.dirname(dst), exist_ok=True)
with open(dst, 'w') as f:
    json.dump(out, f, indent=1)
print('wrote', os.path.relpath(dst), '-', len(out['fields']), 'fields')
for name, d in out['fields'].items():
    print(f"  {name}: {d['area']:.4f} m2 ({d['area']/4046.8564224:.4f} acre), perim {d['perimeter']:.3f} m")
