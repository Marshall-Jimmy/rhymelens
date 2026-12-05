"""
从「唯一行图」重建逐字配色（最终方案）。

行图把每帧的歌词行按形状哈希去重，保留了同一行最后出现的版本（颜色最完整），
并且现在有 _meta.json 记录每行的来源帧。这样：
  行图第 i 行 -> meta[i].last 帧 -> 该帧里形状匹配的行 -> 按歌词文本采样颜色

用法：python tools/repaint_lines.py 03
      python tools/repaint_lines.py 03 --write
"""
import glob
import json
import os
import re
import sys
from collections import Counter, defaultdict

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import repaint_all as R
import extract_lines as EL
import repaint_v4 as V4

CN = {'红': 'red', '橙': 'orange', '黄': 'amber', '绿': 'green',
      '青': 'teal', '蓝': 'blue', '紫': 'violet', '粉': 'pink',
      '品红': 'magenta', '玫红': 'rose'}
LINES_DIR = r'C:\Users\cronu\Documents\Workspace\rhymelens\tools\_lines'
OUT = r'C:\Users\cronu\Documents\Workspace\rhymelens\tools\_repaint'


def song_prefix(no):
    for d in os.listdir(R.ROOT):
        if d.startswith(no + '_'):
            return d
    raise FileNotFoundError(no)


def load_sheet_rows(prefix):
    """按 L00,L01... 顺序读行图，拼回 (bits顺序) 的行列表。"""
    meta = json.load(open(os.path.join(LINES_DIR, prefix + '_meta.json'), encoding='utf-8'))
    rows = []
    for f in sorted(glob.glob(os.path.join(LINES_DIR, prefix + '_L*.png'))):
        im = Image.open(f).convert('RGB')
        W, H = im.size
        px = im.load()
        # 找非背景的连续段（背景色 6,6,8）
        spans = []
        inrun = False
        st = 0
        for y in range(H):
            cnt = sum(1 for x in range(W) if sum(px[x, y]) > 40)
            if cnt >= 6:
                if not inrun:
                    inrun, st = True, y
            else:
                if inrun and y - st >= 8:
                    spans.append((st, y - 1))
                inrun = False
        if inrun:
            spans.append((st, H - 1))
        rows.extend(spans)
    return meta, rows


def find_in_frame(path, bits, pitch):
    """在源帧里找形状哈希最接近的行，返回 (y0,y1)。"""
    im = Image.open(path).convert('RGB')
    W, H = im.size
    im = im.crop((0, 0, int(W * 0.66), H))
    w, h, mask = EL.text_mask(im)
    spans = EL.row_spans(w, h, mask)
    best = None
    for sp in spans:
        b = EL.shape_bits(im, sp, mask, w)
        d = EL.ham(b, bits)
        if best is None or d < best[0]:
            best = (d, sp)
    return best[1] if best and best[0] <= 110 else None


def sheet_spans(path):
    im = Image.open(path).convert('RGB')
    W, H = im.size
    px = im.load()
    spans = []
    inrun = False
    st = 0
    for y in range(H):
        cnt = sum(1 for x in range(W) if sum(px[x, y]) > 40)
        if cnt >= 6:
            if not inrun:
                inrun, st = True, y
        else:
            if inrun and y - st >= 8:
                spans.append((st, y - 1))
            inrun = False
    if inrun:
        spans.append((st, H - 1))
    return spans, im.size


def main():
    no = sys.argv[1]
    do_write = '--write' in sys.argv
    prefix = song_prefix(no)
    src = open(os.path.join(R.DATA_DIR, R.SONG_FILES[no]), encoding='utf-8').read()
    raws = R.RAW_RE.findall(src)
    texts = [R.strip_marks(x) for x in raws]
    expect = [V4.expected_sig(t, V4.parse_marks(r)) for t, r in zip(texts, raws)]

    meta, sheet_rows = load_sheet_rows(prefix)
    print('行图行数', len(sheet_rows), 'meta', len(meta))

    votes = defaultdict(lambda: defaultdict(Counter))
    used = 0
    for idx, (minfo, (sy0, sy1)) in enumerate(zip(meta, sheet_rows)):
        if idx >= len(meta):
            break
        # 直接从行图取这一行：行图宽 = 文字像素宽，按等字宽采样
        sheet_file = None
        acc = 0
        for f in sorted(glob.glob(os.path.join(LINES_DIR, prefix + '_L*.png'))):
            im0 = Image.open(f).convert('RGB')
            H = im0.size[1]
            # 该行是否落在这张图
            spans, _ = sheet_spans(f)
            if any(a == sy0 and b == sy1 for a, b in spans):
                sheet_file = f
                local = [(a, b) for a, b in spans].index((sy0, sy1))
                break
        if not sheet_file:
            continue
        im = Image.open(sheet_file).convert('RGB')
        px = im.load()
        w = im.size[0]
        # 该行在行图里的真实像素范围
        xs = [x for x in range(w) if any(R.is_text(*px[x, y]) for y in range(sy0, sy1 + 1))]
        if not xs:
            continue
        box = (min(xs), max(xs))

        # 用宽度 + 数据里的预期颜色形状匹配歌词文本
        sig = R.row_signature(px, w, sy0, sy1)
        best = None
        for i, t in enumerate(texts):
            ws = R.width_score(box, t, '02' if no == '02' else no)
            sh = V4.sim(sig, expect[i])
            score = ws * 2 + sh
            if best is None or score > best[0]:
                best = (score, i + 1)
        k = best[1]
        seq = R.sample_row(px, w, sy0, sy1, texts[k - 1])
        if len(seq) != len(texts[k - 1]):
            continue
        for i, c in enumerate(seq):
            votes[k][i][c] += 1
        used += 1

    print('采样成功行', used)
    out = []
    changed = 0
    for k, raw in enumerate(raws, 1):
        text = texts[k - 1]
        chars = []
        for i in range(len(text)):
            c = votes[k][i]
            top, n = c.most_common(1)[0] if c else ('白', 0)
            chars.append(top if (n >= 1 and top != '白') else '白')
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
                pieces.append('{{%s|%s}}' % (word, CN[chars[i]]))
            i = j
        if plain:
            pieces.append(plain)
        out.append(''.join(pieces))
        if out[-1] != raw:
            changed += 1

    print('===', no, '差异', changed, '/', len(raws))
    for k in range(1, min(len(raws) + 1, 22)):
        if out[k - 1] != raws[k - 1]:
            print(f'{k:02d} 实测 {out[k-1]}')
            print(f'   数据 {raws[k-1]}')

    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, f'{no}_lines.txt'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(out))
    if do_write:
        it = iter(out)
        new, n = re.subn(R.RAW_RE, lambda m: "raw: '" + next(it) + "'", src)
        open(os.path.join(R.DATA_DIR, R.SONG_FILES[no]), 'w', encoding='utf-8').write(new)
        print('写回', n, '行')


if __name__ == '__main__':
    main()
