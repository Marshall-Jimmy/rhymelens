/** 批量歌词的统一结果契约；纯函数，不依赖代理或浏览器环境 */

export type LyricResult =
  | { kind: 'ok'; lrc: string; translated: string }
  | { kind: 'no_lyrics' }
  | { kind: 'retryable' | 'unavailable'; reason: string }

/** 兼容旧代理的 lyrics 结构，并把字段规范化；不把失败折成「无歌词」 */
export function classifyLyricResult(raw: any): LyricResult {
  if (!raw || typeof raw !== 'object') return { kind: 'retryable', reason: '缺少结果' }
  if (raw.kind === 'ok') {
    return {
      kind: 'ok',
      lrc: typeof raw.lrc === 'string' ? raw.lrc : '',
      translated: typeof raw.translated === 'string' ? raw.translated : '',
    }
  }
  if (raw.kind === 'no_lyrics') return { kind: 'no_lyrics' }
  if (raw.kind === 'retryable' || raw.kind === 'unavailable') {
    return { kind: raw.kind, reason: String(raw.reason || '上游失败') }
  }
  // 旧版 { lrc, translated }：有内容算 ok，空算 no_lyrics
  if (typeof raw.lrc === 'string') {
    return raw.lrc.trim()
      ? { kind: 'ok', lrc: raw.lrc, translated: String(raw.translated || '') }
      : { kind: 'no_lyrics' }
  }
  return { kind: 'retryable', reason: '未知结果结构' }
}
