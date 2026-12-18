#!/usr/bin/env python3
"""Fixtures for the Stock Counter (#141) e2e suite (tests/e2e/stockcount.e2e.mjs).

Real QR codes bearing realistic product (EAN-like) codes — zxing reads QR just as it reads a shop's barcode, so the
counting flow is tested with genuinely scannable codes. Writes:
  one.png    — one QR (code A), for the live fake camera and a single-photo scan
  shelf.png  — three QR codes (A, B, C) on one picture, for "scan a photo of a shelf" (3 distinct → each +1)
  catalogue.csv — barcode,name for A/B/C, so known codes show their name (and "list every item at 0" lists all three)
  truth.json — the codes and names the suite checks against
Needs: pip install segno pillow.  Run: python3 scripts/make-stock-fixtures.py
"""
import json, os, segno
from PIL import Image

HERE = os.path.dirname(__file__)
OUT = os.path.join(HERE, '..', 'tests', 'fixtures', 'stock')
os.makedirs(OUT, exist_ok=True)

PRODUCTS = [
    ('8901030865278', 'Parle-G Biscuits 70g'),
    ('8904004400142', 'Tata Salt 1kg'),
    ('8901058000177', 'Maggi Noodles 70g'),
]
A, B, C = (p[0] for p in PRODUCTS)


def qr_img(text, scale=8, border=4):
    path = os.path.join(OUT, '_tmp.png')
    segno.make(text, error='m', micro=False).save(path, scale=scale, border=border)
    img = Image.open(path).convert('RGB')
    os.remove(path)
    return img


# one QR on white — the live camera and a single scan
one = qr_img(A)
pad = Image.new('RGB', (one.width + 120, one.height + 120), '#ffffff')
pad.paste(one, (60, 60))
pad.save(os.path.join(OUT, 'one.png'))

# three QR codes side by side on a "shelf" — scan a photo
imgs = [qr_img(code, scale=6) for code, _ in PRODUCTS]
gap, m = 70, 50
W = sum(i.width for i in imgs) + gap * (len(imgs) - 1) + 2 * m
H = max(i.height for i in imgs) + 2 * m
shelf = Image.new('RGB', (W, H), '#f3f3f3')
x = m
for i in imgs:
    shelf.paste(i, (x, m))
    x += i.width + gap
shelf.save(os.path.join(OUT, 'shelf.png'))

with open(os.path.join(OUT, 'catalogue.csv'), 'w', newline='') as f:
    f.write('barcode,name\n')
    for code, name in PRODUCTS:
        f.write(f'{code},{name}\n')

with open(os.path.join(OUT, 'truth.json'), 'w') as f:
    json.dump({
        'made_by': 'scripts/make-stock-fixtures.py (segno QR + Pillow)',
        'products': {code: name for code, name in PRODUCTS},
        'one': A,
        'shelf': [A, B, C],
    }, f, indent=1)

print('wrote', os.listdir(OUT))
