/**
 * 歌单导入流水线：批量歌词 → 本地解析 → 一次性落库。
 *
 * 旧路径是每首歌一次歌词 HTTP 请求 + 每首一次 Zustand 更新，
 * 150 首会有 150 次往返和 150 次全库 stringify。现在歌词由 Rust/Node
 * 并发批量取回，解析在本地跑，UI 只收到阶段性的进度事件。
 *
 * 批量结果带明确状态：只有 retryable / 缺失项才重试，max 一次；
 * no_lyrics 是上游的确定回答，unavailable 保留原因，都不再重复打上游。
 */
import {
  fetchLyricsBatch,
  fetchLyricResult,
  toSong,
  type LyricResult,
  type NeTrack,
} from './netease'
import { runBatch } from './batch'
import { throwIfAborted } from './cancel'
import type { Song } from '../lyrics/types'

export type ImportPhase = 'lyrics' | 'parse' | 'done'
export type ImportProgress = { phase: ImportPhase; done: number; total: number }
export type ImportOutcome = { ok: Song[]; failed: NeTrack[]; pendingLyric: number[] }

export async function importTracks(
  tracks: NeTrack[],
  onProgress: (p: ImportProgress) => void,
  signal?: AbortSignal,
): Promise<ImportOutcome> {
  const total = tracks.length
  if (!total) {
    onProgress({ phase: 'done', done: 0, total: 0 })
    return { ok: [], failed: [], pendingLyric: [] }
  }

  onProgress({ phase: 'lyrics', done: 0, total })
  const results = await fetchLyricsBatch(
    tracks.map((t) => t.id),
    (done) => onProgress({ phase: 'lyrics', done, total }),
    signal,
  )

  // 只对 retryable / 缺失项做一次有界并发重试，保序由 runBatch 负责
  const needRetry = tracks
    .filter((t) => {
      const r = results[t.id]
      return !r || r.kind === 'retryable'
    })
    .map((t) => t.id)
  throwIfAborted(signal)
  if (needRetry.length) {
    const retried = await runBatch(needRetry, 4, async (id) => {
      try {
        return { id, result: await fetchLyricResult(id, signal) }
      } catch (e: any) {
        return { id, result: { kind: 'retryable' as const, reason: e?.message || '重试失败' } }
      }
    })
    for (const { id, result } of retried.ok) results[id] = result
  }

  const ok: Song[] = []
  const failed: NeTrack[] = []
  const pendingLyric: number[] = []
  for (let i = 0; i < tracks.length; i++) {
    throwIfAborted(signal)
    const t = tracks[i]
    const r: LyricResult | undefined = results[t.id]
    if (r?.kind === 'ok') {
      try {
        ok.push(await toSong(t, { lrc: r.lrc, translated: r.translated }, signal))
      } catch {
        failed.push(t)
      }
    } else {
      // 歌词没拿到不丢歌：照常导入，标记为「歌词待补齐」
      pendingLyric.push(t.id)
      try {
        ok.push(await toSong(t, { lrc: '', translated: '' }, signal))
      } catch {
        failed.push(t)
      }
    }
    // 让出主线程：500 首的 LRC 解析不该把进度条冻住
    if ((i + 1) % 20 === 0 || i === tracks.length - 1) {
      onProgress({ phase: 'parse', done: i + 1, total })
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
  }
  onProgress({ phase: 'done', done: total, total })
  return { ok, failed, pendingLyric }
}
