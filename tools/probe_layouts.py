"""探测每首歌的歌词区范围、行距、行高，为逐字像素采样配参数。"""
import glob
import os
import re
from collections import Counter

from PIL import Image

ROOT = r"C:\Users\cronu\Documents\Workspace\rhyme_check"


def is_text(r, g, b):
    mx, mn = max(r, g, b), min(r, g, b)
    return mx >= 150 or (mx >= 90 and mx - mn >= 45)


def probe(path):
    im = Image.open(path).convert('RGB')
    W, H = im.size
    px = im.load()

    # 列投影（只看中间偏下区域，避开片头标题）
    y0, y1 = int(H * 0.22), int(H * 0.9)
    cols = [sum(1 for y in range(y0, y1, 2) if is_text(*px[x, y])) for x in range(W)]
    # 找文字密集区：连续 20 列以上有 >=3 个文字像素
    runs = []
    st = None
    for x, c in enumerate(cols):
        if c >= 3:
            if st is None:
                st = x
        else:
            if st is not None and x - st >= 20:
                runs.append((st, x - 1))
            st = None
    if st is not None:
        runs.append((st, W - 1))
    # 所有视频都是「左歌词 + 右封面」，固定只取左侧 2/3，
    # 否则列投影会把右侧人物画面当成文字块
    runs = [r for r in runs if r[1] - r[0] > 40 and r[0] < W * 0.55]
    lx0, lx1 = (min(r[0] for r in runs), max(r[1] for r in runs)) if runs else (0, int(W * 0.66))
    lx1 = min(lx1, int(W * 0.68))

    # 行投影
    prof = [sum(1 for x in range(lx0, lx1, 2) if is_text(*px[x, y])) for y in range(H)]
    runs_y = []
    inrun = False
    st = 0
    for y, c in enumerate(prof):
        if c >= 2:
            if not inrun:
                inrun, st = True, y
        else:
            if inrun and y - st >= 8:
                runs_y.append((st, y - 1))
            inrun = False
    if inrun:
        runs_y.append((st, H - 1))

    # 行距：相邻行起点差众数
    gaps = [b[0] - a[0] for a, b in zip(runs_y, runs_y[1:]) if 12 <= b[0] - a[0] <= 120]
    pitch = Counter(gaps).most_common(1)[0][0] if gaps else 0

    # 按固定 pitch 切分大段
    rows = []
    for a, b in runs_y:
        y = a
        while y <= b:
            rows.append((y, min(y + pitch - 2, b)) if pitch else (a, b))
            y += pitch if pitch else (b - a + 1)

    return dict(
        file=os.path.basename(path),
        size=(W, H),
        x=(lx0, lx1),
        pitch=pitch,
        rows=len(rows),
        first_rows=[r for r in rows[:3]],
        last_rows=[r for r in rows[-2:]],
    )


def main():
    for d in sorted(os.listdir(ROOT)):
        fdir = os.path.join(ROOT, d, 'frames')
        if not os.path.isdir(fdir):
            continue
        frames = sorted(glob.glob(os.path.join(fdir, 'f*.jpg')))
        if not frames:
            continue
        # 取中段一帧，通常歌词稳定
        p = frames[len(frames) // 2]
        print('\n===', d, '===')
        for f in (frames[min(2, len(frames) - 1)], p, frames[-1]):
            r = probe(f)
            print(' ', r['file'], 'size', r['size'], 'x', r['x'], 'pitch', r['pitch'], 'rows', r['rows'])


if __name__ == '__main__':
    main()
