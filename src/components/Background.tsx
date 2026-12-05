/** 背景：封面模糊 / 纯黑 / 纯色 / 渐变 / 随机取色 / 流体 / 极光
 *  流体与极光的颜色从当前封面采样而来（见 core/bg/palette.ts）。 */
import { useEffect, useMemo, useState } from 'react'
import { usePreset } from '../state/preset'
import type { Song } from '../core/lyrics/types'
import { coverPalette, paletteSync, type CoverPalette } from '../core/bg/palette'
import FlowBackground from './FlowBackground'

function paletteFor(seed: string): string[] {
  let h = 2166136261
  for (const ch of seed) {
    h ^= ch.charCodeAt(0)
    h = Math.imul(h, 16777619)
  }
  const out: string[] = []
  for (let i = 0; i < 3; i++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    out.push(`hsl(${Math.abs(h % 360)} 82% 58%)`)
  }
  return out
}

/** 跨域封面走本地代理才能取色；同源封面直接读 */
function colorSource(url: string): string {
  if (!url) return ''
  if (url.startsWith('/') || url.startsWith('data:') || url.startsWith('blob:')) return url
  if (/^https?:\/\//i.test(url)) return `/ne/cover?url=${encodeURIComponent(url)}`
  return url
}

export default function Background({ cover, songId }: { cover?: string; songId?: string }) {
  const preset = usePreset((s) => s.preset)
  const { bg } = preset
  const colors = bg.mode === 'random' ? paletteFor(songId || '') : bg.colors
  const wantsEffect = bg.mode === 'flow' || bg.mode === 'aurora'

  const [pal, setPal] = useState<CoverPalette | null>(() => paletteSync(cover))
  const [coverReady, setCoverReady] = useState(false)

  // 换曲 / 换封面时重新取色；取不到就退回预设配色
  useEffect(() => {
    let alive = true
    setPal(paletteSync(cover))
    if (!cover) return
    coverPalette(colorSource(cover)).then((p) => {
      if (alive && p) setPal(p)
    })
    return () => {
      alive = false
    }
  }, [cover])

  // 特效模式需要等封面进画面一次（让射线/模糊有真实内容），
  // 但流体本身不依赖封面图，只依赖采样色，所以可以直接渲染。
  useEffect(() => {
    setCoverReady(true)
  }, [])

  const effectColors = useMemo(() => {
    const fromCover = pal?.colors?.length ? pal.colors : []
    if (fromCover.length >= 3) return fromCover.slice(0, 5)
    if (fromCover.length) return [...fromCover, ...bg.colors].slice(0, 5)
    return bg.colors
  }, [pal, bg.colors.join(',')])

  const artStyle = useMemo(() => {
    if (bg.mode === 'black' || bg.mode === 'solid') return { background: bg.color }
    if (bg.mode === 'gradient' || bg.mode === 'random') {
      return { background: `linear-gradient(135deg, ${colors.join(', ')})` }
    }
    return cover ? { backgroundImage: `url("${cover}")` } : undefined
  }, [bg.mode, bg.color, bg.colors.join(','), cover, songId])

  return (
    <div
      className="stage-bg"
      aria-hidden
      data-mode={bg.mode}
      data-effect={wantsEffect ? 'true' : undefined}
      data-color-source={pal?.source || undefined}
      style={
        wantsEffect
          ? {
              // 把采样色交给 CSS，供边缘光 / 遮罩呼应（也让特效更"属于这首歌"）
              ['--cover-1' as string]: effectColors[0] || '#4a6cff',
              ['--cover-2' as string]: effectColors[1] || '#a44bff',
              ['--cover-3' as string]: effectColors[2] || '#3fd3c6',
            }
          : undefined
      }
    >
      {/* 流体 / 极光：低分辨率 canvas + CSS 模糊，铺满整屏 */}
      {wantsEffect && (
        <FlowBackground
          colors={effectColors}
          mode={bg.mode === 'aurora' ? 'aurora' : 'flow'}
          speed={bg.effectSpeed}
          intensity={bg.effectIntensity}
        />
      )}

      {/* 封面模糊层（cover 模式，以及特效模式下叠一层很淡的封面纹理） */}
      {(!wantsEffect || bg.showCover) && (
        <div
          key={`${cover || 'empty'}-${bg.mode}-${colors.join('')}`}
          className="stage-bg__art"
          style={wantsEffect ? { ...artStyle, opacity: 0.18 } : artStyle}
        />
      )}

      {bg.glow && bg.mode !== 'black' && bg.mode !== 'solid' && <div className="stage-bg__glow" />}
      <div className="stage-bg__veil" />
      {bg.grain && <div className="stage-bg__grain" />}
    </div>
  )
}
