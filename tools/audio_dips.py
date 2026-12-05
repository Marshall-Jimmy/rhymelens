"""从音轨的能量包络里找换气停顿，作为歌词换句的候选边界。"""
import os
import struct
import subprocess
import sys
import json

FF = os.path.expanduser("~/.workbuddy/binaries/ffmpeg/ffmpeg.exe")
if not os.path.exists(FF):
    FF = "ffmpeg"


def pcm(video, tmp):
    subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-i", video,
                    "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", tmp], check=False)
    return tmp


def envelope(path, win=0.05, sr=16000):
    data = open(path, "rb").read()
    n = len(data) // 2
    samples = struct.unpack("<%dh" % n, data[: n * 2])
    step = int(sr * win)
    env = []
    for i in range(0, n - step, step):
        seg = samples[i:i + step]
        s = 0
        for v in seg:
            s += v * v
        env.append((sum(seg[i] * seg[i] for i in range(0, len(seg), 4)) / max(1, len(seg) // 4)) ** 0.5)
    return env, win


def main(video, out_json, want):
    tmp = os.path.join(os.path.dirname(out_json), "_env.pcm")
    pcm(video, tmp)
    env, win = envelope(tmp)
    if not env:
        print("empty")
        return
    mx = max(env)
    # 归一化
    env = [e / mx for e in env]
    avg = sum(env) / len(env)
    print("windows:", len(env), "avg:", round(avg, 3), "max:", round(mx))

    # 找低于阈值的位置
    th = avg * 0.45
    dips = []
    i = 0
    while i < len(env):
        if env[i] < th:
            j = i
            while j < len(env) and env[j] < th:
                j += 1
            dips.append(((i + j) / 2 * win, (j - i) * win))
            i = j
        else:
            i += 1
    # 去掉太短的
    dips = [(t, d) for t, d in dips if d >= 0.06]
    print("dips:", len(dips), "want:", want)
    if dips:
        print("first:", [(round(t, 1), round(d, 2)) for t, d in dips[:8]])
    json.dump([{"t": round(t, 2), "d": round(d, 2)} for t, d in dips],
              open(out_json, "w", encoding="utf-8"), ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 0)
