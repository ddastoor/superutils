#!/usr/bin/env python3
# The reference for the sun-POSITION part of tests/unit/solar.test.mjs: astral 3.2's azimuth and (refracted) elevation —
# an independent implementation of the NOAA solar-position algorithm — which mathcore's m_sun_pos is held to.
# Run with astral installed (a venv of its own, as the World Clock's reference):
#   python3 -m venv V && V/bin/pip install astral==3.2 && V/bin/python -I scripts/make-sunpos-reference.py
# → tests/fixtures/solar/sunpos.json
import json, os, datetime
from astral import Observer
from astral.sun import azimuth, elevation

LOCS = [
    ("Delhi", 28.6139, 77.209),
    ("London", 51.5074, -0.1278),
    ("Sydney", -33.8688, 151.2093),   # southern hemisphere
    ("Quito", -0.1807, -78.4678),     # equator
    ("Tromso", 69.6496, 18.9560),     # high latitude (polar day / night)
    ("Honolulu", 21.3069, -157.8583), # far west longitude
]
DATES = [(2026, 3, 20), (2026, 6, 21), (2026, 9, 22), (2026, 12, 21)]  # equinoxes and solstices
MINUTES = [0, 150, 300, 420, 540, 660, 720, 840, 960, 1080, 1200, 1320]  # every ~2 h of UTC

out = []
for name, lat, lon in LOCS:
    obs = Observer(latitude=lat, longitude=lon)
    for (y, mo, d) in DATES:
        for mn in MINUTES:
            dt = datetime.datetime(y, mo, d, mn // 60, mn % 60, tzinfo=datetime.timezone.utc)
            az = azimuth(obs, dt)
            el = elevation(obs, dt)  # apparent (with refraction), astral's default
            out.append({"name": name, "lat": lat, "lon": lon, "date": [y, mo, d], "minute": mn,
                        "azimuth": round(az, 4), "elevation": round(el, 4)})

dst = os.path.join(os.path.dirname(__file__), "..", "tests", "fixtures", "solar", "sunpos.json")
os.makedirs(os.path.dirname(dst), exist_ok=True)
with open(dst, "w") as f:
    json.dump({"points": out}, f, indent=0)
print("wrote", os.path.relpath(dst), "-", len(out), "points")
