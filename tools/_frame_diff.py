import os
import sys
from PIL import Image, ImageChops, ImageStat

ROOT = r"C:\Users\cronu\Documents\Workspace\rhyme_check"


def frames_of(d):
    fs = sorted(f for f in os.listdir(os.path.join(d, "frames")) if f.endswith(".jpg"))
    return fs


def sig(path):
    im = Image.open(path)
    w, h = im.size
    # 左侧歌词区
    crop = im.crop((0, 0, int(w * 0.66), h)).convert("L").resize((240, 140))
    return crop


for d in sorted(os.listdir(ROOT)):
    full = os.path.join(ROOT, d)
    if not os.path.isdir(full) or not os.path.isdir(os.path.join(full, "frames")):
        continue
    fs = frames_of(full)
    prev = None
    changed = []
    for f in fs:
        s = sig(os.path.join(full, "frames", f))
        if prev is None:
            changed.append((f, 999))
        else:
            diff = ImageStat.Stat(ImageChops.difference(s, prev)).mean[0]
            if diff > 2.0:
                changed.append((f, round(diff, 1)))
        prev = s
    print(f"{d}: total={len(fs)} changed={len(changed)}")
    print("   " + ", ".join(f"{n}({v})" for n, v in changed))
