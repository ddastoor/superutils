#!/usr/bin/env python3
# Reference for the True North tab's engine (geo.wasm's g_declination): pygeomag — the faithful Python port of NOAA's
# geomag70, with the official WMM-2025 coefficients — so geo.wasm's declination / inclination / field must match it.
# Writes tests/fixtures/wmm/reference.json. Needs: pip install pygeomag
import json, os
from pygeomag import GeoMag

gm = GeoMag()  # the bundled WMM_2025.COF (epoch 2025.0)
LATS = [-89.9, -80, -60, -33.9, -10, 0, 8.4, 12.97, 19.07, 28.6139, 45, 51.5, 60, 72, 85, 89.9]
LONS = [-170, -122.35, -75, -43.2, 0, 10, 37.6, 72.82, 77.209, 100, 139.7, 151.2, 179.9]
YEARS = [2025.0, 2026.0, 2027.5, 2030.0]
rows = []
for yr in YEARS:
    for la in LATS:
        for lo in LONS:
            r = gm.calculate(glat=la, glon=lo, alt=0, time=yr, allow_date_outside_lifespan=True)
            rows.append({'lat': la, 'lon': lo, 'year': yr,
                         'd': r.d, 'i': r.i, 'f': r.f, 'h': r.h})

dst = os.path.join(os.path.dirname(__file__), '..', 'tests', 'fixtures', 'wmm', 'reference.json')
os.makedirs(os.path.dirname(dst), exist_ok=True)
json.dump({'model': 'WMM-2025', 'epoch': 2025.0, 'rows': rows}, open(dst, 'w'), indent=0)
print('wrote', os.path.relpath(dst), '-', len(rows), 'points')
