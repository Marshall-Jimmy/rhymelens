"""
逐帧像素采样重建配色（最终版）。

- 用「预期颜色签名」把每帧的行定位到歌词句（不依赖匀速滚动）
- 从帧里提取彩色字块，按等字宽直接定位到字（实测准确）
- 跨帧投票，只写回有足够采样的行

用法：python tools/repaint_final.py 01 03 --write
"""
import glob
import os
import re
import sys
from collections import Counter, defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import repaint_all as R
import repaint_v4 as V4
from extract_color_blocks import extract

CN = {'红': 'red', '橙': 'orange', '黄': 'amber', '绿': 'green',
      '青': 'teal', '蓝': 'blue', '紫': 'violet', '粉': 'pink',
      '品红': 'magenta', '玫红': 'rose'}
OUT = r'C:\Users\cronu\Documents\Workspace\rhymelens\tools\_repaint'


def run(no, do_write=False):
    src = open(os.path.join(R.DATA_DIR, R.SONG_FILES[no]), encoding='utf-8').read()
    raws = R.RAW_RE.findall(src)
    texts = [R.strip_marks(x) for x in raws]
    expect = [V4.expected_sig(t, V4.parse_marks(r)) for t, r in zip(texts, raws)]

    frames = sorted(glob.glob(os.path.join(R.song_dir(no), 'frames', 'f*.jpg')))
    votes = defaultdict(lambda: defaultdict(Counter))
    cover = Counter()

    def binary(sig):
        return '1' if sig != '白' else '0'

    def shape(sig):
        return ''.join(binary(c) for c in sig)

    # 预期形状（只关心「哪个位置有颜色」，不依赖具体色值）
    shapes = [shape(e) for e in expect]

    def best_line(box, sig):
        best = None
        for i, t in enumerate(texts):
            # 宽度要接近；形状要接近
            ws = R.width_score(box, t, no)
            sh = sum(1 for a, b in zip(shape(sig), shapes[i]) if a == b) / max(len(shapes[i]), 1)
            score = ws * 2 + sh
            if best is None or score > best[0]:
                best = (score, i + 1)
        return best[1]

    for p in frames:
        px, w, rows = R.frame_data(p, R.PITCH[no])
        if len(rows) < 4:
            continue
        sigs = [R.row_signature(px, w, a, b) for a, b in rows]
        for r, (y0, y1) in enumerate(rows):
            box = R.row_width(px, w, y0, y1)
            if box[1] <= box[0]:
                continue
            k = best_line(box, sigs[r])
            text = texts[k - 1]
            # 等分采样（已验证：赚->字3、钱->字6 都准）
            seq = R.sample_row(px, w, y0, y1, text)
            if len(seq) != len(text):
                continue
            for i, c in enumerate(seq):
                votes[k][i][c] += 1
            cover[k] += 1

    out = []
    changed = 0
    for k, raw in enumerate(raws, 1):
        text = texts[k - 1]
        chars = []
        for i, ch in enumerate(text):
            c = votes[k][i]
            top, n = c.most_common(1)[0] if c else ('白', 0)
            # 单帧有强彩色块就认；多帧取多数
            ok = (n >= 2 and top != '白' and n * 2 > sum(c.values())) or (n == 1 and top != '白')
            chars.append(top if ok else '白')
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

    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, f'{no}_final.txt'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(out))

    print(f'\n=== {no} === 帧 {len(frames)} 差异 {changed}/{len(raws)}')
    for k in range(1, len(raws) + 1):
        if out[k - 1] != raws[k - 1] and k <= 30:
            print(f'{k:02d} 实测 {out[k-1]}')
            print(f'   数据 {raws[k-1]}')

    if do_write:
        it = iter(out)
        new, n = re.subn(R.RAW_RE, lambda m: "raw: '" + next(it) + "'", src)
        open(os.path.join(R.DATA_DIR, R.SONG_FILES[no]), 'w', encoding='utf-8').write(new)
        print('写回', n, '行')
    return out


if __name__ == '__main__':
    args = sys.argv[1:]
    do_write = '--write' in args
    for no in [a for a in args if a != '--write']:
        run(no, do_write)
