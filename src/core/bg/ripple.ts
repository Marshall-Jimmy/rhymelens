/**
 * 涟漪落点。
 *
 * 借鉴 Mineradio 的 ripples-cover-depth：一次鼓点不是只从中心荡一圈，
 * 而是在封面上的 3×3 分区里挑 2 处同时起涟漪，并带一点抖动。
 * 落点必须是「拍号 → 坐标」的纯函数，否则导出时逐帧重算会和预览对不上。
 */

function hash(n: number): number {
  let x = n | 0
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}

export type RippleSeed = { x: number; y: number; strength: number }

/**
 * @param beat     拍号（整数）
 * @param anchor   涟漪中心（舞台内 0~1）
 * @param strength 这一拍的力度 0~1+
 * @param count    同时起几圈，默认 2（Mineradio 用 2~3）
 */
export function rippleSeeds(
  beat: number,
  anchor: { x: number; y: number },
  strength: number,
  count = 2,
): RippleSeed[] {
  const out: RippleSeed[] = []
  for (let k = 0; k < count; k++) {
    const s = beat * 17 + k * 5 + 1
    const r1 = hash(s)
    const r2 = hash(s + 1)
    const r3 = hash(s + 2)
    const gx = Math.floor(r1 * 3) - 1
    const gy = Math.floor(r2 * 3) - 1
    // 分区间距 0.28，抖动 0.025：既分散又不会跑到画面边缘
    out.push({
      x: Math.min(0.92, Math.max(0.08, anchor.x + gx * 0.28 + (r3 - 0.5) * 0.05)),
      y: Math.min(0.9, Math.max(0.1, anchor.y + gy * 0.26 + (r1 - 0.5) * 0.05)),
      strength: 0.7 + strength * 0.6 + r2 * 0.2,
    })
  }
  return out
}
