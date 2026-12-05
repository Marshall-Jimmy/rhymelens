/**
 * 封面 → 屏幕的几何映射。
 *
 * 屏幕上的封面是「按 cover 铺满舞台，再放大 ART_ZOOM 倍」，导出时也是同一套算法，
 * 所以光晕位置、显影层、结构层在两边必须用同一个映射，否则导出的画面和预览会对不上。
 */
export const ART_ZOOM = 1.24

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

/** 封面 0~1 坐标里的点，落到屏幕上的 0~1 位置（超出可视范围会被夹到边缘） */
export function coverToScreen(x: number, y: number, w: number, h: number, zoom = ART_ZOOM) {
  const side = Math.max(w, h) * zoom
  const fw = Math.min(1, w / side)
  const fh = Math.min(1, h / side)
  return [clamp01((x - (0.5 - fw / 2)) / fw), clamp01((y - (0.5 - fh / 2)) / fh)] as const
}
