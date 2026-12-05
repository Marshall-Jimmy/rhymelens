"""用画面里歌词行数的变化，推算每一句出现的时间。
每行字在垂直投影上是一段连续高值；行数增加说明底部进了新行 = 新的一句。
"""
import os
import json
import subprocess
import sys

FF = os.path.expanduser("~/.workbuddy/binaries/ffmpeg/ffmpeg.exe")
if not os.path.exists(FF):
    FF = "ffmpeg"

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


def rows_of(path):
    from PIL import Image
    im = Image.open(path).convert("L")
    w, h = im.size
    data = im.tobytes()
    table = bytes(1 if i > TH else 0 for i in range(256))
    mask = data.translate(table)
    pr = [sum(mask[y * w:(y + 1) * w]) for y in range(h)]
    runs = []
    inrun = False
    st = 0
    lastv = 0
    for y, v in enumerate(pr):
        if v >= 3:
            if not inrun:
                inrun, st = True, y
            lastv = y
        else:
            if inrun and y - lastv > GAP:
                if lastv - st >= 5:
                    runs.append((st, lastv))
                inrun = False
    if inrun and lastv - st >= 5:
        runs.append((st, lastv))
    # 底边位置，用于判断新行是否进入
    bottom = runs[-1][1] if runs else 0
    return len(runs), bottom, h


def main(video, out_json, total_lines, skip_head=0.0):
    tmp = os.path.join(os.path.dirname(out_json), "_align_tmp")
    files = extract(video, tmp)
    n = len(files)
    print("frames:", n)

    stats = []
    for f in files:
        stats.append(rows_of(os.path.join(tmp, f)))

    events = []
    last_rows = 0
    seq = 0
    for i, (rows, bottom, h) in enumerate(stats):
        t = i / FPS
        if t < skip_head:
            last_rows = max(last_rows, rows)
            continue
        if rows > last_rows:
            gained = rows - last_rows
            for _ in range(gained):
                if seq < total_lines:
                    events.append((round(t, 2), seq))
                    seq += 1
        last_rows = max(last_rows, rows)

    print("events:", len(events), "/", total_lines)
    print("first:", events[:6])
    print("last:", events[-4:])
    json.dump([{"line": k, "t": t} for t, k in events],
              open(out_json, "w", encoding="utf-8"), ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]),
         float(sys.argv[4]) if len(sys.argv) > 4 else 0.0)
