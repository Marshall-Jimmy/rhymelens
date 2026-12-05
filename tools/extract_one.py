"""韵脚检查视频 → 密集关键帧。

这类视频是「左侧滚动歌词 + 右侧人物/封面」的固定版式，通用镜头去重会把它当成一个镜头，
4 分钟只留 12 帧（等于丢掉 90% 歌词）。这里改成固定步长密集采样，保证歌词基本不重叠缺失。

用法:
    python extract.py <root> [--step 4]
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import subprocess
import sys

FF = os.path.expanduser("~/.workbuddy/binaries/ffmpeg/ffmpeg.exe")
if not os.path.exists(FF):
    FF = "ffmpeg"


def fmt(sec: float) -> str:
    return f"{int(sec) // 60:02d}m{int(sec) % 60:02d}s"


def probe_duration(path: str) -> float:
    fp = os.path.join(os.path.dirname(FF), "ffprobe.exe")
    if not os.path.exists(fp):
        fp = "ffprobe"
    out = subprocess.run([fp, "-v", "error", "-show_entries",
                          "format=duration", "-of", "csv=p=0", path],
                         capture_output=True, text=True).stdout.strip()
    return float(out)


def dhash(path: str, size: int = 24) -> int:
    from PIL import Image
    im = Image.open(path).convert("L").resize((size + 1, size), Image.LANCZOS)
    px = list(im.getdata())
    bits = 0
    for y in range(size):
        row = px[y * (size + 1):(y + 1) * (size + 1)]
        for x in range(size):
            bits = (bits << 1) | (1 if row[x] > row[x + 1] else 0)
    return bits


def hamming(a: int, b: int) -> int:
    return bin(a ^ b).count("1")


def build_sheet(frames: list[str], dest: str, cols: int = 4, cell_w: int = 420) -> None:
    from PIL import Image, ImageDraw
    n = len(frames)
    rows = (n + cols - 1) // cols
    cell_h = int(cell_w * 9 / 16)
    sheet = Image.new("RGB", (cols * cell_w, rows * cell_h), "black")
    d = ImageDraw.Draw(sheet)
    for i, p in enumerate(frames):
        im = Image.open(p).convert("RGB").resize((cell_w, cell_h), Image.LANCZOS)
        x, y = (i % cols) * cell_w, (i // cols) * cell_h
        sheet.paste(im, (x, y))
        d.text((x + 6, y + 4), os.path.basename(p).split("_")[1].replace(".jpg", ""), fill="yellow")
    sheet.save(dest, quality=80, optimize=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("root")
    ap.add_argument("--step", type=float, default=4.0)
    a = ap.parse_args()

    if os.path.isfile(os.path.join(a.root, "source.mp4")):
        dirs = [a.root]
    else:
        dirs = sorted(d for d in glob.glob(os.path.join(a.root, "*"))
                      if os.path.isdir(d) and os.path.isfile(os.path.join(d, "source.mp4")))
    for d in dirs:
        video = os.path.join(d, "source.mp4")
        dur = probe_duration(video)
        fdir = os.path.join(d, "frames")
        os.makedirs(fdir, exist_ok=True)
        # 沙箱不允许批量删除，跳过清理

        kept, idx, last_hash = [], 0, None
        t = 0.0
        while t < dur - 0.5:
            idx += 1
            tmp = os.path.join(d, f".tmp_{idx:03d}.jpg")
            subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{t:.2f}",
                            "-i", video, "-frames:v", "1", "-q:v", "2", tmp],
                           check=False)
            if not os.path.exists(tmp):
                t += a.step
                continue
            h = dhash(tmp)
            if last_hash is not None and hamming(h, last_hash) <= 2:
                os.remove(tmp)
                t += a.step
                continue
            name = f"f{idx:03d}_{fmt(t)}.jpg"
            os.rename(tmp, os.path.join(fdir, name))
            kept.append(os.path.join(fdir, name))
            last_hash = h
            t += a.step

        build_sheet(kept, os.path.join(d, "contact_sheet.jpg"))
        mpath = os.path.join(d, "manifest.json")
        if os.path.isfile(mpath):
            m = json.load(open(mpath, encoding="utf-8"))
            m["frames"] = [{"idx": i + 1, "t": round(i * a.step, 2),
                            "ts": "", "file": p} for i, p in enumerate(kept)]
            m["contact_sheet"] = os.path.join(d, "contact_sheet.jpg")
            json.dump(m, open(mpath, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        print(f"{os.path.basename(d)[:34]:<36} {fmt(dur)}  {len(kept)} 帧")


if __name__ == "__main__":
    main()
