"""
逐帧像素采样重建全部曲目的逐字配色（通用版）。

每首的行距/歌词区不同 -> 逐个探测；每帧滚动速度不同 -> 用「行颜色签名」
在相邻帧之间传播对齐（限制增量），不依赖时间公式。最后按行号跨帧投票。

用法：
  python tools/repaint_all.py 02          # 单首，输出预览
  python tools/repaint_all.py --write 02  # 写回数据文件
"""
import colorsys
import glob
import json
import os
import re
import sys
from collections import Counter, defaultdict
from PIL import Image

ROOT = r"C:\Users\cronu\Documents\Workspace\rhyme_check"
DATA_DIR = r"C:\Users\cronu\Documents\Workspace\rhymelens\src\data\songs"
OUT = r"C:\Users\cronu\Documents\Workspace\rhymelens\tools\_repaint"

SONG_FILES = {
    '01': '01-feixing.ts',
    '02': '02-wuti.ts',
    '03': '03-yebugaoshang.ts',
    '04': '04-colt45.ts',
    '05': '05-qianmingbi.ts',
    '06': '06-3977.ts',
    '07': '07-dongjing.ts',
    '08': '08-trumaster.ts',
}
# 探测得到的行距；07 有两段不同版式，用 41（中段密集歌词）
PITCH = {'01': 38, '02': 77, '03': 83, '04': 78, '05': 74, '06': 30, '07': 41, '08': 56}
# 实测「行像素宽度 / 文本可见权重」中位数，用于把帧里的行匹配到歌词文本
UNIT = {'01': 23.4, '02': 58.5, '03': 84.8, '04': 85.9, '05': 93.2, '06': 49.4, '07': 62.8, '08': 35.4}
COLOR = {
    '红': 'red', '橙': 'orange', '黄': 'amber', '绿': 'green',
    '青': 'teal', '蓝': 'blue', '紫': 'violet', '粉': 'pink',
}
RAW_RE = re.compile(r"raw\s*:\s*'([^']*)'")


def is_text(r, g, b):
    mx, mn = max(r, g, b), min(r, g, b)
    return mx >= 150 or (mx >= 90 and mx - mn >= 45)


def classify(r, g, b):
    h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    if s < 0.55:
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
    if 0.78 <= h <= 0.88 and r > 150 and b > 150 and g < 110:
        return '品红'
    if h > 0.93 and r > 150 and g < 110 and b > 60:
        return '玫红'
    if h < 0.88:
        return '紫'
    return '粉'


def visible_weight(ch):
    if '\u4e00' <= ch <= '\u9fff':
        return 1.0
    if ch.isspace():
        return 0.35
    return 0.55


def strip_marks(raw):
    return re.sub(r'\{\{(.*?)\|\w+\}\}', r'\1', raw)


def frame_data(path, pitch):
    im = Image.open(path).convert('RGB')
    W, H = im.size
    im = im.crop((0, 0, int(W * 0.68), H))
    px = im.load()
    prof = [sum(1 for x in range(im.width) if is_text(*px[x, y])) for y in range(im.height)]
    runs = []
    inrun = False
    st = 0
    for y, c in enumerate(prof):
        if c >= 3:
            if not inrun:
                inrun, st = True, y
        else:
            if inrun and y - st >= 10:
                runs.append((st, y - 1))
            inrun = False
    if inrun:
        runs.append((st, im.height - 1))
    rows = []
    for a, b in runs:
        y = a
        while y <= b:
            rows.append((y, min(y + pitch - 2, b)))
            y += pitch
    return px, im.width, rows


def row_signature(px, width, y0, y1):
    xs = [x for x in range(width) if any(is_text(*px[x, y]) for y in range(y0, y1 + 1))]
    if not xs:
        return ''
    x0, x1 = min(xs), max(xs)
    out = []
    for i in range(20):
        a = int(x0 + i * (x1 - x0 + 1) / 20)
        b = int(x0 + (i + 1) * (x1 - x0 + 1) / 20) - 1
        cnt = Counter()
        for y in range(y0, y1 + 1):
            for x in range(max(x0, a), min(x1, b) + 1):
                r, g, bl = px[x, y]
                if is_text(r, g, bl):
                    cnt[classify(r, g, bl)] += 1
        out.append(cnt.most_common(1)[0][0] if cnt else '白')
    return ''.join(out)


def row_width(px, width, y0, y1):
    xs = [x for x in range(width) if any(is_text(*px[x, y]) for y in range(y0, y1 + 1))]
    return (min(xs), max(xs)) if xs else (0, 0)


def sample_row(px, width, y0, y1, text):
    # 按「有文字的列」等分，而不是按整段像素范围。
    # 居中排版时文字聚在中间，按整段等分会错位。
    cols = [x for x in range(width) if any(is_text(*px[x, y]) for y in range(y0, y1 + 1))]
    if len(cols) < len(text):
        return []
    ws = [visible_weight(c) for c in text]
    total = sum(ws)
    acc = 0.0
    out = []
    for w in ws:
        a = int(acc / total * len(cols))
        acc += w
        b = int(acc / total * len(cols))
        seg = cols[a:max(a + 1, b)]
        cnt = Counter()
        for x in seg:
            for y in range(y0, y1 + 1):
                r, g, bl = px[x, y]
                if is_text(r, g, bl):
                    cnt[classify(r, g, bl)] += 1
        out.append(cnt.most_common(1)[0][0] if cnt else '白')
    return out


def sig_sim(a, b):
    if not a or not b:
        return 0
    n = min(len(a), len(b))
    s = 0
    for x, y in zip(a[:n], b[:n]):
        if x == y == '白':
            s += 0.4
        elif x == y:
            s += 1.0
        elif x == '白' or y == '白':
            s -= 0.5
    return s / n


def song_dir(no):
    for d in os.listdir(ROOT):
        if d.startswith(no + '_'):
            return os.path.join(ROOT, d)
    raise FileNotFoundError(no)


def load_lines(no):
    src = open(os.path.join(DATA_DIR, SONG_FILES[no]), encoding='utf-8').read()
    return [strip_marks(x) for x in RAW_RE.findall(src)]


def analyze(no, verbose=True):
    pitch = PITCH[no]
    lines = load_lines(no)
    frames = []
    for p in sorted(glob.glob(os.path.join(song_dir(no), 'frames', 'f*.jpg'))):
        px, w, rows = frame_data(p, pitch)
        if len(rows) < 4:
            continue
        sigs = [row_signature(px, w, a, b) for a, b in rows]
        widths = [row_width(px, w, a, b) for a, b in rows]
        frames.append(dict(name=os.path.basename(p), px=px, w=w, rows=rows, sigs=sigs, widths=widths))

    # 种子帧：第一帧有 >=6 行且行宽与文本长度最匹配
    seed = 0
    best = None
    for i, f in enumerate(frames[:6]):
        if len(f['rows']) < 6:
            continue
        for off in range(1, min(8, len(lines))):
            score = 0
            for r in range(min(5, len(f['rows']))):
                k = off + r
                if k > len(lines):
                    break
                score += width_score(f['widths'][r], lines[k - 1], no)
            if best is None or score > best[0]:
                best, seed = (score, i, off), i
    seed_off = best[2] if best else 1
    if verbose:
        print('种子帧', frames[seed]['name'], 'offset', seed_off)

    # 逐帧传播 offset：只找小增量，避免副歌回跳误匹配
    offsets = [None] * len(frames)
    offsets[seed] = seed_off
    for i in range(seed + 1, len(frames)):
        prev, cur = frames[i - 1], frames[i]
        best = None
        for d in range(-1, 6):
            off = offsets[i - 1] + d
            if off < 1 or off > len(lines) - len(cur['rows']) + 1:
                continue
            sim = 0
            n = 0
            for r, sig in enumerate(cur['sigs']):
                pr = r - d
                if 0 <= pr < len(prev['sigs']):
                    sim += sig_sim(sig, prev['sigs'][pr])
                    n += 1
            if n:
                sim /= n
                if best is None or sim > best[0]:
                    best = (sim, off)
        offsets[i] = best[1] if best else offsets[i - 1]
    # 向前传播
    for i in range(seed - 1, -1, -1):
        nxt = frames[i + 1]
        best = None
        for d in range(-1, 6):
            off = offsets[i + 1] - d
            if off < 1 or off > len(lines) - len(frames[i]['rows']) + 1:
                continue
            sim = 0
            n = 0
            for r, sig in enumerate(frames[i]['sigs']):
                pr = r + d
                if 0 <= pr < len(nxt['sigs']):
                    sim += sig_sim(sig, nxt['sigs'][pr])
                    n += 1
            if n:
                sim /= n
                if best is None or sim > best[0]:
                    best = (sim, off)
        offsets[i] = best[1] if best else offsets[i + 1]

    votes = defaultdict(lambda: defaultdict(Counter))
    for i, f in enumerate(frames):
        off = offsets[i]
        for r, (y0, y1) in enumerate(f['rows']):
            k = off + r
            if k < 1 or k > len(lines):
                continue
            seq = sample_row(f['px'], f['w'], y0, y1, lines[k - 1])
            if len(seq) != len(lines[k - 1]):
                continue
            for c, color in enumerate(seq):
                votes[k][c][color] += 1

    out = []
    for idx, text in enumerate(lines, 1):
        chars = []
        for i in range(len(text)):
            c = votes[idx][i]
            if not c:
                chars.append('白')
                continue
            top, n = c.most_common(1)[0]
            # 至少 2 帧且多数非白
            chars.append(top if (n >= 2 and top != '白' and n * 2 > sum(c.values())) else '白')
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
            word = text[i:j].strip()
            if word:
                pieces.append('{{%s|%s}}' % (word, COLOR[chars[i]]))
            i = j
        if plain:
            pieces.append(plain)
        out.append(''.join(pieces))

    if verbose:
        print('帧数', len(frames), 'offset 范围', min(offsets), max(offsets))
        print('有标注行', sum('{{' in x for x in out), '/', len(out))
        for i, line in enumerate(out[:12], 1):
            print(f'{i:02d} {line}')

    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, f'{no}.txt'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(out))
    with open(os.path.join(OUT, f'{no}_offsets.json'), 'w', encoding='utf-8') as f:
        json.dump([offsets[i] for i in range(len(offsets))], f)
    return out


def width_score(box, text, no='02'):
    x0, x1 = box
    w = x1 - x0
    est = sum(visible_weight(c) for c in text)
    if est <= 0 or w <= 0:
        return -1
    # 相对误差越小越好
    return -abs(w / est / UNIT[no] - 1)


def write_back(no, out):
    path = os.path.join(DATA_DIR, SONG_FILES[no])
    src = open(path, encoding='utf-8').read()
    it = iter(out)
    new, n = re.subn(RAW_RE, lambda m: "raw: '" + next(it) + "'", src)
    assert n == len(out), (n, len(out))
    open(path, 'w', encoding='utf-8').write(new)
    print('写回', path, n, '行')


if __name__ == '__main__':
    args = sys.argv[1:]
    do_write = '--write' in args
    args = [a for a in args if a != '--write']
    targets = args or list(SONG_FILES)
    for no in targets:
        print('\n========', no, '========')
        out = analyze(no)
        if do_write:
            write_back(no, out)
