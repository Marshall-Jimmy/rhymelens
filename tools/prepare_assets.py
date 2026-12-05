"""把音频与封面素材复制到 public/，供前端直接引用。"""
import os
import shutil
from PIL import Image

ROOT = r"C:\Users\cronu\Documents\Workspace\rhyme_check"
PUB = r"C:\Users\cronu\Documents\Workspace\rhymelens\public"

MAP = [
    ("01_飞行随笔_福克斯-icepaper", "01"),
    ("02_无题_姜云升", "02"),
    ("03_也不高尚_陈一豪clear", "03"),
    ("04_colt45_弹壳DANKO", "04"),
    ("05_签名笔_Rapeter", "05"),
]

os.makedirs(os.path.join(PUB, "audio"), exist_ok=True)
os.makedirs(os.path.join(PUB, "covers"), exist_ok=True)

for d, no in MAP:
    src = os.path.join(ROOT, d)
    a = os.path.join(src, "audio", "audio.mp3")
    if os.path.exists(a):
        shutil.copy(a, os.path.join(PUB, "audio", f"{no}.mp3"))

    fdir = os.path.join(src, "frames")
    frames = sorted(f for f in os.listdir(fdir) if f.endswith(".jpg"))
    # 取靠后的一帧，通常已进入正片
    pick = frames[min(len(frames) - 1, max(0, len(frames) // 3))]
    im = Image.open(os.path.join(fdir, pick)).convert("RGB")
    w, h = im.size
    side = im.crop((int(w * 0.66), 0, w, h))
    sw, sh = side.size
    s = min(sw, sh)
    side = side.crop(((sw - s) // 2, (sh - s) // 2, (sw + s) // 2, (sh + s) // 2))
    side = side.resize((640, 640), Image.LANCZOS)
    side.save(os.path.join(PUB, "covers", f"{no}.jpg"), quality=88)
    print(no, d, "->", pick)
print("done")
