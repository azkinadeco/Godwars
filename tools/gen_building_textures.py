#!/usr/bin/env python3
"""Tileable building surface textures (albedo + normal) for God Wars walls / floors / roofs.

The previous baked set was clean but almost flat (albedo std 5-9/255): at play distance every wall
read as one colour. These are painted from a height field per material, with per-block tint
variation, deep mortar / seams, grime collecting at the bottom of each block, water streaks, rivets
with rust runs, and a normal map derived from the same height. Each albedo is rescaled to the old
texture's mean colour so the existing material tints keep their look.

  python3 tools/gen_building_textures.py                 # writes assets/textures/{,512/}<name>_{albedo,normal}.jpg
  python3 tools/gen_building_textures.py --preview out.jpg
"""
import os
import sys

import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'textures')
N = 1024
rng = np.random.default_rng(4242)
YY, XX = np.mgrid[0:N, 0:N]


def pnoise(lo, hi, seed, n=N):
    r = np.random.default_rng(seed)
    f = np.fft.fft2(r.standard_normal((n, n)))
    k = np.sqrt((np.fft.fftfreq(n)[:, None] * n) ** 2 + (np.fft.fftfreq(n)[None, :] * n) ** 2)
    amp = np.where((k >= lo) & (k <= hi), 1.0 / np.maximum(k, 1.0), 0.0)
    o = np.real(np.fft.ifft2(f * amp))
    o -= o.min()
    return o / max(o.max(), 1e-9)


def streaks(seed, density=0.35, n=N):
    """Vertical water/dirt streaks, tileable (1D noise over x, smeared down y)."""
    r = np.random.default_rng(seed)
    cols = pnoise(20, 160, seed + 1, n)[0]                    # use one row as 1D noise
    cols = np.clip((cols - (1 - density)) / density, 0, 1)
    fade = pnoise(1, 6, seed + 2, n)
    return cols[None, :] * (0.4 + 0.6 * fade)


def normal_from_height(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    nz = np.ones_like(h)
    l = np.sqrt(dx * dx + dy * dy + nz * nz)
    return np.stack([(-dx / l) * 0.5 + 0.5, (dy / l) * 0.5 + 0.5, (nz / l) * 0.5 + 0.5], -1)


def blocks(rows, wmin, wmax, mortar, seed, stagger=True):
    """Ashlar / tile layout: returns (block id map, distance-to-edge map in px)."""
    r = np.random.default_rng(seed)
    rh = N // rows
    bid = np.zeros((N, N), np.int32)
    edge = np.zeros((N, N))
    nid = 0
    for ri in range(rows):
        y0 = ri * rh
        x = int(r.integers(0, wmax)) if stagger else 0
        start = x
        cuts = [x]
        while x < start + N:
            x += int(r.integers(wmin, wmax + 1))
            cuts.append(x)
        cuts[-1] = start + N                                   # close the row exactly -> tiles in x
        for a, b in zip(cuts[:-1], cuts[1:]):
            xs = np.arange(a, b) % N
            bid[y0:y0 + rh][:, xs] = nid
            ex = np.minimum(np.arange(a, b) - a, b - 1 - np.arange(a, b))
            ey = np.minimum(np.arange(rh), rh - 1 - np.arange(rh))
            edge[y0:y0 + rh][:, xs] = np.minimum(ey[:, None], ex[None, :])
            nid += 1
    return bid, edge, rh


def finish(alb, old_name, darken=1.0):
    old = np.asarray(Image.open(os.path.join(ROOT, old_name + '_albedo.jpg')).convert('RGB')).astype(np.float64) / 255.0
    target = old.reshape(-1, 3).mean(0) * darken
    return np.clip(alb * (target / alb.reshape(-1, 3).mean(0)), 0, 1)


def marble():
    bid, edge, rh = blocks(5, 170, 360, 5, 1)
    tint = rng.uniform(0.9, 1.06, bid.max() + 1)[bid]
    warm = rng.uniform(-0.012, 0.012, bid.max() + 1)[bid]
    vein = pnoise(6, 60, 3)
    vein = np.abs(vein - 0.5) < 0.012                          # thin marble veins
    mort = np.clip(edge / 5.0, 0, 1)                          # 0 in the joint
    chamfer = np.clip(edge / 14.0, 0, 1)
    yin = (YY % rh) / rh                                       # 0 top .. 1 bottom of each course
    grime = (yin ** 3) * 0.22 * (0.5 + pnoise(4, 30, 4))
    st = streaks(5, 0.3) * 0.16
    mott = (pnoise(8, 90, 6) - 0.5) * 0.12
    base = tint * (0.95 + mott) * (1 - grime - st) * (0.55 + 0.45 * chamfer)
    base = base * np.where(vein, 0.86, 1.0)
    base = base * (0.58 + 0.42 * mort)
    alb = np.stack([base * (1 + warm), base, base * (1 - warm * 0.8 - 0.015)], -1)
    h = mort * 0.6 + chamfer * 0.3 + pnoise(30, 200, 7) * 0.1
    return finish(alb, 'marble', 0.94), normal_from_height(h, 3.0)


def stone_tiles():
    bid, edge, rh = blocks(3, 300, 380, 8, 11)
    tint = rng.uniform(0.82, 1.1, bid.max() + 1)[bid]
    grout = np.clip(edge / 8.0, 0, 1)
    wear = np.clip(edge / 22.0, 0, 1)
    mott = (pnoise(6, 80, 12) - 0.5) * 0.18
    cracks = np.abs(pnoise(3, 40, 13) - 0.5) < 0.006
    stain = pnoise(2, 10, 14)
    base = tint * (1 + mott) * (0.62 + 0.38 * wear) * (0.4 + 0.6 * grout) * np.where(cracks, 0.7, 1.0)
    base *= 1 - 0.18 * np.clip(stain - 0.55, 0, 1) * 2.2
    alb = np.stack([base * 1.02, base, base * 0.95], -1)
    h = grout * 0.6 + wear * 0.25 + pnoise(40, 250, 15) * 0.15 - cracks * 0.3
    return finish(alb, 'stone_tiles'), normal_from_height(h, 3.0)


def metal_panel():
    pw, ph = N // 2, N // 4
    ex = np.minimum(XX % pw, pw - 1 - XX % pw)
    ey = np.minimum(YY % ph, ph - 1 - YY % ph)
    edge = np.minimum(ex, ey)
    pid = (XX // pw) + (YY // ph) * 2
    tint = rng.uniform(0.88, 1.08, 8)[pid]
    seam = np.clip(edge / 4.0, 0, 1)
    bevel = np.clip(edge / 12.0, 0, 1)
    # rivets every 64 px along panel edges, 14 px in
    riv = np.zeros((N, N))
    rust = np.zeros((N, N))
    for cx in range(32, N, 64):
        for cy in range(14, N, ph):
            for yy in (cy, cy + ph - 28):
                d = np.hypot(((XX - cx + N // 2) % N) - N // 2, ((YY - yy + N // 2) % N) - N // 2)
                riv = np.maximum(riv, np.clip(1 - d / 5.0, 0, 1))
                if rng.random() < 0.35:
                    run = np.exp(-(((XX - cx + N // 2) % N - N // 2) ** 2) / 8.0) * np.clip(1 - ((YY - yy) % N) / rng.uniform(40, 140), 0, 1) * ((YY - yy) % N < 160)
                    rust = np.maximum(rust, run)
    scratches = pnoise(60, 400, 21) > 0.82
    grime = pnoise(3, 20, 22)
    st = streaks(23, 0.25) * 0.14
    base = tint * (0.55 + 0.45 * seam) * (0.82 + 0.18 * bevel) * (1 - st) * (1 - 0.15 * np.clip(grime - 0.5, 0, 1) * 2)
    base = base + scratches * 0.07 + riv * 0.12
    alb = np.stack([base, base, base], -1)
    rc = np.array([0.55, 0.3, 0.16])
    alb = alb * (1 - rust[..., None] * 0.55) + rust[..., None] * rc * 0.55 * base[..., None]
    h = seam * 0.5 + bevel * 0.3 + riv * 0.5 + pnoise(80, 300, 24) * 0.05
    return finish(alb, 'metal_panel'), normal_from_height(h, 2.4)


def concrete():
    pw, ph = N // 2, N // 2
    ex = np.minimum(XX % pw, pw - 1 - XX % pw)
    ey = np.minimum(YY % ph, ph - 1 - YY % ph)
    joint = np.clip(np.minimum(ex, ey) / 3.0, 0, 1)
    pid = (XX // pw) + (YY // ph) * 2
    tint = rng.uniform(0.9, 1.07, 4)[pid]
    holes = np.zeros((N, N))
    for cx in (pw // 4, pw * 3 // 4):
        for cy in (ph // 4, ph * 3 // 4):
            for ox in (0, pw):
                for oy in (0, ph):
                    d = np.hypot(XX - (cx + ox), YY - (cy + oy))
                    holes = np.maximum(holes, np.clip(1 - d / 7.0, 0, 1))
    mott = (pnoise(4, 60, 31) - 0.5) * 0.2 + (pnoise(60, 300, 32) - 0.5) * 0.08
    st = streaks(33, 0.4) * 0.2
    base = tint * (1 + mott) * (1 - st) * (0.6 + 0.4 * joint) * (1 - holes * 0.55)
    alb = np.stack([base, base * 0.995, base * 0.98], -1)
    h = joint * 0.4 - holes * 0.5 + pnoise(60, 350, 34) * 0.2
    return finish(alb, 'concrete'), normal_from_height(h, 2.6)


def roof():
    rib = N // 8
    rx = (XX % rib) / rib
    ribh = np.exp(-((rx - 0.5) ** 2) / 0.002)                 # standing seam ribs
    mott = (pnoise(4, 50, 41) - 0.5) * 0.16
    rustp = np.clip((pnoise(3, 25, 42) - 0.7) * 3, 0, 1) * 0.6
    st = streaks(43, 0.35) * 0.15
    base = (1 + mott) * (1 - st) * (0.78 + 0.22 * (1 - ribh)) + ribh * 0.12
    alb = np.stack([base, base, base], -1)
    rc = np.array([0.62, 0.36, 0.2])
    alb = alb * (1 - rustp[..., None] * 0.6) + rustp[..., None] * rc * 0.6
    h = ribh * 0.7 + pnoise(60, 300, 44) * 0.05
    return finish(alb, 'roof'), normal_from_height(h, 2.0)


SETS = {'marble': marble, 'stone_tiles': stone_tiles, 'metal_panel': metal_panel, 'concrete': concrete, 'roof': roof}


def save(name, alb, nrm):
    for arr, suf in ((alb, 'albedo'), (nrm, 'normal')):
        im = Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8))
        im.save(os.path.join(ROOT, f'{name}_{suf}.jpg'), quality=88)
        im.resize((512, 512), Image.Resampling.LANCZOS).save(os.path.join(ROOT, '512', f'{name}_{suf}.jpg'), quality=86)


if __name__ == '__main__':
    out = {}
    for name, fn in SETS.items():
        alb, nrm = fn()
        out[name] = (alb, nrm)
        print(name, (alb.reshape(-1, 3).mean(0) * 255).round(0), 'std', (alb.reshape(-1, 3).std(0) * 255).round(1))
    if '--preview' in sys.argv:
        p = sys.argv[sys.argv.index('--preview') + 1]
        row = np.concatenate([np.asarray(Image.fromarray((a * 255).astype(np.uint8)).resize((300, 300))) for a, _ in out.values()], 1)
        row2 = np.concatenate([np.asarray(Image.fromarray((n * 255).astype(np.uint8)).resize((300, 300))) for _, n in out.values()], 1)
        Image.fromarray(np.concatenate([row, row2], 0)).save(p)
    else:
        for name, (alb, nrm) in out.items():
            save(name, alb, nrm)
