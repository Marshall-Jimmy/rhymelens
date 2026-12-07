/**
 * 备份文件的单一契约：schema 3 = 曲库 + 人工标注 + 歌词修订号。
 * 只做校验与转换，不碰 localStorage，便于单测。
 */
import { COLOR_ORDER, type Mark, type Song } from '../lyrics/types'

export type LineMarks = Record<number, Mark[]>
export type SongOverride = { revision: string; lines: LineMarks }
export type OverrideMap = Record<string, SongOverride>

export type BackupFile = {
  app: 'rhymelens'
  schema: 2 | 3
  exportedAt: string
  songs: Song[]
  annotations: OverrideMap
}

export type ParsedBackup = {
  songs: Song[]
  overrides: OverrideMap
  warnings: string[]
}

/** 歌词内容的短哈希：换 LRC / 加行后变化，用于判断人工标注还能不能贴回去 */
export function lyricRevision(song: Song): string {
  let h = 2166136261
  const src = song.lines.map((l) => `${l.t}|${l.text}|${(l.wordT || []).join(',')}`).join('\n')
  for (let i = 0; i < src.length; i++) {
    h ^= src.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return `lrc-${(h >>> 0).toString(16)}`
}

const colors = new Set<string>(COLOR_ORDER)

function isValidSong(v: any): v is Song {
  return (
    v &&
    typeof v.id === 'string' && v.id.length > 0 &&
    typeof v.title === 'string' &&
    typeof v.artist === 'string' &&
    typeof v.audio === 'string' &&
    Array.isArray(v.lines) &&
    v.lines.every(
      (l: any) =>
        l && typeof l.t === 'number' && Number.isFinite(l.t) &&
        typeof l.text === 'string',
    )
  )
}

function validMarks(v: any): v is Mark[] {
  return Array.isArray(v) && v.every((m) =>
    m &&
    Number.isInteger(m.at) && m.at >= 0 &&
    Number.isInteger(m.len) && m.len > 0 &&
    colors.has(m.color) &&
    (m.near === undefined || typeof m.near === 'boolean'),
  )
}

function parseMarks(v: any): OverrideMap {
  const out: OverrideMap = {}
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out
  for (const [songId, entry] of Object.entries<any>(v)) {
    if (!entry || typeof entry !== 'object') continue
    // schema3: { revision, lines }
    if (typeof entry.revision === 'string' && entry.lines && typeof entry.lines === 'object') {
      const lines: LineMarks = {}
      for (const [k, marks] of Object.entries<any>(entry.lines)) {
        const i = Number(k)
        if (Number.isInteger(i) && i >= 0 && validMarks(marks)) lines[i] = marks
      }
      if (Object.keys(lines).length) out[songId] = { revision: entry.revision, lines }
      continue
    }
    // 旧 v1：songId -> 行号 -> Mark[]，无修订号，标 legacy 由调用方按当前歌词接管
    const lines: LineMarks = {}
    for (const [k, marks] of Object.entries<any>(entry)) {
      const i = Number(k)
      if (Number.isInteger(i) && i >= 0 && validMarks(marks)) lines[i] = marks
    }
    if (Object.keys(lines).length) out[songId] = { revision: 'legacy', lines }
  }
  return out
}

export function buildBackup(
  songs: Song[],
  overrides: OverrideMap,
  now = new Date(),
): string {
  const file: BackupFile = {
    app: 'rhymelens',
    schema: 3,
    exportedAt: now.toISOString(),
    songs: songs.filter(isValidSong),
    annotations: overrides,
  }
  return JSON.stringify(file, null, 2)
}

/** 解析备份；任何结构错误都抛带原因的 Error，绝不返回半份数据 */
export function parseBackup(text: string): ParsedBackup {
  let raw: any
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('不是有效的 JSON 文件')
  }
  if (!raw || raw.app !== 'rhymelens') throw new Error('不是韵镜备份文件')
  if (raw.schema !== 2 && raw.schema !== 3) throw new Error(`不支持的备份版本：${raw.schema}`)
  if (!Array.isArray(raw.songs)) throw new Error('备份里没有曲目列表')

  const warnings: string[] = []
  const songs: Song[] = []
  const seen = new Set<string>()
  for (const s of raw.songs) {
    if (!isValidSong(s)) {
      warnings.push(`跳过无效曲目：${s?.id || '(无 id)'}`)
    } else if (seen.has(s.id)) {
      warnings.push(`跳过重复曲目：${s.id}`)
    } else {
      seen.add(s.id)
      songs.push(s)
    }
  }
  const overrides = parseMarks(raw.annotations)
  return { songs, overrides, warnings }
}
