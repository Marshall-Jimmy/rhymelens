import { defaultPreset } from './defaults'
import type { Preset } from './types'

const PREFIX = 'RL1.'

/**
 * 分享码 = 默认预设的「差异」。只编码改动过的叶子，码长通常 60~200 字符。
 * 用短键 + base64url，纯 ASCII，可直接贴到聊天框。
 */
const SHORT: Record<string, string> = {
  name: 'n',
  'bg.mode': 'bm',
  'bg.blur': 'bb',
  'bg.dim': 'bd',
  'bg.color': 'bc',
  'bg.colors': 'bs',
  'bg.grain': 'bg',
  'bg.glow': 'bl',
  'bg.showCover': 'bv',
  'bg.reveal': 'br',
  'bg.camera': 'bk',
  'bg.particles': 'bp',
  'bg.beat': 'bt',
  'bg.ripple': 'rl',
  'bg.backplate': 'bq',
  'font.family': 'ff',
  'font.weight': 'fw',
  'font.size': 'fs',
  'font.lineHeight': 'fl',
  'font.letterSpacing': 'fe',
  'lyric.style': 'ys',
  'lyric.align': 'ya',
  'lyric.nowColor': 'yn',
  'lyric.pastColor': 'yp',
  'lyric.futureColor': 'yf',
  'lyric.activeScale': 'yc',
  'lyric.activeGlow': 'yg',
  'lyric.mask': 'ym',
  'lyric.showTag': 'yt',
  'lyric.showWatermark': 'yw',
  'lyric.dimOpacity': 'yo',
  'lyric.lit': 'yl',
  'rhyme.glow': 'rg',
  'rhyme.nearUnderline': 'rn',
  'rhyme.pop': 'rp',
  'stage.width': 'sw',
  'stage.height': 'sh',
  'stage.fps': 'sf',
}

const LONG: Record<string, string> = Object.fromEntries(
  Object.entries(SHORT).map(([k, v]) => [v, k]),
)

type Leaf = string | number | boolean | string[]

function flatten(obj: any, prefix = '', out: Record<string, Leaf> = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k
    if (path === 'v') continue
    if (Array.isArray(v) || typeof v !== 'object' || v === null) out[path] = v as Leaf
    else flatten(v, path, out)
  }
  return out
}

function getPath(obj: any, path: string): any {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj)
}

function setPath(obj: any, path: string, value: any) {
  const keys = path.split('.')
  const last = keys.pop()!
  let cur = obj
  for (const k of keys) cur = cur[k] ?? (cur[k] = {})
  cur[last] = value
}

/** UTF-8 安全的 base64url */
function toB64(s: string): string {
  const bytes = new TextEncoder().encode(s)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromB64(s: string): string {
  const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : ''
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad)
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

export function encodePreset(preset: Preset): string {
  const base = defaultPreset()
  const a = flatten(base)
  const b = flatten(preset)
  const diff: Record<string, Leaf> = {}
  for (const [k, v] of Object.entries(b)) {
    if (JSON.stringify(a[k]) !== JSON.stringify(v)) diff[SHORT[k] ?? k] = v
  }
  return PREFIX + toB64(JSON.stringify(diff))
}

export function decodePreset(code: string): Preset {
  const trimmed = code.trim()
  if (!trimmed.startsWith(PREFIX)) throw new Error('不是有效的韵镜预设码（应以 RL1. 开头）')
  let diff: Record<string, Leaf>
  try {
    diff = JSON.parse(fromB64(trimmed.slice(PREFIX.length)))
  } catch {
    throw new Error('预设码已损坏，无法解析')
  }
  const out: any = defaultPreset()
  for (const [short, value] of Object.entries(diff)) {
    const path = LONG[short] ?? short
    setPath(out, path, value)
  }
  // 校验结构，缺字段用默认值补齐
  const base: any = defaultPreset()
  const merge = (dst: any, src: any) => {
    for (const [k, v] of Object.entries(src)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        if (!dst[k] || typeof dst[k] !== 'object') dst[k] = {}
        merge(dst[k], v)
      } else if (dst[k] === undefined) dst[k] = v
    }
  }
  merge(out, base)
  out.v = 1
  return normalizePreset(out as Preset)
}

/** 导出为 JSON 文件用的对象（带元信息） */
export function presetToJson(preset: Preset) {
  return {
    app: 'RhymeLens',
    kind: 'preset',
    exportedAt: new Date().toISOString(),
    preset,
    shareCode: encodePreset(preset),
  }
}

/** 从 JSON 文件（或裸 preset / 裸分享码）恢复 */
export function presetFromJson(input: unknown): Preset {
  if (typeof input === 'string') return decodePreset(input)
  const obj = input as any
  if (!obj) throw new Error('空内容')
  if (typeof obj.shareCode === 'string') return decodePreset(obj.shareCode)
  if (obj.preset) return normalizePreset(obj.preset)
  if (obj.v === 1 && obj.bg && obj.lyric) return normalizePreset(obj)
  throw new Error('文件里没有找到预设')
}

export function normalizePreset(p: Preset): Preset {
  const base = defaultPreset() as any
  const out = structuredClone(base)
  const merge = (dst: any, src: any) => {
    for (const [k, v] of Object.entries(src || {})) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        if (!dst[k] || typeof dst[k] !== 'object') dst[k] = {}
        merge(dst[k], v)
      } else if (v !== undefined) dst[k] = v
    }
  }
  merge(out, p)
  out.v = 1
  // 字段类型兜底：分享码/手改文件里的 NaN、非法颜色不能进渲染管线
  const guard = (dst: any, ref: any) => {
    for (const [k, v] of Object.entries(dst)) {
      const expect = ref?.[k]
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        guard(v, expect)
      } else if (typeof expect === 'number' && (typeof v !== 'number' || !Number.isFinite(v))) {
        dst[k] = expect
      } else if (typeof expect === 'boolean' && typeof v !== 'boolean') {
        dst[k] = expect
      } else if (typeof expect === 'string' && expect.startsWith('#') && typeof v === 'string' && !/^#[0-9a-f]{3,8}$/i.test(v)) {
        dst[k] = expect
      }
    }
  }
  guard(out, base)
  out.bg.colors = Array.isArray(out.bg.colors)
    ? out.bg.colors.filter((c: unknown) => typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c)).slice(0, 6)
    : base.bg.colors
  if (!out.bg.colors.length) out.bg.colors = base.bg.colors
  // 尺寸兜底：分享码 / 手改文件里出现过 0 或缺失的 stage，
  // 直接拿去建画布会得到 0 宽画布，导出与预览一起白屏。
  const w = Math.round(Number(out.stage?.width))
  const h = Math.round(Number(out.stage?.height))
  const fps = Math.round(Number(out.stage?.fps))
  out.stage = {
    width: Number.isFinite(w) && w >= 320 ? w : 1280,
    height: Number.isFinite(h) && h >= 240 ? h : 720,
    fps: Number.isFinite(fps) ? Math.max(12, Math.min(60, fps)) : 30,
  }
  return out as Preset
}
