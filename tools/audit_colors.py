"""
逐帧像素采样审计：对指定曲目的一帧，按「歌词行文本」逐字采样颜色，
与数据文件里的标注逐字对比，列出差异，供人工核定。

用法：python tools/audit_colors.py 03 f032_02m04s.jpg
      python tools/audit_colors.py 03 --all       # 审计全部帧，按行汇总投票
"""
import glob
import os
import re
import sys
from collections import Counter, defaultdict

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import repaint_all as R


def mark_cover(marks):
    s = set()
    for m in marks:
        c = m[1]
        for i in range(len(c)):
            s.add(m[0] + i)
    return s


def parse_marks(raw):
    out = []
    for m in re.finditer(r'\{\{(.*?)\|(\w+)\}\}', raw):
        out.append((m.start(1), m.group(1)))
    return out


def strip(raw):
    return re.sub(r'\{\{(.*?)\|\w+\}\}', r'\1', raw)


def audit_frame(no, path, top=1):
    src = open(os.path.join(R.DATA_DIR, R.SONG_FILES[no]), encoding='utf-8').read()
    raws = R.RAW_RE.findall(src)
    px, w, rows = R.frame_data(path, R.PITCH[no])
    votes = defaultdict(lambda: defaultdict(Counter))
    for r, (y0, y1) in enumerate(rows):
        k = top + r
        if k < 1 or k > len(raws):
            continue
        text = strip(raws[k - 1])
        seq = R.sample_row(px, w, y0, y1, text)
        if len(seq) != len(text):
            continue
        for i, c in enumerate(seq):
            votes[k][i][c] += 1
    return raws, votes


def fmt_diff(raw, votes):
    text = strip(raw)
    marks = dict(parse_marks(raw))
    got = []
    for i, ch in enumerate(text):
        c = votes[i]
        observed = c.most_common(1)[0][0] if c else '?'
        expected = None
        for pos, word in marks.items():
            if pos <= i < pos + len(word):
                expected = expected or '彩'
        # 标出「数据有颜色但像素看白」或反过来
        flag = ''
        if expected and observed == '白':
            flag = '!'
        elif not expected and observed != '白' and observed != '?':
            flag = '+'
        got.append(ch if not flag else f'[{ch}{flag}]')
    return ''.join(got), len([x for x in got if '[' in x])


def main():
    no = sys.argv[1]
    arg = sys.argv[2]
    frames = sorted(glob.glob(os.path.join(R.song_dir(no), 'frames', 'f*.jpg')))
    if arg == '--all':
        selected = frames
    else:
        selected = [p for p in frames if os.path.basename(p) == arg]
        if not selected:
            selected = [frames[int(arg)]]
    tops = []
    for p in selected:
        raws, votes = audit_frame(no, p)
        # 估算 top：对前 3 行，各在所有歌词行里找宽度最接近的，取连续的一段
        px, w, rows = R.frame_data(p, R.PITCH[no])
        if not rows:
            continue
        cands = []
        for r in range(min(3, len(rows))):
            box = R.row_width(px, w, *rows[r])
            sc = sorted(((R.width_score(box, strip(raws[i - 1]), no), i) for i in range(1, len(raws) + 1)), reverse=True)
            cands.append([i for _, i in sc[:6]])
        best = None
        for k in cands[0]:
            score = sum(1 for c in cands if k + cands[0].index(k) in c)
            for d in range(1, len(cands)):
                if k + d in cands[d]:
                    score += 1
            if best is None or score > best[0]:
                best = (score, k)
        top = best[1] if best else 1
        tops.append((os.path.basename(p), top))
        print('\n---', os.path.basename(p), 'top≈', top, '---')
        shown = 0
        for k in range(top, min(top + len(rows), len(raws) + 1)):
            if k not in votes:
                continue
            s, n = fmt_diff(raws[k - 1], votes[k])
            if n:
                print(f'{k:02d} {s}   ({raws[k-1][:60]})')
                shown += 1
            if shown >= 14:
                break
    print('\n各帧估算 top:', tops[:20])


if __name__ == '__main__':
    main()
