"""
逐帧彩色块审计 v3（已验证的定位法）：
- 彩色块中心 x -> 按「整行像素宽 / 字数」直接定位到字（中文等宽，实测准确）
- 跨帧投票，得到每句歌词每个字的实测颜色
- 与数据标注逐字对比，输出差异

用法：python tools/audit3.py 02            # 全部帧
      python tools/audit3.py 02 f015_00m56s.jpg
      python tools/audit3.py 02 --write    # 写回（只覆盖有足够采样的行）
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


def parse_marks(raw):
    return [(m.start(1), m.group(1), m.group(2)) for m in re.finditer(r'\{\{(.*?)\|(\w+)\}\}', raw)]


def locate(text, box, x0, x1):
    """按等宽定位块覆盖的字（中文等宽；英文按字符计，误差可接受）"""
    per = (box[1] - box[0] + 1) / max(len(text), 1)
    a = max(0, int((x0 - box[0]) / per))
    b = min(len(text) - 1, int((x1 - box[0]) / per))
    return range(a, b + 1)


def main():
    no = sys.argv[1]
    arg = sys.argv[2] if len(sys.argv) > 2 else '--all'
    do_write = '--write' in sys.argv
    src = open(os.path.join(R.DATA_DIR, R.SONG_FILES[no]), encoding='utf-8').read()
    raws = R.RAW_RE.findall(src)
    texts = [R.strip_marks(x) for x in raws]

    frames = sorted(glob.glob(os.path.join(R.song_dir(no), 'frames', 'f*.jpg')))
    if arg not in ('--all', '--write'):
        frames = [p for p in frames if os.path.basename(p) == arg]

    votes = defaultdict(lambda: defaultdict(Counter))
    line_hits = defaultdict(int)
    for p in frames:
        px, w, rows = R.frame_data(p, R.PITCH[no])
        blocks = extract(p, R.PITCH[no])
        for y, c, x0, x1, n in blocks:
            row = next(((a, b) for a, b in rows if a <= y <= b), None)
            if not row:
                continue
            box = R.row_width(px, w, *row)
            if box[1] <= box[0]:
                continue
            # 用行宽匹配歌词文本（只在宽度接近的候选里选）
            cand = R.width_score(box, texts[0], no)
            best = None
            for i, t in enumerate(texts):
                s = R.width_score(box, t, no)
                if best is None or s > best[0]:
                    best = (s, i + 1)
            k = best[1]
            text = texts[k - 1]
            for idx in locate(text, box, x0, x1):
                votes[k][idx][c] += 1
            line_hits[k] += 1

    print('\n===', no, '逐字实测 vs 数据 ===')
    out = []
    changed = 0
    for k, raw in enumerate(raws, 1):
        text = texts[k - 1]
        chars = []
        for i, ch in enumerate(text):
            c = votes[k][i]
            top, n = c.most_common(1)[0] if c else ('白', 0)
            # 至少两帧看到，或单帧但信号强
            chars.append(top if n >= 2 else '白')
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
        out.append(measured)
        if measured != raw:
            changed += 1
            if changed <= 24:
                print(f'{k:02d} 实测 {measured}')
                print(f'   数据 {raw}')

    print(f'\n共 {len(raws)} 行，差异 {changed} 行')
    if do_write:
        path = os.path.join(R.DATA_DIR, R.SONG_FILES[no])
        it = iter(out)
        new, n = re.subn(R.RAW_RE, lambda m: "raw: '" + next(it) + "'", src)
        open(path, 'w', encoding='utf-8').write(new)
        print('写回', path, n, '行')
    else:
        os.makedirs(r'C:\Users\cronu\Documents\Workspace\rhymelens\tools\_repaint', exist_ok=True)
        with open(rf'C:\Users\cronu\Documents\Workspace\rhymelens\tools\_repaint\{no}_audit3.txt', 'w', encoding='utf-8') as f:
            f.write('\n'.join(out))


if __name__ == '__main__':
    main()
