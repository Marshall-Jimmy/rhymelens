/** 背景：封面放大模糊 / 纯黑 / 纯色 / 渐变 / 随机取色，均可由预设控制 */
import { useMemo } from 'react'
import { usePreset } from '../state/preset'
import type { Song } from '../core/lyrics/types'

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

export default function Background({ cover, songId }: { cover?: string; songId?: string }) {
  const preset = usePreset((s) => s.preset)
  const { bg } = preset
  const colors = bg.mode === 'random' ? paletteFor(songId || '') : bg.colors

  const artStyle = useMemo(() => {
    if (bg.mode === 'black' || bg.mode === 'solid') return { background: bg.color }
    if (bg.mode === 'gradient' || bg.mode === 'random') {
      return {
        background: `linear-gradient(135deg, ${colors.join(', ')})`,
      }
    }
    return cover ? { backgroundImage: `url("${cover}")` } : undefined
  }, [bg.mode, bg.color, bg.colors.join(','), cover, songId])

  return (
    <div className="stage-bg" aria-hidden data-mode={bg.mode}>
      <div
        key={`${cover || 'empty'}-${bg.mode}-${colors.join('')}`}
        className="stage-bg__art"
        style={artStyle}
      />
      {bg.glow && bg.mode !== 'black' && bg.mode !== 'solid' && <div className="stage-bg__glow" />}
      <div className="stage-bg__veil" />
      {bg.grain && <div className="stage-bg__grain" />}
    </div>
  )
}
