"""
逐帧彩色块审计（不依赖行号对齐）：
1. 从帧里提取彩色字块（颜色 + x 范围）
2. 对每个块，按字宽常数反推「是第几个字」
3. 与该行歌词文本对照，输出「文本 + 每字实测颜色」

用法：python tools/audit2.py 03            # 审计所有帧，按歌词文本汇总
      python tools/audit2.py 03 f032_02m04s.jpg
"""
import glob
import os
import re
import sys
from collections import Counter, defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import repaint_all as R
from extract_color_blocks import extract

CN = {'红': 'red', '橙': 'orange', '黄': 'amber', '绿': 'green',
      '青': 'teal', '蓝': 'blue', '紫': 'violet', '粉': 'pink'}
EN = {v: k for k, v in CN.items()}


def main():
    no = sys.argv[1]
    src = open(os.path.join(R.DATA_DIR, R.SONG_FILES[no]), encoding='utf-8').read()
    raws = R.RAW_RE.findall(src)
    texts = [R.strip_marks(x) for x in raws]

    frames = sorted(glob.glob(os.path.join(R.song_dir(no), 'frames', 'f*.jpg')))
    arg = sys.argv[2] if len(sys.argv) > 2 else '--all'
    frames = [p for p in frames if os.path.basename(p) == arg] if arg != '--all' else frames

    # 每帧：对每个彩色块，找它属于哪一行、覆盖哪几个字
    samples = defaultdict(lambda: defaultdict(Counter))
    for p in frames:
        px, w, rows = R.frame_data(p, R.PITCH[no])
        blocks = extract(p, R.PITCH[no])
        for y, c, x0, x1, n in blocks:
            # 找到所属行
            row = next(((a, b) for a, b in rows if a <= y <= b), None)
            if not row:
                continue
            # 该行的文字像素范围
            box = R.row_width(px, w, *row)
            if box[1] <= box[0]:
                continue
            # 用宽度匹配找歌词行
            cand = sorted(((R.width_score(box, t, no), i + 1) for i, t in enumerate(texts)), reverse=True)[:5]
            # 逐字采样这一行（用最佳候选）
            _, k = cand[0]
            text = texts[k - 1]
            seq = R.sample_row(px, w, row[0], row[1], text)
            if len(seq) != len(text):
                continue
            # 只记录确实在这个块范围内的字
            lo = int((x0 - box[0]) / (box[1] - box[0] + 1) * sum(R.visible_weight(ch) for ch in text))
            hi = int((x1 - box[0]) / (box[1] - box[0] + 1) * sum(R.visible_weight(ch) for ch in text)) + 1
            # 权重->字符下标
            acc = 0.0
            chars = []
            for i, ch in enumerate(text):
                wt = R.visible_weight(ch)
                if acc >= lo and acc < hi:
                    chars.append(i)
                acc += wt
            for i in chars:
                if i < len(seq):
                    samples[k][i][c] += 1

    # 输出每行的实测标注
    print('\n===', no, '按彩色块采样的标注 ===')
    for k in sorted(samples):
        raw = raws[k - 1]
        text = texts[k - 1]
        chars = []
        for i, ch in enumerate(text):
            c = samples[k][i]
            top, n = c.most_common(1)[0] if c else ('白', 0)
            chars.append(top if n >= 1 else '白')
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
        measured = ''.join(pieces)
        flag = '  <<<' if measured != raw else ''
        print(f'{k:02d} 实测 {measured}')
        if flag:
            print(f'   数据 {raw}')


if __name__ == '__main__':
    main()
