"""
从行图里逐行提取彩色段（精确），输出 JSON：
  { 曲目: [ {span_index, colors:[{color,x0,x1}], width} ] }

行图是原片裁出的歌词行，颜色未经二次处理，比从视频帧采样更可靠。
"""
import glob
import json
import os
import sys
from collections import defaultdict

from PIL import Image

LINES = r'C:\Users\cronu\Documents\Workspace\rhymelens\tools\_lines'
OUT = r'C:\Users\cronu\Documents\Workspace\rhymelens\tools\_repaint\line_colors.json'


def spans_of(im):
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
    return spans


def color_of(r, g, b):
    import colorsys
    h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    if s < 0.5 or v < 0.35:
        return None
    if 0.78 <= h <= 0.88 and r > 150 and b > 150 and g < 110:
        return '品红'
    if h > 0.93 and r > 150 and g < 110 and b > 60:
        return '玫红'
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


def main():
    result = {}
    for prefix in sorted({os.path.basename(f).rsplit('_L', 1)[0] for f in glob.glob(os.path.join(LINES, '*_L*.png'))}):
        rows = []
        for f in sorted(glob.glob(os.path.join(LINES, prefix + '_L*.png'))):
            im = Image.open(f).convert('RGB')
            W, H = im.size
            px = im.load()
            for y0, y1 in spans_of(im):
                cols = [x for x in range(W) if any(sum(px[x, y]) > 40 for y in range(y0, y1 + 1))]
                if not cols:
                    continue
                # 逐列主色
                col_colors = []
                for x in cols:
                    cnt = defaultdict(int)
                    for y in range(y0, y1 + 1):
                        c = color_of(*px[x, y])
                        if c:
                            cnt[c] += 1
                    col_colors.append(max(cnt, key=cnt.get) if cnt else None)
                # 合并同色连续段
                segs = []
                cur = None
                for i, c in enumerate(col_colors):
                    if c is None:
                        continue
                    if cur and cur['color'] == c and i - cur['i1'] <= 3:
                        cur['i1'] = i
                    else:
                        if cur:
                            segs.append(cur)
                        cur = {'color': c, 'i0': i, 'i1': i}
                if cur:
                    segs.append(cur)
                rows.append({
                    'file': os.path.basename(f),
                    'y0': y0, 'y1': y1,
                    'x0': cols[0], 'x1': cols[-1],
                    'ncols': len(cols),
                    'segs': segs,
                })
        result[prefix[:2]] = rows
        print(prefix[:2], 'rows', len(rows), 'colored', sum(len(r['segs']) for r in rows))

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump(result, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False)


if __name__ == '__main__':
    main()
