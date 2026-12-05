"""
最终方案：从原始帧里挑「最清晰的一行」做逐字采样。

对每个歌词行，遍历所有帧找它的清晰版本（彩色像素多、无半透明重影），
用等分采样读颜色。只写回高置信度的行。

用法：python tools/repaint_best.py 01 03 --write
"""
import glob
import os
import re
import sys
from collections import Counter, defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import repaint_all as R
import repaint_v4 as V4

CN = {'红': 'red', '橙': 'orange', '黄': 'amber', '绿': 'green',
      '青': 'teal', '蓝': 'blue', '紫': 'violet', '粉': 'pink',
      '品红': 'magenta', '玫红': 'rose'}
OUT = r'C:\Users\cronu\Documents\Workspace\rhymelens\tools\_repaint'


def saturation_score(px, w, y0, y1):
    """一行里彩色像素的占比 + 亮度，越高越清晰"""
    tot = col = 0
    for y in range(y0, y1 + 1, 2):
        for x in range(0, w, 2):
            r, g, b = px[x, y]
            if not R.is_text(r, g, b):
                continue
            tot += 1
            import colorsys
            h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if s > 0.5 and v > 0.4:
                col += 1
    return col / max(tot, 1), tot


def run(no, do_write=False):
    src = open(os.path.join(R.DATA_DIR, R.SONG_FILES[no]), encoding='utf-8').read()
    raws = R.RAW_RE.findall(src)
    texts = [R.strip_marks(x) for x in raws]
    expect = [V4.expected_sig(t, V4.parse_marks(r)) for t, r in zip(texts, raws)]

    frames = sorted(glob.glob(os.path.join(R.song_dir(no), 'frames', 'f*.jpg')))
    best = {}   # line -> (score, seq, frame)
    for p in frames:
        px, w, rows = R.frame_data(p, R.PITCH[no])
        if len(rows) < 4:
            continue
        sigs = [R.row_signature(px, w, a, b) for a, b in rows]
        found = None
        for off in range(1, len(texts) - len(rows) + 2):
            score = sum(V4.sim(sig, expect[off + r - 1]) for r, sig in enumerate(sigs[:5]))
            if found is None or score > found[0]:
                found = (score, off)
        if found[0] < 0.35:
            continue
        off = found[1]
        for r, (y0, y1) in enumerate(rows):
            k = off + r
            if k < 1 or k > len(texts):
                continue
            text = texts[k - 1]
            seq = R.sample_row(px, w, y0, y1, text)
            if len(seq) != len(text):
                continue
            colratio, tot = saturation_score(px, w, y0, y1)
            # 清晰度：彩色像素多 AND 文字像素够多
            q = colratio * min(1, tot / 300)
            if k not in best or q > best[k][0]:
                best[k] = (q, seq, os.path.basename(p))

    out = []
    changed = []
    for k, raw in enumerate(raws, 1):
        if k not in best or best[k][0] < 0.02:
            out.append(raw)   # 没采到就保持原样
            continue
        text = texts[k - 1]
        seq = best[k][1]
        chars = [c if c != '白' else '白' for c in seq]
        # 生成标注
        pieces, plain = [], ''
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
        measured = ''.join(pieces)
        out.append(measured)
        if measured != raw:
            changed.append((k, measured, raw, round(best[k][0], 2), best[k][2]))

    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, f'{no}_best.txt'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(out))

    print(f'\n=== {no} === 采到 {len(best)}/{len(raws)} 行，差异 {len(changed)}')
    for k, m, raw, q, fr in changed[:16]:
        print(f'{k:02d} [{q} {fr}] {m}')
        print(f'     原 {raw}')

    if do_write:
        it = iter(out)
        new, n = re.subn(R.RAW_RE, lambda m: "raw: '" + next(it) + "'", src)
        open(os.path.join(R.DATA_DIR, R.SONG_FILES[no]), 'w', encoding='utf-8').write(new)
        print('写回', n, '行')


if __name__ == '__main__':
    args = sys.argv[1:]
    do_write = '--write' in args
    for no in [a for a in args if a != '--write']:
        run(no, do_write)
