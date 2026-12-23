#!/usr/bin/env python3
"""Tileable terrain detail textures (grass + dirt albedo) for the God Wars terrain shader.

The old grass_albedo.jpg was a near-white flat image (std ~5/255), so from any distance the meadow
was a single lime colour. These are painted procedurally: blade strokes over dark gaps with clump
and hue variation (grass), pebbles + cracks + damp patches (dirt). The terrain vertex colour still
tints them, so they are kept close to neutral and bright on average.

  python3 tools/gen_terrain_textures.py            # writes assets/textures/{,512/}{grass,dirt}_albedo.jpg
  python3 tools/gen_terrain_textures.py --preview out.jpg
"""
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'textures')
S = 1024          # output size
SS = 2048         # supersampled paint size
rng = np.random.default_rng(1337)


def pnoise(n, freq_lo, freq_hi, seed):
    """Periodic (tileable) band-limited noise in [0,1] via FFT filtering of white noise."""
    r = np.random.default_rng(seed)
    w = r.standard_normal((n, n))
    f = np.fft.fft2(w)
    ky = np.fft.fftfreq(n)[:, None] * n
    kx = np.fft.fftfreq(n)[None, :] * n
    k = np.sqrt(kx * kx + ky * ky)
    band = (k >= freq_lo) & (k <= freq_hi)
    amp = np.where(band, 1.0 / np.maximum(k, 1.0), 0.0)
    out = np.real(np.fft.ifft2(f * amp))
    out -= out.min()
    return out / max(out.max(), 1e-9)


def wrap_draw(draw, pts_fn, n):
    """Draw a primitive and its 8 wrapped copies so the texture tiles seamlessly."""
    for ox in (-n, 0, n):
        for oy in (-n, 0, n):
            pts_fn(draw, ox, oy)


def grass():
    n = SS
    clump = pnoise(n, 2, 9, 11)          # big clumps / patches
    mid = pnoise(n, 10, 40, 12)
    hue = pnoise(n, 3, 12, 13)
    # dark soil/shadow between blades
    base = np.zeros((n, n, 3))
    g = 0.34 + 0.12 * clump + 0.05 * mid
    base[..., 0] = g * 0.86
    base[..., 1] = g * 1.0
    base[..., 2] = g * 0.72
    img = Image.fromarray(np.clip(base * 255, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(img)
    blades = 52000
    for _ in range(blades):
        x, y = rng.uniform(0, n), rng.uniform(0, n)
        ci = clump[int(y) % n, int(x) % n]
        hi = hue[int(y) % n, int(x) % n]
        if rng.random() > 0.55 + 0.45 * ci:   # sparser blades outside clumps -> gaps read as depth
            continue
        L = rng.uniform(26, 70)
        a = rng.uniform(0, math.pi * 2)
        bend = rng.uniform(-0.5, 0.5)
        w = int(rng.integers(3, 7))
        # lightness: tips catch the sun, older blades darker; hue drifts dry-yellow <-> lush-blue
        lum = rng.uniform(0.62, 1.0) * (0.85 + 0.15 * ci)
        dry = hi * rng.uniform(0.6, 1.0)
        col = (lum * (0.92 + 0.12 * dry), lum * 1.0, lum * (0.78 - 0.22 * dry))
        base_col = tuple(c * 0.62 for c in col)
        segs = 4
        pts = []
        for s in range(segs + 1):
            t = s / segs
            aa = a + bend * t * t
            pts.append((x + math.cos(aa) * L * t, y + math.sin(aa) * L * t))
        for s in range(segs):
            t = (s + 0.5) / segs
            c = tuple(int(255 * min(1.0, base_col[k] + (col[k] - base_col[k]) * t)) for k in range(3))
            ww = max(1, int(round(w * (1.0 - 0.7 * t))))
            p0, p1 = pts[s], pts[s + 1]
            wrap_draw(d, lambda dd, ox, oy: dd.line([(p0[0] + ox, p0[1] + oy), (p1[0] + ox, p1[1] + oy)], fill=c, width=ww), n)
    # a few tiny clover / flower specks
    for _ in range(900):
        x, y = rng.uniform(0, n), rng.uniform(0, n)
        r = rng.uniform(2.5, 5)
        c = (232, 226, 170) if rng.random() < 0.6 else (238, 238, 232)
        wrap_draw(d, lambda dd, ox, oy: dd.ellipse([x - r + ox, y - r + oy, x + r + ox, y + r + oy], fill=c), n)
    img = img.filter(ImageFilter.GaussianBlur(0.6)).resize((S, S), Image.Resampling.LANCZOS)
    a = np.asarray(img).astype(np.float64) / 255.0
    # normalize: mean luminance ~0.80, neutral-ish average so the vertex tint keeps the biome colour
    mean = a.reshape(-1, 3).mean(0)
    target = np.array([0.80, 0.82, 0.72])
    a = a * (target / mean)
    return np.clip(a, 0, 1)


def dirt():
    n = SS
    lo = pnoise(n, 2, 8, 21)
    mid = pnoise(n, 8, 48, 22)
    hi = pnoise(n, 48, 300, 23)
    lum = 0.50 + 0.16 * (lo - 0.5) + 0.14 * (mid - 0.5) + 0.12 * (hi - 0.5)
    base = np.stack([lum * 1.0, lum * 0.9, lum * 0.78], -1)
    img = Image.fromarray(np.clip(base * 255, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(img)
    # cracks: random walks, dark
    for _ in range(70):
        x, y = rng.uniform(0, n), rng.uniform(0, n)
        a = rng.uniform(0, math.pi * 2)
        for _s in range(int(rng.integers(8, 26))):
            a += rng.uniform(-0.7, 0.7)
            l = rng.uniform(10, 30)
            x2, y2 = x + math.cos(a) * l, y + math.sin(a) * l
            c = tuple(int(v) for v in (70, 58, 46))
            wrap_draw(d, lambda dd, ox, oy: dd.line([(x + ox, y + oy), (x2 + ox, y2 + oy)], fill=c, width=int(rng.integers(2, 4))), n)
            x, y = x2, y2
    # pebbles: shaded ellipses (light top-left rim, dark contact shadow)
    for _ in range(1100):
        x, y = rng.uniform(0, n), rng.uniform(0, n)
        r = rng.uniform(2.5, 9) * (1.8 if rng.random() < 0.06 else 1.0)
        tone = rng.uniform(0.42, 0.78)
        base_c = np.array([tone * 1.0, tone * 0.95, tone * 0.88]) * 205
        sh = tuple(int(v) for v in base_c * 0.35)
        bc = tuple(int(v) for v in base_c)
        hc = tuple(int(min(255, v * 1.22)) for v in base_c)
        wrap_draw(d, lambda dd, ox, oy: dd.ellipse([x - r + ox + r * 0.25, y - r * 0.8 + oy + r * 0.3, x + r + ox + r * 0.25, y + r * 0.8 + oy + r * 0.3], fill=sh), n)
        wrap_draw(d, lambda dd, ox, oy: dd.ellipse([x - r + ox, y - r * 0.8 + oy, x + r + ox, y + r * 0.8 + oy], fill=bc), n)
        wrap_draw(d, lambda dd, ox, oy: dd.ellipse([x - r * 0.6 + ox, y - r * 0.6 + oy, x + r * 0.1 + ox, y + oy], fill=hc), n)
    img = img.filter(ImageFilter.GaussianBlur(0.7)).resize((S, S), Image.Resampling.LANCZOS)
    a = np.asarray(img).astype(np.float64) / 255.0
    mean = a.reshape(-1, 3).mean(0)
    target = np.array([151.7, 136.2, 117.6]) / 255.0   # keep the old average colour
    return np.clip(a * (target / mean), 0, 1)


def save(arr, name):
    im = Image.fromarray((arr * 255).astype(np.uint8))
    im.save(os.path.join(ROOT, name), quality=88)
    im.resize((512, 512), Image.Resampling.LANCZOS).save(os.path.join(ROOT, '512', name), quality=86)


if __name__ == '__main__':
    gr, di = grass(), dirt()
    if '--preview' in sys.argv:
        out = sys.argv[sys.argv.index('--preview') + 1]
        tile = lambda a: np.tile(a, (2, 2, 1))
        Image.fromarray((np.concatenate([tile(gr), tile(di)], 1) * 255).astype(np.uint8)).resize((2048, 1024)).save(out)
    else:
        save(gr, 'grass_albedo.jpg')
        save(di, 'dirt_albedo.jpg')
    for nm, a in (('grass', gr), ('dirt', di)):
        print(nm, (a.reshape(-1, 3).mean(0) * 255).round(1), 'std', (a.reshape(-1, 3).std(0) * 255).round(1))
