import { describe, expect, it } from 'vitest'
import { decodePreset, encodePreset, normalizePreset, presetFromJson } from '../codec'
import { defaultPreset } from '../defaults'

describe('预设编解码', () => {
  it('分享码往返保持改动', () => {
    const p = defaultPreset()
    p.name = '测试'
    p.bg.blur = 42
    const back = decodePreset(encodePreset(p))
    expect(back.name).toBe('测试')
    expect(back.bg.blur).toBe(42)
  })

  it('非法数字与颜色被默认值修复', () => {
    const p: any = defaultPreset()
    p.font.size = Number.NaN
    p.lyric.nowColor = 'not-a-color'
    p.stage.width = 0
    p.bg.colors = ['bad', '#123456']
    const n = normalizePreset(p)
    expect(n.font.size).toBe(defaultPreset().font.size)
    expect(n.lyric.nowColor).toBe(defaultPreset().lyric.nowColor)
    expect(n.stage.width).toBe(1280)
    expect(n.bg.colors).toEqual(['#123456'])
  })

  it('未知版本与坏 JSON 不静默接受', () => {
    expect(() => presetFromJson({ app: 'x' })).toThrow()
    expect(() => decodePreset('RL1.not-base64')).toThrow()
  })
})
