"""
从帧里直接提取彩色字块（颜色 + 横向范围 + 行），不依赖歌词行号对齐。

用法：python tools/extract_color_blocks.py 03 f032_02m04s.jpg
"""
import colorsys
import glob
import os
import sys
from collections import defaultdict

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import repaint_all as R


def color_name(r, g, b):
    h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    if s < 0.5 or v < 0.35:
        return None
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


def extract(path, pitch):
    im = Image.open(path).convert('RGB')
    W, H = im.size
    im = im.crop((0, 0, int(W * 0.68), H))
    px = im.load()
    # 行区间（复用探测）
    _, _, rows = R.frame_data(path, pitch)

    result = []
    for y0, y1 in rows:
        # 每一列的主色统计
        cols = []
        for x in range(im.width):
            cnt = defaultdict(int)
            for y in range(y0, y1 + 1):
                c = color_name(*px[x, y])
                if c:
                    cnt[c] += 1
            cols.append(cnt)

        # 同色连续段（允许 1~2 列白色间隔）
        spans = []
        cur = None
        gap = 0
        for x, cnt in enumerate(cols):
            if not cnt:
                gap += 1
                continue
            c = max(cnt, key=cnt.get)
            if cnt[c] < 2:
                gap += 1
                continue
            if cur and cur['c'] == c and gap <= 3:
                cur['x1'] = x
                cur['n'] += cnt[c]
            else:
                if cur:
                    spans.append(cur)
                cur = {'c': c, 'x0': x, 'x1': x, 'n': cnt[c]}
            gap = 0
        if cur:
            spans.append(cur)

        # 合并太窄的碎片
        merged = []
        for s in spans:
            if merged and merged[-1]['c'] == s['c'] and s['x0'] - merged[-1]['x1'] <= 6:
                merged[-1]['x1'] = s['x1']
                merged[-1]['n'] += s['n']
            else:
                merged.append(s)
        for s in merged:
            if s['x1'] - s['x0'] < 8:
                continue
            result.append((y0, s['c'], s['x0'], s['x1'], s['n']))
    return result


def main():
    no = sys.argv[1]
    frames = sorted(glob.glob(os.path.join(R.song_dir(no), 'frames', 'f*.jpg')))
    arg = sys.argv[2]
    selected = [p for p in frames if os.path.basename(p) == arg] if arg != '--all' else frames[::5]
    for p in selected:
        blocks = extract(p, R.PITCH[no])
        print('\n---', os.path.basename(p), 'blocks', len(blocks), '---')
        for y, c, x0, x1, n in blocks[:24]:
            print(f'  y={y:4d} {c} x={x0:4d}-{x1:4d} w={x1-x0+1:4d} n={n}')


if __name__ == '__main__':
    main()
