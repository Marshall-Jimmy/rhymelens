"""用画面里歌词的行位移，推算每一句真正出现的时间。
思路：每 0.5 秒取一帧，算「每行文字像素数」的一维投影；相邻帧做互相关求垂直位移，
累计位移 / 行高 = 已经滚过的行数，每到整数就记一句的开始时间。
"""
import os
import subprocess
import sys
import json
import shutil

FF = os.path.expanduser("~/.workbuddy/binaries/ffmpeg/ffmpeg.exe")
if not os.path.exists(FF):
    FF = "ffmpeg"

TH = 170
FPS = 2


def extract(video, tmp):
    if os.path.isdir(tmp):
        for f in os.listdir(tmp):
            try:
                os.remove(os.path.join(tmp, f))
            except Exception:
                pass
    os.makedirs(tmp, exist_ok=True)
    subprocess.run([
        FF, "-hide_banner", "-loglevel", "error", "-y", "-i", video,
        "-vf", f"fps={FPS},crop=iw*0.62:ih:0:0,scale=240:-1,format=gray",
        "-start_number", "0", os.path.join(tmp, "%04d.png"),
    ], check=False)
    return sorted(os.listdir(tmp))


def projection(path):
    from PIL import Image
    im = Image.open(path).convert("L")
    w, h = im.size
    data = im.tobytes()
    table = bytes(1 if i > TH else 0 for i in range(256))
    mask = data.translate(table)
    return [sum(mask[y * w:(y + 1) * w]) for y in range(h)], h


def best_shift(a, b, maxd=48, step=2):
    best, err_best = 0, 1e18
    la, lb = len(a), len(b)
    for dy in range(-maxd, maxd + 1, step):
        e = 0.0
        n = 0
        y0 = max(0, -dy)
        y1 = min(lb, la - dy)
        for y in range(y0, y1):
            e += abs(b[y] - a[y + dy])
            n += 1
        if n:
            e /= n
            if e < err_best:
                err_best, best = e, dy
    return best, err_best


def line_height(projs, hs):
    """估计行高：取多帧里文字行中心间距的中位数"""
    gaps = []
    for pr in projs[::3]:
        runs = []
        inrun = False
        st = 0
        lastv = 0
        for y, v in enumerate(pr):
            if v >= 4:
                if not inrun:
                    inrun, st = True, y
                lastv = y
            else:
                if inrun and y - lastv > 3:   # 间隙超过 3px 才算换行
                    if lastv - st >= 6:
                        runs.append((st + lastv) / 2)
                    inrun = False
        if inrun and lastv - st >= 6:
            runs.append((st + lastv) / 2)
        for i in range(1, len(runs)):
            gaps.append(runs[i] - runs[i - 1])
    gaps = [g for g in gaps if 8 <= g <= 34]   # 过滤段落空行造成的大间距
    from collections import Counter
    gaps = [g for g in gaps if 8 <= g <= 34]   # 过滤段落空行造成的大间距
    if not gaps:
        return 0
    c = Counter(round(g) for g in gaps)
    return c.most_common(1)[0][0]


def main(video, out_json, total_lines):
    tmp = os.path.join(os.path.dirname(out_json), "_align_tmp")
    files = extract(video, tmp)
    print("frames:", len(files))
    projs, heights = [], []
    for f in files:
        pr, h = projection(os.path.join(tmp, f))
        projs.append(pr)
        heights.append(h)

    lh = line_height(projs, heights)
    print("line_height:", lh, "height:", heights[0])
    if lh <= 0:
        print("FAIL line height")
        return

    acc = 0.0
    last_k = 0
    events = [(0.0, 0)]
    for i in range(1, len(projs)):
        dy, err = best_shift(projs[i - 1], projs[i])
        # 段落跳变：位移过大视为重置
        if abs(dy) > 2.2 * lh:
            dy = 0
        acc += dy
        k = int(round(-acc / lh))
        if k > last_k:
            for kk in range(last_k + 1, min(k, total_lines - 1) + 1):
                events.append((round(i / FPS, 2), kk))
            last_k = min(k, total_lines - 1)

    events = events[:total_lines]
    print("events:", len(events), "/", total_lines)
    print("first 8:", events[:8])
    print("last 4:", events[-4:])
    json.dump([{"line": k, "t": t} for t, k in events],
              open(out_json, "w", encoding="utf-8"), ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]))
