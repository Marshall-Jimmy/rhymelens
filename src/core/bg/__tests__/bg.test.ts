import { describe, expect, it } from 'vitest'
import { ART_ZOOM, coverToScreen } from '../geom'
import { hexRgb, veilRgb } from '../palette'
import { rippleSeeds } from '../ripple'

describe('coverToScreen 封面 → 屏幕映射', () => {
  it('封面中心永远落在屏幕中心', () => {
    const [x, y] = coverToScreen(0.5, 0.5, 1280, 720)
    expect(x).toBeCloseTo(0.5, 5)
    expect(y).toBeCloseTo(0.5, 5)
  })

  it('16:9 屏 + 1.24 倍放大时，可见宽度约为封面的 81%', () => {
    // side = 1280 * 1.24 = 1587.2 → 可见比例 fw = 1280/1587.2 ≈ 0.8065
    const [x0] = coverToScreen(0, 0.5, 1280, 720)
    const [x1] = coverToScreen(1, 0.5, 1280, 720)
    expect(x0).toBe(0)
    expect(x1).toBe(1)
    const fw = 1280 / (1280 * ART_ZOOM)
    const [xc] = coverToScreen(0.5 - fw / 2, 0.5, 1280, 720)
    expect(xc).toBeCloseTo(0, 4)
  })

  it('可视范围外的点被夹到边缘，不会跑出画面', () => {
    const [x, y] = coverToScreen(0, 0, 1280, 720)
    expect(x).toBeGreaterThanOrEqual(0)
    expect(y).toBeGreaterThanOrEqual(0)
    const [x2, y2] = coverToScreen(1, 1, 1280, 720)
    expect(x2).toBeLessThanOrEqual(1)
    expect(y2).toBeLessThanOrEqual(1)
  })

  it('竖屏时可见高度小于宽度方向，映射仍然可逆地落在 0~1', () => {
    const [x, y] = coverToScreen(0.3, 0.7, 720, 1280)
    expect(x).toBeGreaterThanOrEqual(0)
    expect(x).toBeLessThanOrEqual(1)
    expect(y).toBeGreaterThanOrEqual(0)
    expect(y).toBeLessThanOrEqual(1)
  })
})

describe('颜色工具', () => {
  it('hexRgb 解析 3 位与 6 位 hex', () => {
    expect(hexRgb('#ff0000')).toBe('255,0,0')
    expect(hexRgb('#0f0')).toBe('0,255,0')
  })

  it('hexRgb 遇到坏值给一个能用的兜底', () => {
    expect(hexRgb('')).toBe('120,140,255')
    expect(hexRgb('nope')).toBe('120,140,255')
  })

  it('veilRgb 输出很暗的近黑，且只带一点点色相', () => {
    const warm = veilRgb('#ff4d5e').split(',').map(Number)
    const cool = veilRgb('#4aa6ff').split(',').map(Number)
    // 都必须是暗的
    for (const c of [...warm, ...cool]) expect(c).toBeLessThan(60)
    // 暖色封面的遮罩红 > 蓝，冷色封面的遮罩蓝 > 红：色相方向保留
    expect(warm[0]).toBeGreaterThan(warm[2])
    expect(cool[2]).toBeGreaterThan(cool[0])
  })
})

describe('涟漪落点', () => {
  it('同一拍算出的落点完全一致（导出才能逐帧复现）', () => {
    const a = rippleSeeds(42, { x: 0.5, y: 0.42 }, 0.8)
    const b = rippleSeeds(42, { x: 0.5, y: 0.42 }, 0.8)
    expect(a).toEqual(b)
  })

  it('一拍 2 处，都落在 0~1 内，且不会挤在同一点', () => {
    const seeds = rippleSeeds(7, { x: 0.5, y: 0.42 }, 0.6)
    expect(seeds).toHaveLength(2)
    for (const s of seeds) {
      expect(s.x).toBeGreaterThanOrEqual(0.08)
      expect(s.x).toBeLessThanOrEqual(0.92)
      expect(s.y).toBeGreaterThanOrEqual(0.1)
      expect(s.y).toBeLessThanOrEqual(0.9)
    }
    expect(Math.hypot(seeds[0].x - seeds[1].x, seeds[0].y - seeds[1].y)).toBeGreaterThan(0.02)
  })
})
