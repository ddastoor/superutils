#!/usr/bin/env python3
# The reference for tests/unit/solar.test.mjs: NOAA's closed-form equation of time (the NOAA Solar Calculator
# spreadsheet formulas), implemented here independently of mathcore's m_sun (which uses astral's solar-noon algorithm),
# so the two agreeing to under a minute validates both. Self-contained (math only). → tests/fixtures/solar/reference.json
import json, math, os
from datetime import date

def jd(y, mo, d, hourUtc):
    # Julian day for a UTC date at hourUtc (fractional hours).
    if mo <= 2:
        y -= 1; mo += 12
    a = y // 100
    b = 2 - a + a // 4
    return (math.floor(365.25 * (y + 4716)) + math.floor(30.6001 * (mo + 1)) + d + b - 1524.5 + hourUtc / 24.0)

def noaa_eot_min(y, mo, d, hourUtc=12.0):
    # NOAA's equation of time in minutes (apparent - mean), evaluated at the given UTC hour.
    T = (jd(y, mo, d, hourUtc) - 2451545.0) / 36525.0
    L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360.0
    M = 357.52911 + T * (35999.05029 - 0.0001537 * T)
    e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T)
    meanObliq = 23.0 + (26.0 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60.0) / 60.0
    obliqCorr = meanObliq + 0.00256 * math.cos(math.radians(125.04 - 1934.136 * T))
    vary = math.tan(math.radians(obliqCorr / 2.0)) ** 2
    L0r, Mr = math.radians(L0), math.radians(M)
    eot = (vary * math.sin(2 * L0r) - 2 * e * math.sin(Mr) + 4 * e * vary * math.sin(Mr) * math.cos(2 * L0r)
           - 0.5 * vary * vary * math.sin(4 * L0r) - 1.25 * e * e * math.sin(2 * Mr))
    return 4.0 * math.degrees(eot)

YEAR = 2026
# the 1st and 15th of every month, plus the equation-of-time's turning points and its four zeros
dates = []
for mo in range(1, 13):
    dates += [(YEAR, mo, 1), (YEAR, mo, 15)]
dates += [(YEAR, 2, 11), (YEAR, 5, 14), (YEAR, 7, 26), (YEAR, 11, 3),
          (YEAR, 4, 15), (YEAR, 6, 13), (YEAR, 9, 1), (YEAR, 12, 25)]

eot = [{"date": [y, mo, d], "eot": round(noaa_eot_min(y, mo, d), 4)} for (y, mo, d) in dates]

# cities: the solar-noon civil time computed from the NOAA EoT (independent of m_sun), to cross-check solarDay.
cities_in = [
    {"name": "Mumbai",   "lat": 19.076,  "lon": 72.8777, "zoneOffsetMin": 330,  "date": [YEAR, 2, 11]},
    {"name": "Guwahati", "lat": 26.1445, "lon": 91.7362, "zoneOffsetMin": 330,  "date": [YEAR, 11, 3]},
    {"name": "London",   "lat": 51.5074, "lon": -0.1278, "zoneOffsetMin": 0,    "date": [YEAR, 1, 1]},
    {"name": "Sydney",   "lat": -33.8688,"lon": 151.2093,"zoneOffsetMin": 660,  "date": [YEAR, 1, 15]},
    {"name": "New York", "lat": 40.7128, "lon": -74.006, "zoneOffsetMin": -300, "date": [YEAR, 5, 14]},
]
cities = []
for c in cities_in:
    y, mo, d = c["date"]
    ev = noaa_eot_min(y, mo, d)
    solarNoonUtc = 720.0 - ev - c["lon"] * 4.0          # mean solar noon UTC minus EoT
    cities.append({**c, "eot": round(ev, 4), "solarNoonCivilMin": round(solarNoonUtc + c["zoneOffsetMin"], 3)})

out = {"year": YEAR, "eot": eot, "cities": cities}
dst = os.path.join(os.path.dirname(__file__), "..", "tests", "fixtures", "solar", "reference.json")
os.makedirs(os.path.dirname(dst), exist_ok=True)
with open(dst, "w") as f:
    json.dump(out, f, indent=1)
print("wrote", os.path.relpath(dst), "-", len(eot), "eot,", len(cities), "cities")
