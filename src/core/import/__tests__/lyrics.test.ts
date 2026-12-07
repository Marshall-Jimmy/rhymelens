import { describe, expect, it } from 'vitest'
import { classifyLyricResult } from '../lyricResult'

describe('批量歌词结果契约', () => {
  it('200 有词 = ok，200 空词 = no_lyrics', () => {
    expect(classifyLyricResult({ kind: 'ok', lrc: '[00:00]词', translated: '' })).toMatchObject({
      kind: 'ok',
      lrc: '[00:00]词',
    })
    expect(classifyLyricResult({ kind: 'no_lyrics' })).toEqual({ kind: 'no_lyrics' })
  })

  it('失败不能被折成无歌词', () => {
    expect(classifyLyricResult({ kind: 'retryable', reason: '429' }).kind).toBe('retryable')
    expect(classifyLyricResult({ kind: 'unavailable', reason: '403' }).kind).toBe('unavailable')
    expect(classifyLyricResult(undefined).kind).toBe('retryable')
  })

  it('兼容旧代理的 lyrics 结构', () => {
    expect(classifyLyricResult({ lrc: '词' })).toMatchObject({ kind: 'ok', lrc: '词' })
    expect(classifyLyricResult({ lrc: '' })).toEqual({ kind: 'no_lyrics' })
  })
})
