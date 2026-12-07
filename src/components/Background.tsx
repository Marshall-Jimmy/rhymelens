import { frameDue } from '../core/perf/frameLoop'
/** 背景：封面柔光 / 纯黑 / 纯色 / 渐变 / 随机取色 / 流体 / 极光
 *
 *  「封面柔光」的目标是让人一眼看出「这就是这张封面」，而不是一团随机渐变。
 *  做法是三层叠加：
 *    1. 结构层  —— 封面按 cover 铺满后放大一点，只做轻度柔化。
 *                 以前用 90px 级模糊，构图全糊掉了，只剩色相，才会像彩虹泥。
 *    2. 显影层  —— 同一张封面，更小模糊、soft-light、很低的不透明度。
 *                 相当于给背景做一次 unsharp，让轮廓回魂但不抢歌词。
 *    3. 光晕层  —— 位置不是写死的左上角，而是封面真正最亮的那块的屏幕坐标。
 *                 光是「从封面里透出来」的，这是最直接的辨认线索。
 *  遮罩（veil）用主色压暗，避免灰黑把前面两层搞脏。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { usePreset } from '../state/preset'
import type { Song } from '../core/lyrics/types'
import { coverPalette, coverSource, paletteSync, hexRgb, veilRgb, type CoverPalette } from '../core/bg/palette'
import { ART_ZOOM, coverToScreen } from '../core/bg/geom'
import { cameraAt, cameraVars } from '../core/bg/camera'
import { energyFor, type EnergyMap } from '../core/audio/energy'
import { wave } from '../state/wave'
import { useBgVideo } from '../state/bgvideo'
import FlowBackground from './FlowBackground'
import StarRiver from './StarRiver'

/** 封面在屏幕上的放大倍数：1.24 时 16:9 屏只看到封面中间 81% 宽、47% 高的那一条，
 *  构图还能认出来；再放大就只剩色块了。 */
export { ART_ZOOM }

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
const colorSource = coverSource

function useViewport() {
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
  useEffect(() => {
    const on = () => setSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return size
}

export default function Background({ cover, songId }: { cover?: string; songId?: string }) {
  const preset = usePreset((s) => s.preset)
  const { bg } = preset
  const colors = bg.mode === 'random' ? paletteFor(songId || '') : bg.colors
  const wantsEffect = bg.mode === 'flow' || bg.mode === 'aurora'
  const isVideo = bg.mode === 'video'
  const wantsArt = bg.mode === 'cover' || wantsEffect
  const bgVideo = useBgVideo((s) => s.url)
  const rootRef = useRef<HTMLDivElement>(null)

  const [pal, setPal] = useState<CoverPalette | null>(() => paletteSync(cover))
  const view = useViewport()

  // 电影镜头 + 节拍冲击：30fps 一次循环写 CSS 变量，不走 React 状态。
  // 能量图（含 BPM 与拍点）在第一次拿到解码 PCM 后按曲目缓存，之后只做数组取样。
  useEffect(() => {
    const el = document.documentElement
    if (!el) return
    const on = bg.camera > 0.001 || bg.beat > 0.001
    if (!on) return
    const still =
      typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
    if (still) {
      for (const [k, v] of Object.entries(cameraVars({ scale: 1.02, x: 0, y: 0, rot: 0 }))) {
        el.style.setProperty(k, v)
      }
      el.style.setProperty('--beat-flash', '0')
      return
    }
    let raf = 0
    let last = 0
    let energy: EnergyMap | null = null
    let tried = 0
    let bi = 0
    let prevT = -1
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      if (!frameDue('camera', now, last, 33)) return
      last = now
      const ws = wave.instance
      if (!energy && now - tried > 1200) {
        tried = now
        const buf = ws?.getDecodedData?.()
        if (buf) energy = energyFor(songId || 'local', buf)
      }
      const t = ws?.getCurrentTime?.() ?? 0
      // 拍点游标：往回跳（拖动/重播）要归零，否则会一次跳好几拍
      if (energy) {
        if (t < prevT - 0.05) bi = 0
        while (bi < energy.beats.length && energy.beats[bi] <= t) bi++
      }
      prevT = t

      // 距上一拍的时间 → 0~1 的冲击包络，320ms 内衰减到 0
      let imp = 0
      if (energy && bi > 0) {
        const since = t - energy.beats[bi - 1]
        imp = Math.max(0, 1 - since / 0.32)
        imp *= imp
      }

      const cam = cameraAt(t, energy, bg.camera, view.w)
      const a = bg.beat
      const shake = a * imp * 3.4
      const dir = bi % 2 ? 1 : -1
      el.style.setProperty('--cam-scale', (cam.scale + a * imp * 0.005).toFixed(4))
      el.style.setProperty('--cam-x', `${(cam.x + dir * shake).toFixed(2)}px`)
      el.style.setProperty('--cam-y', `${(cam.y - shake * 0.7).toFixed(2)}px`)
      el.style.setProperty('--cam-rot', `${(cam.rot + dir * a * imp * 0.16).toFixed(3)}deg`)
      el.style.setProperty('--beat-flash', (a * imp * 0.14).toFixed(3))
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [bg.camera, bg.beat, songId, view.w])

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

  const effectColors = useMemo(() => {
    const fromCover = pal?.colors?.length ? pal.colors : []
    if (fromCover.length >= 3) return fromCover.slice(0, 5)
    if (fromCover.length) return [...fromCover, ...bg.colors].slice(0, 5)
    return bg.colors
  }, [pal, bg.colors.join(',')])

  const dominant = pal?.dominant || effectColors[0] || '#4a6cff'

  const artStyle = useMemo(() => {
    if (bg.mode === 'black' || bg.mode === 'solid') return { background: bg.color }
    if (bg.mode === 'gradient' || bg.mode === 'random') {
      return { background: `linear-gradient(135deg, ${colors.join(', ')})` }
    }
    return cover ? { backgroundImage: `url("${cover}")` } : undefined
  }, [bg.mode, bg.color, bg.colors.join(','), cover])

  // 光晕钉在封面的高光处；采不到就退回主色的左上角
  const glowPos = useMemo(() => {
    const b = pal?.bright
    if (!b) return { x: 22, y: 14 }
    const [sx, sy] = coverToScreen(b.x, b.y, view.w, view.h)
    return { x: Math.round(sx * 100), y: Math.round(sy * 100) }
  }, [pal, view.w, view.h])

  const showGhost = wantsArt && !!cover && bg.reveal > 0.01

  return (
    <div
      ref={rootRef}
      className="stage-bg"
      aria-hidden
      data-mode={bg.mode}
      data-effect={wantsEffect ? 'true' : undefined}
      data-color-source={pal?.source || undefined}
      data-ghost={showGhost ? 'true' : undefined}
      style={{
        ['--bg-art-zoom' as string]: String(ART_ZOOM),
        ['--bg-veil' as string]: veilRgb(dominant),
        ['--glow-x' as string]: `${glowPos.x}%`,
        ['--glow-y' as string]: `${glowPos.y}%`,
        ['--glow-rgb' as string]: hexRgb(pal?.bright?.color || dominant),
        ['--glow-rgb2' as string]: hexRgb(dominant),
        ['--bg-reveal' as string]: String(wantsEffect ? bg.reveal * 0.45 : bg.reveal),
        // 采样色交给 CSS，供频谱 / 边框呼应（也让特效更"属于这首歌"）
        ['--cover-1' as string]: effectColors[0] || '#4a6cff',
        ['--cover-2' as string]: effectColors[1] || '#a44bff',
        ['--cover-3' as string]: effectColors[2] || '#3fd3c6',
      }}
    >
      {/* 视频 / 壁纸背景：和结构层同一个位置，同样受电影镜头驱动 */}
      {isVideo && (
        <div className="stage-bg__art stage-bg__art--video">
          {bgVideo ? (
            <video src={bgVideo} autoPlay muted loop playsInline />
          ) : (
            <span className="stage-bg__video-empty">还没有选视频</span>
          )}
        </div>
      )}

      {/* 结构层：封面本体，轻度柔化 —— 构图还在，所以能认出是哪张 */}
      <div
        key={`${cover || 'empty'}-${bg.mode}-${colors.join('')}`}
        className="stage-bg__art"
        style={isVideo ? { display: 'none' } : artStyle}
      />

      {/* 流体 / 极光：透明底的色光，叠在封面结构之上，
          看起来就是「这张封面在发光」，而不是另一套无关的配色 */}
      {wantsEffect && (
        <FlowBackground
          colors={effectColors}
          mode={bg.mode === 'aurora' ? 'aurora' : 'flow'}
          speed={bg.effectSpeed}
          intensity={bg.effectIntensity}
        />
      )}

      {/* 显影层：更小模糊的原图，压在结构层上做一次 unsharp */}
      {showGhost && (
        <div className="stage-bg__ghost" style={{ backgroundImage: `url("${cover}")` }} />
      )}

      {bg.glow && bg.mode !== 'black' && bg.mode !== 'solid' && <div className="stage-bg__glow" />}

      {/* 星河流：粒子在封面与遮罩之间，被遮罩自然压掉上下两端 */}
      {bg.particles > 0.01 && bg.mode !== 'black' && bg.mode !== 'solid' && (
        <StarRiver colors={effectColors} amount={bg.particles} />
      )}

      <div className="stage-bg__veil" />

      {bg.grain && <div className="stage-bg__grain" />}
    </div>
  )
}
