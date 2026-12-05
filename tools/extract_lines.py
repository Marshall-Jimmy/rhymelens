"""把帧里的歌词切成人眼可读的「唯一行」长图，供人工精读转录。
改进：用文字形状哈希去重（不受动态背景影响），并保留同一行最后出现的版本（颜色最完整）。
"""
import os
import sys
from PIL import Image

ROOT = r"C:\Users\cronu\Documents\Workspace\rhyme_check"
OUT = r"C:\Users\cronu\Documents\Workspace\rhymelens\tools\_lines"

WHITE = 185
SAT = 50
ROW_MIN = 6


def text_mask(im):
    W, H = im.size
    data = list(im.getdata())
    mask = bytearray(W * H)
    for i, (r, g, b) in enumerate(data):
        mx = r if r > g else g
        if b > mx:
            mx = b
        mn = r if r < g else g
        if b < mn:
            mn = b
        if mx >= WHITE or (mx >= 110 and mx - mn >= SAT):
            mask[i] = 1
    return W, H, mask


def row_spans(W, H, mask):
    spans = []
    in_run = False
    start = 0
    for y in range(H):
        base = y * W
        cnt = sum(mask[base:base + W])
        if cnt >= ROW_MIN:
            if not in_run:
                in_run = True
                start = y
        else:
            if in_run:
                if y - start >= 10:
                    spans.append((start, y - 1))
                in_run = False
    if in_run and H - start >= 10:
        spans.append((start, H - 1))
    return spans


def shape_bits(im, span, mask, W):
    y0, y1 = span
    h = y1 - y0 + 1
    small = Image.new("L", (W, h), 0)
    px = small.load()
    for y in range(h):
        base = (y0 + y) * W
        for x in range(W):
            if mask[base + x]:
                px[x, y] = 255
    small = small.resize((64, 10))
    vals = list(small.getdata())
    avg = sum(vals) / len(vals)
    s = "".join("1" if v > avg else "0" for v in vals)
    return int(s, 2)


def ham(a, b):
    return bin(a ^ b).count("1")


def main():
    os.makedirs(OUT, exist_ok=True)
    songs = sorted(d for d in os.listdir(ROOT) if os.path.isdir(os.path.join(ROOT, d)))
    if len(sys.argv) > 1:
        songs = [s for s in songs if s.startswith(sys.argv[1])]
    for song in songs:
        fdir = os.path.join(ROOT, song, "frames")
        if not os.path.isdir(fdir):
            continue
        frames = sorted(f for f in os.listdir(fdir) if f.endswith(".jpg"))
        uniq = []  # [bits, image, first_frame, last_frame]
        for fn in frames:
            im = Image.open(os.path.join(fdir, fn)).convert("RGB")
            W, H = im.size
            im = im.crop((0, 0, int(W * 0.66), H))
            W, H, mask = text_mask(im)
            for sp in row_spans(W, H, mask):
                bits = shape_bits(im, sp, mask, W)
                hit = None
                for item in uniq:
                    if ham(bits, item[0]) <= 76:
                        hit = item
                        break
                img = im.crop((0, sp[0], W, sp[1] + 1))
                if hit:
                    hit[1] = img          # 用更晚的版本（颜色更完整）
                    hit[3] = fn
                else:
                    uniq.append([bits, img, fn, fn])
        print(f"{song}: frames={len(frames)} unique_lines={len(uniq)}")
        import json
        meta_path = os.path.join(OUT, song + "_meta.json")
        json.dump(
            [
                {"bits": b, "first": f0, "last": f3}
                for b, _, f0, f3 in uniq
            ],
            open(meta_path, "w", encoding="utf-8"),
            ensure_ascii=False,
        )
        per = 12
        for gi in range(0, len(uniq), per):
            group = uniq[gi:gi + per]
            hh = sum(g[1].size[1] + 8 for g in group) + 16
            sheet = Image.new("RGB", (group[0][1].size[0], hh), (6, 6, 8))
            y = 8
            for _, img, f0, f1 in group:
                sheet.paste(img, (0, y))
                y += img.size[1] + 8
            out = os.path.join(OUT, f"{song}_L{gi//per:02d}.png")
            sheet.save(out)
            print("   ", os.path.basename(out), sheet.size, "lines", len(group))


if __name__ == "__main__":
    main()
