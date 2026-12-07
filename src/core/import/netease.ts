import type { LyricLine, Song } from '../lyrics/types'
import { extractSharedUrl, parseLrc, parsePlaylistId } from './lrc'
import { apiFetch, hasApiBase, apiUrl, DESKTOP_PROXY_PORT } from './apiBase'
import { classifyLyricResult, type LyricResult } from './lyricResult'
import { throwIfAborted } from './cancel'

const API = '/ne'

/** 桌面端（tauri://）没有本地服务，只能退回直连；浏览器端一律走同源转发 */
const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

export const isVip = (fee?: number) => fee === 1 || fee === 4

export type NeTrack = {
  id: number
  name: string
  artist: string
  duration: number
  album?: string
  cover?: string
  fee?: number
}

export type NePlaylist = {
  id: string
  name: string
  cover?: string
  description?: string
  tracks: NeTrack[]
}

/** 图片加尺寸参数，封面从几百 KB 降到几十 KB */
function sized(url?: string, size = 400) {
  if (!url) return undefined
  return url.startsWith('http') ? `${url}?param=${size}y${size}` : url
}

function toTrack(t: any): NeTrack | null {
  if (!t?.id) return null
  return {
    id: t.id,
    name: t.name || '未命名',
    artist: (t.ar || []).map((a: any) => a.name).filter(Boolean).join(' / ') || '未知',
    duration: Math.round((t.dt || 0) / 1000),
    album: t.al?.name,
    cover: sized(t.al?.picUrl, 200),
    fee: t.fee,
  }
}

/**
 * 歌单详情接口只带回前几首完整曲目，其余只有 trackIds。
 * 按 id 分批（每批 100 首）向 /api/v3/song/detail 换详情，保证整歌单都能列出。
 */
async function fetchTrackDetails(ids: number[], signal?: AbortSignal): Promise<NeTrack[]> {
  const out: NeTrack[] = []
  for (let i = 0; i < ids.length; i += 100) {
    throwIfAborted(signal)
    const batch = ids.slice(i, i + 100)
    if (!batch.length) continue
    try {
      const r = await apiFetch(`${API}/api/v3/song/detail`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'c=' + encodeURIComponent(JSON.stringify(batch.map((id) => ({ id })))),
        signal,
      })
      if (!r.ok) continue
      const j = await r.json()
      for (const song of j?.songs || []) {
        const t = toTrack(song)
        if (t) out.push(t)
      }
    } catch {
      // 单批失败不拖垮整个歌单
    }
  }
  return out
}

/** 把「分享文本 / 完整链接 / 163cn.tv 短链 / 纯数字」统一成歌单 ID。
 *  短链要先经服务端跟随 302；浏览器直接 fetch 会被 CORS 挡掉，拿不到最终 URL。
 */
export async function resolvePlaylistId(input: string, signal?: AbortSignal): Promise<string | null> {
  const direct = parsePlaylistId(input)
  if (direct) return direct
  const url = extractSharedUrl(input)
  if (!url || !/^https?:\/\//i.test(url)) return null
  try {
    // 短链会变（同一个短码可能被改指向），别吃 10 分钟的缓存
    const r = await apiFetch(`${API}/resolve?url=${encodeURIComponent(url)}&_=${Date.now()}`, { signal })
    if (!r.ok) return null
    const j = await r.json()
    return j?.id || parsePlaylistId(j?.finalUrl || '')
  } catch {
    return null
  }
}

export async function fetchPlaylist(id: string, signal?: AbortSignal): Promise<NePlaylist> {
  const r = await apiFetch(`${API}/api/v6/playlist/detail?id=${encodeURIComponent(id)}`, { signal })
  if (!r.ok) throw new Error(`歌单请求失败（HTTP ${r.status}）`)
  const j = await r.json()
  if (j?.code && j.code !== 200) throw new Error(j.message || `接口返回 ${j.code}`)
  const pl = j.playlist
  if (!pl) throw new Error('没有拿到歌单，确认一下 ID 或链接是否完整')

  let tracks: NeTrack[] = (pl.tracks || []).map(toTrack).filter(Boolean)
  const trackIds: number[] = (pl.trackIds || []).map((x: any) => Number(x.id)).filter(Boolean)

  // 详情数量明显少于 trackIds 时才补拉，避免多一次请求
  if (trackIds.length > tracks.length) {
    const detailed = await fetchTrackDetails(trackIds, signal)
    if (detailed.length) {
      // 按 trackIds 原序排列，保留歌单顺序
      const byId = new Map(detailed.map((t) => [t.id, t]))
      tracks = trackIds.map((tid) => byId.get(tid)).filter((t): t is NeTrack => !!t)
    }
  }

  if (!tracks.length) throw new Error('这个歌单没有可读取的曲目，或已被设为私密')

  return {
    id: String(pl.id),
    name: pl.name || '未命名歌单',
    cover: sized(pl.coverImgUrl, 400),
    description: pl.description?.trim() || undefined,
    tracks,
  }
}

export type LyricPayload = { lrc: string; translated: string }

export async function fetchLyricResult(songId: number, signal?: AbortSignal): Promise<LyricResult> {
  const r = await apiFetch(`${API}/api/song/lyric?id=${songId}&lv=-1&kv=-1&tv=-1`, { signal })
  if (!r.ok) {
    return {
      kind: r.status === 429 || r.status >= 500 ? 'retryable' : 'unavailable',
      reason: `HTTP ${r.status}`,
    }
  }
  let j: any = null
  try {
    j = await r.json()
  } catch {
    return { kind: 'retryable', reason: '上游不是 JSON' }
  }
  return classifyLyricResult(j)
}

export async function fetchLyric(songId: number, signal?: AbortSignal): Promise<LyricPayload> {
  const r = await fetchLyricResult(songId, signal)
  return r.kind === 'ok' ? { lrc: r.lrc, translated: r.translated } : { lrc: '', translated: '' }
}

export type { LyricResult } from './lyricResult'
export { classifyLyricResult } from './lyricResult'

/**
 * 一次拿回整批歌词：桌面端走 Rust 8 线程并发，网页端走 Node 的 8 worker 池。
 * 150 首从 50 轮串行往返变成 1~2 次请求，这是导入提速的主要来源。
 */
export async function fetchLyricsBatch(
  ids: number[],
  onChunk?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<Record<number, LyricResult>> {
  const out: Record<number, LyricResult> = {}
  for (let i = 0; i < ids.length; i += 150) {
    throwIfAborted(signal)
    const chunk = ids.slice(i, i + 150)
    if (!chunk.length) continue
    try {
      const r = await apiFetch(`${API}/batch/lyrics?ids=${chunk.join(',')}`, { signal })
      if (!r.ok) continue
      const j = await r.json()
      // 新契约是 results；同时兼容旧代理的 lyrics，便于灰度发布
      const raw = j?.results || j?.lyrics || {}
      for (const [k, v] of Object.entries(raw)) {
        const id = Number(k)
        if (Number.isFinite(id)) out[id] = classifyLyricResult(v)
      }
    } catch {
      // 整批失败不致命：缺失项会在 pipeline 里有界重试
    } finally {
      onChunk?.(Math.min(i + 150, ids.length), ids.length)
    }
  }
  return out
}

/**
 * 音源统一走代理解析端点（网页版同源服务 / 桌面版本地代理），
 * 这样登录态和音质档位对两版一致。代理未就绪时退回官方外链。
 */
export const audioUrl = (songId: number) => {
  // 桌面版：直接用固定的本地代理绝对地址，不依赖异步探测是否完成。
  // 旧写法在探测完成前会退回官方外链，WebView2 直连 302 到 CDN 没有登录态与 Referer，
  // 表现就是「有歌词但播不了」。代理端口恒定，直接拼即可。
  if (isDesktop) return `http://127.0.0.1:${DESKTOP_PROXY_PORT}${API}/parse/audio?id=${songId}`
  return hasApiBase()
    ? apiUrl(`${API}/parse/audio?id=${songId}`)
    : `https://music.163.com/song/media/outer/url?id=${songId}.mp3`
}

/**
 * 播放时再决定音源，不用存进 Song.audio 的那一刻写死。
 * 否则「浏览器导入 → 桌面打开」会拿 tauri://localhost/ne/... 去请求，直接 Failed to fetch。
 */
export function audioUrlFor(song: import('../lyrics/types').Song): string {
  const m = song.id.match(/^ne-(\d+)$/)
  return m ? audioUrl(Number(m[1])) : song.audio
}

/** 把网易云曲目变成应用里的 Song */
export async function toSong(track: NeTrack, lyric?: LyricPayload, signal?: AbortSignal): Promise<Song> {
  // 批量导入时歌词已经由 Rust/Node 并发取回，这里只做本地解析，不再发请求。
  const { lrc } = lyric ?? (await fetchLyric(track.id, signal))
  const parsed = parseLrc(lrc)
  // 没有歌词也照常导入：播放器会显示「这首歌没有歌词」，
  // 不能因为拿不到 LRC 就把整首歌丢掉（用户会以为导入失败了）。

  const lines: LyricLine[] = parsed.map((p, i) => ({
    id: i + 1,
    t: p.t,
    text: p.text,
    end: parsed[i + 1]?.t,
  }))

  const tail = parsed.length ? parsed[parsed.length - 1].t : 0
  return {
    id: `ne-${track.id}`,
    title: track.name,
    artist: track.artist,
    album: track.album,
    duration: Math.max(track.duration, Math.ceil(tail + 2)),
    audio: audioUrl(track.id),
    cover: sized(track.cover, 600),
    source: `https://music.163.com/song?id=${track.id}`,
    lines,
  }
}
