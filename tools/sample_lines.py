"""对「唯一行」长图逐行等分采样颜色，用于校准歌词标注。"""
import sys
import colorsys
from collections import Counter
from PIL import Image

def classify(r, g, b):
    h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    if s < 0.30:
        return 'W'
    if h < 0.042 or h >= 0.958:
        return 'R'
    if h < 0.111:
        return 'O'
    if h < 0.189:
        return 'Y'
    if h < 0.43:
        return 'G'
    if h < 0.542:
        return 'T'
    if h < 0.708:
        return 'B'
    if h < 0.86:
        return 'M'
    return 'P'

def is_text(r, g, b):
    mx = max(r, g, b); mn = min(r, g, b)
    return mx >= 175 or (mx >= 95 and mx - mn >= 40)

def main(path, counts):
    im = Image.open(path).convert('RGB')
    W, H = im.size
    px = im.load()
    rows = []
    run = None
    for y in range(H):
        c = sum(1 for x in range(W) if is_text(*px[x, y]))
        if c >= 4:
            if run is None:
                run = y
        else:
            if run is not None and y - run >= 8:
                rows.append((run, y - 1))
            run = None
    if run is not None and H - run >= 8:
        rows.append((run, H - 1))

    print(f"{path.split(chr(92))[-1]}: {len(rows)} rows (expect {len(counts)})")
    for i, (y0, y1) in enumerate(rows):
        xs = [x for x in range(W) if any(is_text(*px[x, y]) for y in range(y0, y1 + 1))]
        if not xs:
            continue
        x0, x1 = min(xs), max(xs)
        n = counts[i] if i < len(counts) else 0
        if n <= 0:
            print(f"  R{i}: (?)")
            continue
        step = (x1 - x0 + 1) / n
        out = []
        for k in range(n):
            a = int(x0 + k * step); b = int(x0 + (k + 1) * step) - 1
            cnt = Counter()
            for y in range(y0, y1 + 1):
                for x in range(a, b + 1):
                    r, g, bb = px[x, y]
                    if is_text(r, g, bb):
                        cnt[classify(r, g, bb)] += 1
            out.append(cnt.most_common(1)[0][0] if cnt else '?')
        print(f"  R{i} n={n}: {''.join(out)}")

if __name__ == '__main__':
    path = sys.argv[1]
    counts = [int(x) for x in sys.argv[2].split(',')]
    main(path, counts)
