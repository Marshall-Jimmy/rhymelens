"""
逐帧像素采样重建配色 v4（签名匹配定位）。

思路：
1. 用数据里已有的标注，生成每句歌词的「预期颜色签名」（20 等分，每格取该位置字的颜色）
2. 对每帧的每一行算实测签名，与预期签名匹配，自动定位帧顶部是哪句
3. 跨帧逐字采样 + 投票，得到实测颜色
4. 与数据对比 / 写回

用法：python tools/repaint_v4.py 03
      python tools/repaint_v4.py 03 --write
"""
import glob
import os
import re
import sys
from collections import Counter, defaultdict
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import repaint_all as R

CN = {'红': 'red', '橙': 'orange', '黄': 'amber', '绿': 'green',
      '青': 'teal', '蓝': 'blue', '紫': 'violet', '粉': 'pink',
      '品红': 'magenta', '玫红': 'rose'}
EN = {v: k for k, v in CN.items()}
CJK = lambda ch: '\u4e00' <= ch <= '\u9fff'


def expected_sig(text, marks, n=20):
    """按数据标注生成预期颜色签名：每格取覆盖该位置的字的颜色"""
    cover = {}
    for at, word, color in marks:
        for i in range(len(word)):
            cover[at + i] = EN.get(color, '白')
    # 字符 -> 20 格（按字宽权重）
    weights = [R.visible_weight(c) for c in text]
    total = sum(weights) or 1
    acc = 0.0
    char_at = []
    for i, wt in enumerate(weights):
        char_at.append(min(n - 1, int(acc / total * n)))
        acc += wt
    sig = ['白'] * n
    for i, ch in enumerate(text):
        c = cover.get(i, '白')
        g = char_at[i]
        if c != '白':
            sig[g] = c
    return ''.join(sig)


def parse_marks(raw):
    return [(m.start(), m.group(1), m.group(2)) for m in re.finditer(r'\{\{(.*?)\|(\w+)\}\}', raw)]


def sim(a, b):
    n = min(len(a), len(b))
    if not n:
        return 0
    s = 0
    for x, y in zip(a[:n], b[:n]):
        if x == y == '白':
            s += 0.15
        elif x == y:
            s += 1
        elif x == '白' or y == '白':
            s -= 0.4
    return s / n


def main():
    no = sys.argv[1]
    do_write = '--write' in sys.argv
    src = open(os.path.join(R.DATA_DIR, R.SONG_FILES[no]), encoding='utf-8').read()
    raws = R.RAW_RE.findall(src)
    texts = [R.strip_marks(x) for x in raws]
    expect = [expected_sig(t, parse_marks(r)) for t, r in zip(texts, raws)]

    frames = sorted(glob.glob(os.path.join(R.song_dir(no), 'frames', 'f*.jpg')))
    samples = defaultdict(lambda: defaultdict(Counter))
    top_log = []
    for p in frames:
        px, w, rows = R.frame_data(p, R.PITCH[no])
        if len(rows) < 4:
            continue
        sigs = [R.row_signature(px, w, a, b) for a, b in rows]
        # 找顶部行号：使前 4 行签名与预期最匹配
        best = None
        for off in range(1, len(texts) - len(rows) + 2):
            score = 0
            for r, sig in enumerate(sigs[:5]):
                score += sim(sig, expect[off + r - 1])
            if best is None or score > best[0]:
                best = (score, off)
        off = best[1]
        top_log.append((os.path.basename(p), off, round(best[0], 2)))
        if best[0] < 0.35:   # 片头/间奏/无法定位，跳过
            continue
        for r, (y0, y1) in enumerate(rows):
            k = off + r
            if k < 1 or k > len(texts):
                continue
            text = texts[k - 1]
            seq = R.sample_row(px, w, y0, y1, text)
            if len(seq) != len(text):
                continue
            for i, c in enumerate(seq):
                samples[k][i][c] += 1

    out = []
    changed = 0
    for k, raw in enumerate(raws, 1):
        text = texts[k - 1]
        chars = []
        for i in range(len(text)):
            c = samples[k][i]
            top, n = c.most_common(1)[0] if c else ('白', 0)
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
                pieces.append('{{%s|%s}}' % (word, CN[chars[i]]))
            i = j
        if plain:
            pieces.append(plain)
        out.append(''.join(pieces))
        if out[-1] != raw:
            changed += 1

    print('\n===', no, '===', '帧', len(top_log), '差异行', changed, '/', len(raws))
    print('top 样本', top_log[:6], '...', top_log[-4:])
    for k in range(1, min(len(raws) + 1, 20)):
        if out[k - 1] != raws[k - 1]:
            print(f'{k:02d} 实测 {out[k-1]}')
            print(f'   数据 {raws[k-1]}')

    os.makedirs(r'C:\Users\cronu\Documents\Workspace\rhymelens\tools\_repaint', exist_ok=True)
    with open(rf'C:\Users\cronu\Documents\Workspace\rhymelens\tools\_repaint\{no}_v4.txt', 'w', encoding='utf-8') as f:
        f.write('\n'.join(out))
    if do_write:
        it = iter(out)
        new, n = re.subn(R.RAW_RE, lambda m: "raw: '" + next(it) + "'", src)
        open(os.path.join(R.DATA_DIR, R.SONG_FILES[no]), 'w', encoding='utf-8').write(new)
        print('写回', n, '行')


if __name__ == '__main__':
    main()
