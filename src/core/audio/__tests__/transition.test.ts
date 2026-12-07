import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CROSSFADE, crossfade, equalPowerCurve } from '../transition'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('equal-power crossfade', () => {
  it('中点是 0.707，不是线性的 0.5', () => {
    const out = equalPowerCurve(65, 'out')
    const inc = equalPowerCurve(65, 'in')
    expect(out[32]).toBeCloseTo(Math.SQRT1_2, 5)
    expect(inc[32]).toBeCloseTo(Math.SQRT1_2, 5)
  })

  it('任意时刻两轨功率恒为 1（线性交叉会掉到 0.5）', () => {
    const out = equalPowerCurve(101, 'out')
    const inc = equalPowerCurve(101, 'in')
    for (let i = 0; i < out.length; i++) {
      expect(out[i] * out[i] + inc[i] * inc[i]).toBeCloseTo(1, 6)
    }
  })

  it('端点与默认时长', () => {
    expect(equalPowerCurve(4, 'in')[0]).toBe(0)
    expect(equalPowerCurve(4, 'in')[3]).toBeCloseTo(1, 6)
    expect(DEFAULT_CROSSFADE).toBeGreaterThan(1)
  })

  it('crossfade 按等功率推进并在结束时交接', () => {
    let tick: ((now: number) => void) | undefined
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => {
      tick = cb
      return 1
    })
    vi.stubGlobal('cancelAnimationFrame', () => {})

    const a: number[] = []
    const b: number[] = []
    let done = 0
    crossfade(
      (v) => a.push(v),
      (v) => b.push(v),
      () => true,
      1,
      () => done++,
    )
    expect(a[0]).toBe(1)
    expect(b[0]).toBe(0)

    tick?.(0)
    tick?.(500)
    tick?.(1000)

    expect(a[2]).toBeCloseTo(Math.SQRT1_2, 5)
    expect(a[3]).toBeCloseTo(0, 6)
    expect(b[3]).toBeCloseTo(1, 6)
    expect(a[2] * a[2] + b[2] * b[2]).toBeCloseTo(1, 5)
    expect(done).toBe(1)
  })

  it('cancel 不触发交接回调', () => {
    let tick: ((now: number) => void) | undefined
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => {
      tick = cb
      return 1
    })
    vi.stubGlobal('cancelAnimationFrame', () => {})
    let done = 0
    const h = crossfade(() => {}, () => {}, () => true, 1, () => done++)
    tick?.(0)
    h.cancel()
    tick?.(2000)
    expect(done).toBe(0)
  })
})
