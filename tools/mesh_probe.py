"""
封面「结构色场」原型对比。
目标：背景既要柔和，又要能一眼看出颜色布局来自封面（而不是随机渐变）。

跑法：python tools/mesh_probe.py [输出.png]
输出一张对比表：每行一张封面，列为
  原图 / 现在的做法(blur92+sat185+veil) / 网格色场 6x4 / 8x5 / 10x6 / 8x5+幽灵封面
"""
import sys
import os
from PIL import Image, ImageFilter, ImageChops, ImageDraw, ImageEnhance

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, H = 1280, 720


def cover_fit(im, w, h, scale=1.0):
    iw, ih = im.size
    s = max(w / iw, h / ih) * scale
    dw, dh = int(iw * s + 0.5), int(ih * s + 0.5)
    base = Image.new('RGB', (w, h), (8, 8, 13))
    base.paste(im.resize((dw, dh), Image.LANCZOS), ((w - dw) // 2, (h - dh) // 2))
    return base


def current_way(im):
    """现有实现：放大 1.52 倍 + blur 92 + saturate 185% + brightness 0.9 + 压暗遮罩"""
    bg = cover_fit(im, W, H, 1.52)
    bg = bg.filter(ImageFilter.GaussianBlur(92 * 0.8))
    bg = ImageEnhance.Color(bg).enhance(1.85)
    bg = ImageEnhance.Brightness(bg).enhance(0.9)
    veil = Image.new('L', (W, H))
    d = ImageDraw.Draw(veil)
    for y in range(H):
        t = y / H
        # 近似 css 里那条 linear-gradient(180deg, .42 / .18 / .52 / .9)
        if t < 0.30:
            a = 0.42 + (0.18 - 0.42) * (t / 0.30)
        elif t < 0.78:
            a = 0.18 + (0.52 - 0.18) * ((t - 0.30) / 0.48)
        else:
            a = 0.52 + (0.9 - 0.52) * ((t - 0.78) / 0.22)
        d.line([(0, y), (W, y)], fill=int(a * 255))
    dark = Image.new('RGB', (W, H), (6, 6, 10))
    out = Image.composite(dark, bg, veil)
    return out


def mesh(im, cols, rows, radius_k=1.35, alpha=0.9, sat=1.12, grid_res=48):
    """把封面缩成 cols*3 x rows*3 的小图，按格取均色，再用大半径径向渐变铺开。"""
    small = Image.new('RGB', (W, H), (8, 8, 13))
    src = cover_fit(im, W, H)
    tmp = src.resize((grid_res * cols, grid_res * rows), Image.LANCZOS)

    cells = []
    for cy in range(rows):
        for cx in range(cols):
            box = (cx * grid_res, cy * grid_res, (cx + 1) * grid_res, (cy + 1) * grid_res)
            tile = tmp.crop(box).resize((8, 8), Image.LANCZOS)
            px = list(tile.getdata())
            r = sum(p[0] for p in px) // len(px)
            g = sum(p[1] for p in px) // len(px)
            b = sum(p[2] for p in px) // len(px)
            cells.append((cx, cy, (r, g, b)))

    # 底层：整图均色，避免色斑之间露底色
    allpx = list(src.resize((32, 18), Image.LANCZOS).getdata())
    mean = tuple(sum(p[i] for p in allpx) // len(allpx) for i in range(3))
    out = Image.new('RGB', (W, H), mean)

    # 用低分辨率画径向渐变：每个格子画一个柔和的色团，然后放大
    lw, lh = 320, 180
    layer = Image.new('RGB', (lw, lh), mean)
    cw, ch = lw / cols, lh / rows
    r_px = int(max(cw, ch) * radius_k)
    for cx, cy, col in cells:
        px = (cx + 0.5) * cw
        py = (cy + 0.5) * ch
        # 逐层叠一个圆形渐变（用 alpha 蒙版做羽化）
        mask = Image.new('L', (lw, lh), 0)
        md = ImageDraw.Draw(mask)
        steps = 12
        for i in range(steps):
            rad = r_px * (1 - i / steps)
            a = int(255 * alpha * (1 - (i / steps)) ** 1.6)
            md.ellipse([px - rad, py - rad, px + rad, py + rad], fill=a)
        mask = mask.filter(ImageFilter.GaussianBlur(r_px * 0.22))
        solid = Image.new('RGB', (lw, lh), col)
        layer = Image.composite(solid, layer, mask)

    out = layer.resize((W, H), Image.BICUBIC)
    out = ImageEnhance.Color(out).enhance(sat)
    return out


def veil(out, top=0.34, mid=0.20, bottom=0.86):
    m = Image.new('L', (W, H))
    d = ImageDraw.Draw(m)
    for y in range(H):
        t = y / H
        if t < 0.34:
            a = top + (mid - top) * (t / 0.34)
        elif t < 0.78:
            a = mid + 0.06 * ((t - 0.34) / 0.44)
        else:
            a = mid + 0.06 + (bottom - mid) * ((t - 0.78) / 0.22)
        d.line([(0, y), (W, y)], fill=int(a * 255))
    dark = Image.new('RGB', (W, H), (6, 6, 10))
    return Image.composite(dark, out, m)


def ghost(out, im, blur=22, alpha=0.16):
    """幽灵层：封面本身以很淡的比例叠在上面，让"这是那张封面"真的能被看见"""
    g = cover_fit(im, W, H).filter(ImageFilter.GaussianBlur(blur))
    blended = ImageChops.soft_light(out, g) if hasattr(ImageChops, 'soft_light') else out
    return Image.blend(out, blended, alpha * 2)


def label(img, text):
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, img.width, 18], fill=(0, 0, 0))
    d.text((6, 5), text, fill=(255, 255, 255))
    return img


def soft(im, blur=26, sat=1.0, bright=0.82, contrast=1.0, scale=1.28):
    """自然色柔光：几乎不加工，只降亮度和一点点对比，保住封面自己的颜色"""
    bg = cover_fit(im, W, H, scale).filter(ImageFilter.GaussianBlur(blur))
    bg = ImageEnhance.Color(bg).enhance(sat)
    bg = ImageEnhance.Brightness(bg).enhance(bright)
    bg = ImageEnhance.Contrast(bg).enhance(contrast)
    return bg


def main():
    outs = sys.argv[1] if len(sys.argv) > 1 else 'mesh_compare.png'
    covers = ['_gta', '01', '02', '03', '04']
    variants = [
        ('现在的做法 blur92', lambda im: veil(current_way(im))),
        ('自然柔光 blur26', lambda im: veil(soft(im, 26))),
        ('柔光26 + 幽灵', lambda im: veil(ghost(soft(im, 26), im, 18, 0.3))),
        ('色场 8x5 自然色', lambda im: veil(mesh(im, 8, 5, 1.35, sat=1.0))),
        ('色场 8x5 + 幽灵', lambda im: veil(ghost(mesh(im, 8, 5, 1.35, sat=1.0), im, 18, 0.3))),
    ]
    tw, th = 420, 236
    sheet = Image.new('RGB', (tw * (len(variants) + 1), th * len(covers)), (0, 0, 0))
    for row, c in enumerate(covers):
        im = Image.open(os.path.join(ROOT, 'public/covers', c + '.jpg')).convert('RGB')
        cell = label(im.resize((tw, th), Image.LANCZOS).copy(), f'{c} 原图')
        sheet.paste(cell, (0, row * th))
        for col, (name, fn) in enumerate(variants, start=1):
            cell = label(fn(im).resize((tw, th), Image.LANCZOS).copy(), name)
            sheet.paste(cell, (col * tw, row * th))
    sheet.save(os.path.join(ROOT, outs))
    print('saved', outs, sheet.size)


if __name__ == '__main__':
    main()
