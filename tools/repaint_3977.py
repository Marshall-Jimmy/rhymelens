"""
从原视频帧重建 3977 的逐字配色（颜色签名对齐版）。

原片只给韵脚字上色；早期转录把整句染成同色，是错的。
帧的滚动不是严格匀速，所以用「行的颜色签名」在帧之间对齐：
f004(12s) 顶部是第 1 行，以它作种子，逐帧找最佳行偏移，再跨帧投票。
"""
import colorsys
import glob
import os
import re
from collections import Counter, defaultdict
from PIL import Image

FRAMES = r"C:\Users\cronu\Documents\Workspace\rhyme_check\06_3977_Ljz329\frames"
DATA = r"C:\Users\cronu\Documents\Workspace\rhymelens\src\data\songs\06-3977.ts"
SRC = re.compile(r"raw\s*:\s*'([^']*)'")
SEED_FRAME = 'f004_00m12s.jpg'
PITCH = 30

COLOR = {
    '红': 'red', '橙': 'orange', '黄': 'amber', '绿': 'green',
    '青': 'teal', '蓝': 'blue', '紫': 'violet', '粉': 'pink',
}


def visible_weight(ch):
    if '\u4e00' <= ch <= '\u9fff':
        return 1.0
    if ch.isspace():
        return 0.35
    return 0.55


def is_text(r, g, b):
    mx, mn = max(r, g, b), min(r, g, b)
    return mx >= 150 or (mx >= 90 and mx - mn >= 45)


def classify(r, g, b):
    h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    if s < 0.34:
        return '白'
    if h < 0.045 or h >= 0.955:
        return '红'
    if h < 0.115:
        return '橙'
    if h < 0.19:
        return '黄'
    if h < 0.45:
        return '绿'
    if h < 0.55:
        return '青'
    if h < 0.72:
        return '蓝'
    if h < 0.88:
        return '紫'
    return '粉'


def frame_rows(path):
    im = Image.open(path).convert('RGB')
    W, H = im.size
    im = im.crop((0, 0, int(W * 0.60), H))
    px = im.load()
    prof = [sum(1 for x in range(im.width) if is_text(*px[x, y])) for y in range(im.height)]
    runs = []
    inrun = False
    st = 0
    for y, v in enumerate(prof):
        if v >= 3:
            if not inrun:
                inrun, st = True, y
        else:
            if inrun and y - st >= 8:
                runs.append((st, y - 1))
            inrun = False
    if inrun and im.height - st >= 8:
        runs.append((st, im.height - 1))
    split = []
    for a, b in runs:
        y = a
        while y <= b:
            split.append((y, min(y + PITCH - 2, b)))
            y += PITCH
    return px, im.width, split


def row_signature(px, width, y0, y1):
    """把一行横向 24 等分，每格取主色，得到和文本无关的颜色签名。"""
    xs = [x for x in range(width) if any(is_text(*px[x, y]) for y in range(y0, y1 + 1))]
    if not xs:
        return ''
    x0, x1 = min(xs), max(xs)
    out = []
    for i in range(24):
        a = int(x0 + i * (x1 - x0 + 1) / 24)
        b = int(x0 + (i + 1) * (x1 - x0 + 1) / 24) - 1
        cnt = Counter()
        for y in range(y0, y1 + 1):
            for x in range(max(x0, a), min(x1, b) + 1):
                r, g, bl = px[x, y]
                if is_text(r, g, bl):
                    cnt[classify(r, g, bl)] += 1
        out.append(cnt.most_common(1)[0][0] if cnt else '白')
    return ''.join(out)


def sample_row(px, width, y0, y1, text):
    xs = [x for x in range(width) if any(is_text(*px[x, y]) for y in range(y0, y1 + 1))]
    if not xs:
        return []
    x0, x1 = min(xs), max(xs)
    ws = [visible_weight(c) for c in text]
    total = sum(ws)
    acc = 0.0
    out = []
    for w in ws:
        a = int(x0 + acc / total * (x1 - x0 + 1))
        acc += w
        b = int(x0 + acc / total * (x1 - x0 + 1)) - 1
        cnt = Counter()
        for y in range(y0, y1 + 1):
            for x in range(max(x0, a), min(x1, b) + 1):
                r, g, bl = px[x, y]
                if is_text(r, g, bl):
                    cnt[classify(r, g, bl)] += 1
        out.append(cnt.most_common(1)[0][0] if cnt else '白')
    return out


def main():
    src = open(DATA, encoding='utf-8').read()
    lines = SRC.findall(src)
    paths = sorted(glob.glob(os.path.join(FRAMES, 'f*.jpg')))
    frames = {}
    for p in paths:
        px, w, rows = frame_rows(p)
        frames[os.path.basename(p)] = (px, w, rows, [row_signature(px, w, a, b) for a, b in rows])

    seed = frames[SEED_FRAME]
    proto = {i + 1: seed[3][i] for i in range(min(9, len(seed[3])))}
    votes = defaultdict(lambda: defaultdict(Counter))

    for name in sorted(frames):
        px, w, rows, sigs = frames[name]
        best = None
        for off in range(1, len(lines) - len(rows) + 2):
            score = 0
            known = 0
            for r, sig in enumerate(sigs):
                k = off + r
                if k in proto:
                    score += sum(1 for x, y in zip(sig, proto[k]) if x == y)
                    known += 1
            if not known:
                continue
            score /= known
            if best is None or score > best[0]:
                best = (score, off)
        if not best or best[0] < 14:
            continue
        off = best[1]
        for r, (y0, y1) in enumerate(rows):
            k = off + r
            if k < 1 or k > len(lines):
                continue
            seq = sample_row(px, w, y0, y1, lines[k - 1])
            if len(seq) != len(lines[k - 1]):
                continue
            for i, c in enumerate(seq):
                votes[k][i][c] += 1
            if sum(1 for c in sigs[r] if c != '白') >= 2:
                proto[k] = sigs[r]
        print(name, 'offset', off, 'match', round(best[0], 1))

    out = []
    for idx, text in enumerate(lines, 1):
        chars = []
        for i in range(len(text)):
            c = votes[idx][i]
            if not c:
                chars.append('白')
                continue
            best, n = c.most_common(1)[0]
            chars.append(best if (n >= 2 and best != '白' and n * 2 > sum(c.values())) else '白')
        pieces = []
        plain = ''
        i = 0
        while i < len(chars):
            if chars[i] == '白':
                plain += text[i]
                i += 1
                continue
            if plain:
                pieces.append(plain)
                plain = ''
            j = i + 1
            while j < len(chars) and chars[j] == chars[i]:
                j += 1
            pieces.append('{{%s|%s}}' % (text[i:j], COLOR[chars[i]]))
            i = j
        if plain:
            pieces.append(plain)
        out.append(''.join(pieces))

    print('\n--- 结果 ---')
    for i, line in enumerate(out[:16], 1):
        print(f'{i:02d} {line}')
    with open(r'C:\Users\cronu\Documents\Workspace\rhymelens\tools\_3977_repainted.txt', 'w', encoding='utf-8') as f:
        f.write('\n'.join(out))


if __name__ == '__main__':
    main()
