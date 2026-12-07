/**
 * 歌单导入流水线：批量歌词 → 本地解析 → 一次性落库。
 *
 * 旧路径是每首歌一次歌词 HTTP 请求 + 每首一次 Zustand 更新，
 * 150 首会有 150 次往返和 150 次全库 stringify。现在歌词由 Rust/Node
 * 并发批量取回，解析在本地跑，UI 只收到阶段性的进度事件。
 */
import { fetchLyricsBatch, toSong, type NeTrack } from './netease'
import type { Song } from '../lyrics/types'

export type ImportPhase = 'lyrics' | 'parse' | 'done'
export type ImportProgress = { phase: ImportPhase; done: number; total: number }

export type ImportOutcome = { ok: Song[]; failed: NeTrack[] }

export async function importTracks(
  tracks: NeTrack[],
  onProgress: (p: ImportProgress) => void,
): Promise<ImportOutcome> {
  const total = tracks.length
  if (!total) {
    onProgress({ phase: 'done', done: 0, total: 0 })
    return { ok: [], failed: [] }
  }

  onProgress({ phase: 'lyrics', done: 0, total })
  const lyrics = await fetchLyricsBatch(
    tracks.map((t) => t.id),
    (done) => onProgress({ phase: 'lyrics', done, total }),
  )

  const ok: Song[] = []
  const failed: NeTrack[] = []
  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i]
    try {
      ok.push(await toSong(t, lyrics[t.id]))
    } catch {
      // 批量接口漏掉的曲目再逐首试一次（上架/权限异常时能给更准的错误）
      try {
        ok.push(await toSong(t))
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
  return { ok, failed }
}
