"""从原始帧里按行切字，统计指定字的主色，避免肉眼判断偏色。"""
import sys
from PIL import Image

FRAME = r"C:\Users\cronu\Documents\Workspace\rhyme_check\02_无题_姜云升\frames\f015_00m56s.jpg"

im = Image.open(FRAME).convert("RGB")
W, H = im.size
# 歌词区
im = im.crop((0, 0, int(W * 0.66), H))
W, H = im.size
px = im.load()

WHITE = 185
SAT = 45


def is_text(r, g, b):
    mx = max(r, g, b)
    mn = min(r, g, b)
    return mx >= WHITE or (mx >= 100 and mx - mn >= SAT)


# 行区间
rows = []
run = None
for y in range(H):
    c = 0
    for x in range(W):
        if is_text(*px[x, y]):
            c += 1
    if c >= 6:
        if run is None:
            run = y
    else:
        if run is not None and y - run >= 14:
            rows.append((run, y - 1))
        run = None
if run is not None and H - run >= 14:
    rows.append((run, H - 1))

print("lines:", len(rows))
for i, (y0, y1) in enumerate(rows):
    print(i, y0, y1)


def color_of_char(y0, y1, x0, x1):
    votes = {"red": 0, "orange": 0, "amber": 0, "green": 0, "teal": 0, "blue": 0, "violet": 0, "pink": 0, "white": 0}
    tot = 0
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            r, g, b = px[x, y]
            if not is_text(r, g, b):
                continue
            if max(r, g, b) >= WHITE and max(r, g, b) - min(r, g, b) < 30:
                votes["white"] += 1
                tot += 1
                continue
            h, s, v = 0, 0, 0
            # 简单 HSV
            mx = max(r, g, b) / 255
            mn = min(r, g, b) / 255
            v = mx
            s = 0 if mx == 0 else (mx - mn) / mx
            if mx == mn:
                h = 0
            elif mx == r / 255:
                h = (60 * ((g - b) / 255 / (mx - mn)) + 360) % 360
            elif mx == g / 255:
                h = 60 * ((b - r) / 255 / (mx - mn)) + 120
            else:
                h = 60 * ((r - g) / 255 / (mx - mn)) + 240
            if s < 0.25:
                votes["white"] += 1
            elif h < 15 or h >= 345:
                votes["red"] += 1
            elif h < 40:
                votes["orange"] += 1
            elif h < 68:
                votes["amber"] += 1
            elif h < 155:
                votes["green"] += 1
            elif h < 195:
                votes["teal"] += 1
            elif h < 255:
                votes["blue"] += 1
            elif h < 300:
                votes["violet"] += 1
            else:
                votes["pink"] += 1
            tot += 1
    if tot == 0:
        return "-"
    best = max(votes.items(), key=lambda kv: kv[1])
    return f"{best[0]}({best[1]*100//tot}%)"
