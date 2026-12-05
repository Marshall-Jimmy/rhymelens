"""用「行宽指纹」对齐歌词与画面。

思路：每一句的字数不同，投影到画面上的行宽也不同。把每帧可见行的宽度序列，
与歌词的字数序列做滑动匹配，就能知道这一帧顶部是第几句；再结合帧时间，
反推出每句真正入场的时间。整个过程不需要 OCR，也不依赖背景。
"""
import json
import os
import re
import subprocess
import sys

FF = os.path.expanduser("~/.workbuddy/binaries/ffmpeg/ffmpeg.exe")
TH = 170
FPS = 2
GAP = 3


def extract(video, tmp):
    os.makedirs(tmp, exist_ok=True)
    for f in os.listdir(tmp):
        try:
            os.remove(os.path.join(tmp, f))
        except Exception:
            pass
    subprocess.run([
        FF, "-hide_banner", "-loglevel", "error", "-y", "-i", video,
        "-vf", f"fps={FPS},crop=iw*0.62:ih:0:0,scale=240:-1,format=gray",
        "-start_number", "0", os.path.join(tmp, "%04d.png"),
    ], check=False)
    return sorted(os.listdir(tmp))


def rows(path):
    from PIL import Image
    im = Image.open(path).convert("L")
    w, h = im.size
    data = im.tobytes()
    table = bytes(1 if i > TH else 0 for i in range(256))
    mask = data.translate(table)
    out = []
    inrun = False
    st = 0
    lastv = 0
    xmin = w
    xmax = 0
    for y in range(h):
        row = mask[y * w:(y + 1) * w]
        cnt = sum(row)
        if cnt >= 3:
            if not inrun:
                inrun, st = True, y
                xmin, xmax = w, 0
            lastv = y
            first = row.find(1)
            last = row.rfind(1)
            if first >= 0:
                xmin = min(xmin, first)
                xmax = max(xmax, last)
        else:
            if inrun and y - lastv > GAP:
                if lastv - st >= 5 and xmax > xmin:
                    out.append((st, lastv, xmax - xmin))
                inrun = False
    if inrun and lastv - st >= 5 and xmax > xmin:
        out.append((st, lastv, xmax - xmin))
    return out


def corr(a, b):
    n = min(len(a), len(b))
    if n < 3:
        return -1
    a, b = a[:n], b[:n]
    ma, mb = sum(a) / n, sum(b) / n
    num = sum((x - ma) * (y - mb) for x, y in zip(a, b))
    da = sum((x - ma) ** 2 for x in a) ** 0.5
    db = sum((y - mb) ** 2 for y in b) ** 0.5
    return num / (da * db) if da * db else 0


def load_counts(ts_path):
    src = open(ts_path, encoding="utf-8").read()
    m = re.search(r'const raw: RawLine\[\] = \[(.*?)\n\]', src, re.S)
    body = m.group(1)
    items = re.findall(r"\{\s*raw:\s*'([^']*)'\s*,", body) or re.findall(r'\{\s*raw:\s*"([^"]*)"\s*,', body)
    counts = []
    for raw in items:
        plain = re.sub(r'\{\{(.+?)\|(\w+)\}\}', r'\1', raw)
        counts.append(len(plain))
    return counts


def main(video, ts_path, out_json):
    counts = load_counts(ts_path)
    tmp = os.path.join(os.path.dirname(out_json), "_w_tmp")
    files = extract(video, tmp)
    print("frames", len(files), "lines", len(counts))

    widths = []
    for f in files:
        rs = rows(os.path.join(tmp, f))
        widths.append([r[2] for r in rs])

    # 各帧窗口大小
    N = len(counts)
    # 单调贪心：k 只能不变或小幅前进，避免相同字数模式互相串
    seq = []
    cur = 0
    started = False
    for i, wds in enumerate(widths):
        n = len(wds)
        if n < 8:                     # 片头字幕/封面行数少，不参与
            seq.append((i / FPS, -1, 0.0))
            continue
        best_k, best_s = cur, -2
        for k in range(cur, min(cur + 4, N - n + 1)):
            s = corr(wds, counts[k:k + n])
            if s > best_s:
                best_s, best_k = s, k
        if best_s > 0.6 and best_k > cur:
            cur = best_k
        seq.append((i / FPS, best_k if best_s > 0.5 else -1, round(best_s, 3)))

    hits = [(t, k, s) for t, k, s in seq if k >= 0 and s > 0.5]
    print("matched frames", len(hits), "/", len(seq))
    if hits:
        print("first", hits[:5])
        print("last", hits[-3:])

    # 每行最早的「在窗口顶部出现」时间
    first_top = {}
    for t, k, s in hits:
        if k not in first_top:
            first_top[k] = t
    times = []
    for k in range(N):
        times.append(first_top.get(k, None))
    pos = [t for t in times if t is not None]
    print("lines with time:", len(pos), "/", N)
    json.dump({"counts": counts, "seq": seq, "first_top": first_top},
              open(out_json, "w", encoding="utf-8"), ensure_ascii=False)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3])
