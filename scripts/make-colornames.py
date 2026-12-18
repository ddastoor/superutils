#!/usr/bin/env python3
"""Build src/lib/colornames.json for the Colour Picker & Namer tab (potentials #122).

Two public, open sources, merged and de-duplicated by name (case-insensitive):
  - the xkcd colour survey (949 names) — Randall Munroe placed the survey results
    in the public domain ("I'm putting all of the raw survey data into the public
    domain", xkcd colour survey results, 2010);
  - the CSS/HTML extended colour keywords (148 names) — the CSS Color specification
    (W3C), a standard; the keyword list carries no copyright claim.

Both are read from matplotlib's bundled tables (matplotlib._color_data: XKCD_COLORS,
CSS4_COLORS) so the generator needs no network:
    python3 -m venv V && V/bin/pip install matplotlib && V/bin/python -I scripts/make-colornames.py

Each entry keeps its display name, its hex (rrggbb, lower case) and its OKLab
coordinates (L in 0..1, a, b native) precomputed here, so the tab does no
colour-conversion loop at load — the only runtime conversion is the one picked
pixel (mathcore's m_color), and the nearest-name search is a plain argmin over
this table's OKLab (a few thousand entries, one pick: TS glue, CLAUDE.md §3a).

OKLab uses exactly the constants of mathcore's m_color op 2.
"""
import json, math, os, sys

OUT = os.path.join(os.path.dirname(__file__), "..", "src", "lib", "colornames.json")


def srgb_to_linear(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def oklab(r, g, b):
    R, G, B = srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b)
    l = (0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B) ** (1 / 3)
    m = (0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B) ** (1 / 3)
    s = (0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B) ** (1 / 3)
    L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
    A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
    Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
    return L, A, Bb


def main():
    try:
        import matplotlib._color_data as cd
    except Exception:
        sys.exit("Need matplotlib (one-off): python3 -m venv V && V/bin/pip install matplotlib && "
                 "V/bin/python -I scripts/make-colornames.py")

    # name (display) -> hex. CSS keywords first (canonical single words), then the
    # xkcd everyday phrases; a name already taken keeps the first (CSS) value.
    entries = {}  # lower-name -> (display, hexlower)
    css = cd.CSS4_COLORS  # {name: '#rrggbb'}
    for name, hexv in sorted(css.items()):
        entries.setdefault(name.lower(), (name, hexv.lstrip("#").lower()))
    for key, hexv in sorted(cd.XKCD_COLORS.items()):
        name = key.split(":", 1)[1] if ":" in key else key  # drop the 'xkcd:' prefix
        entries.setdefault(name.lower(), (name, hexv.lstrip("#").lower()))

    names, hexes, lab = [], [], []
    for _, (display, hx) in sorted(entries.items(), key=lambda kv: kv[1][0]):
        r, g, b = int(hx[0:2], 16), int(hx[2:4], 16), int(hx[4:6], 16)
        L, A, Bb = oklab(r, g, b)
        names.append(display)
        hexes.append(hx)
        lab.append(round(L, 4))
        lab.append(round(A, 4))
        lab.append(round(Bb, 4))

    data = {"names": names, "hex": "".join(hexes), "lab": lab,
            "note": "xkcd colour survey (public domain) + CSS Color keywords (W3C). OKLab L(0..1),a,b."}
    with open(OUT, "w") as f:
        json.dump(data, f, separators=(",", ":"))
    sz = os.path.getsize(OUT)
    print(f"wrote {len(names)} colour names to {os.path.relpath(OUT)} ({sz/1024:.1f} KB)")


if __name__ == "__main__":
    main()
