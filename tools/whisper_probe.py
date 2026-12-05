"""批量跑 whisper，取每首第一段有效语音的时间，用于校准歌词起点。"""
import json
import os
import subprocess
import sys

FF = os.path.expanduser("~/.workbuddy/binaries/ffmpeg/ffmpeg.exe")
ROOT = r"C:\Users\cronu\Documents\Workspace\rhyme_check"
WH = r"C:\Users\cronu\Documents\Workspace\rhymelens\tools\whisper"
CLI = os.path.join(WH, "whisper.cpp-1.9.6", "build", "bin", "whisper-cli.exe")
MODEL = os.path.join(WH, "ggml-base-q5_1.bin")

SONGS = {
    "01_飞行随笔_福克斯-icepaper": "01",
    "02_无题_姜云升": "02",
    "03_也不高尚_陈一豪clear": "03",
    "04_colt45_弹壳DANKO": "04",
    "05_签名笔_Rapeter": "05",
    "06_3977_Ljz329": "06",
    "07_东京下雨夜_贝贝AZ啊之": "07",
    "08_TruMaster_贝贝马思唯": "08",
}


def run(d, no):
    wav = os.path.join(WH, f"a{no}.wav")
    mp3 = os.path.join(ROOT, d, "audio", "audio.mp3")
    if not os.path.exists(wav):
        subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-i", mp3,
                        "-ar", "16000", "-ac", "1", wav], check=False)
    out = os.path.join(WH, f"out{no}")
    subprocess.run([CLI, "-m", MODEL, "-f", wav, "-l", "zh", "-oj", "-of", out, "-np"],
                   capture_output=True)
    j = out + ".json"
    if not os.path.exists(j):
        print(no, "FAIL")
        return None
    data = json.load(open(j, encoding="utf-8"))
    tr = data.get("transcription", [])
    from collections import Counter
    cnt = Counter(s["text"] for s in tr)
    # 第一段「不像幻觉」的语音
    first = None
    last = None
    for s in tr:
        t0 = s["offsets"]["from"] / 1000
        t1 = s["offsets"]["to"] / 1000
        txt = s["text"].strip()
        if not txt or cnt[txt] >= 3:
            continue
        if len(txt) < 3:
            continue
        if first is None:
            first = t0
        last = t1
    print(f"{no} segments={len(tr)} first={first} last={last}")
    return {"no": no, "first": first, "last": last, "segs": len(tr)}


if __name__ == "__main__":
    res = []
    for d, no in SONGS.items():
        r = run(d, no)
        if r:
            res.append(r)
    json.dump(res, open(os.path.join(WH, "probe.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=2)
    print(json.dumps(res, ensure_ascii=False))
