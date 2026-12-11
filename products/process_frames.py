import os, sys
import numpy as np
from PIL import Image
from scipy import ndimage

BASE = r"C:\Users\user\Documents\hhh sports\products"
FOLDER = sys.argv[1] if len(sys.argv) > 1 else "1"
SRC = os.path.join(BASE, FOLDER)
DST = os.path.join(BASE, f"{FOLDER}-processed")
PAD = 24
BG_TOL = 16      # max channel deviation from the frame's border colour = background-like
MASK_TOL = 24    # deviation used only to measure the union garment box

os.makedirs(DST, exist_ok=True)
files = sorted(f for f in os.listdir(SRC) if f.lower().endswith(".jpg"))

def bg_color(arr):
    corners = np.array([arr[5, 5], arr[5, -5], arr[-5, 5], arr[-5, -5]], dtype=float)
    return np.median(corners, axis=0)

# union garment box over every frame, so the crop is identical for the whole sequence
x0 = y0 = 10**9
x1 = y1 = -1
for name in files:
    arr = np.asarray(Image.open(os.path.join(SRC, name)).convert("RGB")).astype(int)
    mask = np.abs(arr - bg_color(arr)).max(axis=2) > MASK_TOL
    ys, xs = np.where(mask)
    x0, y0 = min(x0, int(xs.min())), min(y0, int(ys.min()))
    x1, y1 = max(x1, int(xs.max())), max(y1, int(ys.max()))
crop = (max(0, x0 - PAD), max(0, y0 - PAD), min(1280, x1 + PAD), min(720, y1 + PAD))
print(f"folder {FOLDER}: {len(files)} frames crop={crop}")

total = 0
for name in files:
    full = Image.open(os.path.join(SRC, name)).convert("RGB")
    bg = bg_color(np.asarray(full).astype(int))
    im = full.crop(crop)
    a = np.asarray(im).astype(int)
    bg_like = np.abs(a - bg).max(axis=2) <= BG_TOL
    labels, _ = ndimage.label(bg_like)
    border = set()
    border.update(np.unique(labels[0, :]).tolist()); border.update(np.unique(labels[-1, :]).tolist())
    border.update(np.unique(labels[:, 0]).tolist()); border.update(np.unique(labels[:, -1]).tolist())
    border.discard(0)
    bgm = np.isin(labels, list(border)) if border else np.zeros_like(bg_like)
    dist = ndimage.distance_transform_edt(~bgm)
    alpha = (np.clip(dist / 3.0, 0, 1) * 255).astype(np.uint8)
    rgba = np.dstack([np.asarray(im), alpha])
    out = os.path.join(DST, name.rsplit(".", 1)[0] + ".webp")
    Image.fromarray(rgba, "RGBA").save(out, "WEBP", quality=85, method=6)
    size = os.path.getsize(out); total += size
    print(f"{name} bg={bgm.mean()*100:.1f}% bytes={size}")
print(f"done folder {FOLDER}: {len(files)} frames total_bytes={total} avg={total//max(1,len(files))}")
